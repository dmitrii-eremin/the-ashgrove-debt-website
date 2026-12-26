/**
 * Makes the gallery's pictures from a folder of source PNGs.
 *
 *     node tools/gallery.mjs <folder>      # then: node tools/gen.mjs
 *
 * content/gallery.json says which pictures there are: "file" 07 takes <folder>/07_*.png (or 07.png).
 * For each it writes static/shots/07-480.webp, -960.webp (grid) and -1920.webp (viewer).
 * The source folder is only read. A listed picture with no source keeps the files it already has;
 * files of pictures no longer listed are removed. Files named *_spoiler_* are never used.
 * Needs ImageMagick (magick) and cwebp.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "static", "shots");
const source = process.argv[2];
if (!source) throw new Error("usage: node tools/gallery.mjs <folder with source PNGs>");

const { pictures } = JSON.parse(readFileSync(join(ROOT, "content", "gallery.json"), "utf8"));
const pngs = readdirSync(source).filter((f) => f.toLowerCase().endsWith(".png"));
const tmp = mkdtempSync(join(tmpdir(), "gallery-"));
mkdirSync(OUT, { recursive: true });

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
/* The game's art sits on a coarse grid: the captures are 3840x2160 with each art pixel 8 to 16
   screen pixels wide. Halving with point sampling is therefore exact, and gives the viewer a
   pixel-identical picture. The grid sizes are not whole divisions, where point sampling makes
   uneven pixels, so those are area-averaged. */
const resize = (src, width, filter) => {
  const png = join(tmp, `${width}.png`);
  run("magick", [src, "-alpha", "off", "-strip", "-filter", filter, "-resize", `${width}x>`, png]);
  return png;
};
const lossy = (png, out, q) => run("cwebp", ["-quiet", "-q", String(q), "-m", "6", "-sharp_yuv", png, "-o", out]);

const used = new Set();
const missing = [];
let built = 0;
let bytes = 0;

try {
  for (const { file } of pictures) {
    const found = pngs.filter(
      (f) => (f === `${file}.png` || f.startsWith(`${file}_`)) && !f.includes("_spoiler_"),
    );
    if (found.length > 1) throw new Error(`"${file}" matches several files: ${found.join(", ")}`);
    if (!found.length) {
      missing.push(file);
      continue;
    }
    used.add(found[0]);
    const src = join(source, found[0]);
    for (const width of [480, 960]) lossy(resize(src, width, "box"), join(OUT, `${file}-${width}.webp`), 86);

    // Viewer size: flat art is smallest lossless; soft light and snow are far smaller at high quality.
    const big = resize(src, 1920, "point");
    const exact = join(tmp, "exact.webp");
    const near = join(tmp, "near.webp");
    run("cwebp", ["-quiet", "-lossless", "-z", "6", big, "-o", exact]);
    lossy(big, near, 90);
    copyFileSync(statSync(exact).size <= statSync(near).size * 1.25 ? exact : near, join(OUT, `${file}-1920.webp`));

    for (const width of [480, 960, 1920]) bytes += statSync(join(OUT, `${file}-${width}.webp`)).size;
    built++;
    console.log(`${file}  <-  ${found[0]}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const listed = new Set(pictures.flatMap((p) => [480, 960, 1920].map((w) => `${p.file}-${w}.webp`)));
for (const f of readdirSync(OUT)) {
  if (f.endsWith(".webp") && !listed.has(f)) {
    rmSync(join(OUT, f));
    console.log("removed", f);
  }
}

const absent = missing.filter((file) => !existsSync(join(OUT, `${file}-1920.webp`)));
console.log(`\n${built} pictures built, ${(bytes / 1e6).toFixed(1)} MB`);
if (missing.length) console.log(`no source for: ${missing.join(", ")}`);
if (absent.length) console.log(`not on the site (nothing built yet): ${absent.join(", ")}`);
const unused = pngs.filter((f) => !used.has(f) && !f.startsWith("screenshot_"));
if (unused.length) console.log(`in the folder but not listed in content/gallery.json: ${unused.join(", ")}`);
