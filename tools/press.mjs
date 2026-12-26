/**
 * Builds the press kit downloads in static/press/.
 *
 *     node tools/press.mjs ../evernight
 *
 * Reads the game repository: the screenshots listed in content/gallery.json (never a spoiler one),
 * the cover, the icon and the trailer. The two logos in static/press/logo/ are committed as they are:
 * the game's is the title of marketing/cover (tools/video/shots/stills/cover/build.sh) on a
 * transparent background, the studio's is the Peikko Labs logo. Needs ffmpeg and zip.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!process.argv[2]) throw new Error("usage: node tools/press.mjs <game repository>");
const GAME = resolve(process.argv[2]);
const OUT = join(ROOT, "static/press");
const ZIP = "The_Ashgrove_Debt_press_kit.zip";
const force = process.argv.includes("--force");
for (const d of ["screenshots", "art", "video"]) mkdirSync(join(OUT, d), { recursive: true });

const { pictures } = JSON.parse(readFileSync(join(ROOT, "content/gallery.json"), "utf8"));
const sources = readdirSync(join(GAME, "marketing/screenshots"));
rmSync(join(OUT, "screenshots"), { recursive: true });
mkdirSync(join(OUT, "screenshots"));
for (const { file } of pictures) {
  const name = sources.find((f) => f.startsWith(`${file}_`) && f.endsWith(".png"));
  if (!name || name.includes("spoiler")) throw new Error(`no publishable screenshot ${file}`);
  copyFileSync(join(GAME, "marketing/screenshots", name), join(OUT, "screenshots", `${file}.png`));
}

copyFileSync(join(GAME, "marketing/cover/cover_final.png"), join(OUT, "art/the-ashgrove-debt-key-art.png"));
copyFileSync(join(GAME, "assets/sprites/icon/app_icon.png"), join(OUT, "art/the-ashgrove-debt-icon.png"));

const trailer = join(OUT, "video/the-ashgrove-debt-trailer-1080p.mp4");
if (force || !existsSync(trailer)) {
  const encoders = execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });
  const h264 = encoders.includes("libx264") ? "libx264" : "h264_videotoolbox";
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-i", join(GAME, "output/videos/trailer/final.mp4"),
    "-c:v", h264, "-profile:v", "high", "-b:v", "6M", "-maxrate", "9M", "-bufsize", "18M",
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", trailer,
  ]);
}

// The plain-text fact sheet goes into the zip, from the same words as the page.
const press = JSON.parse(readFileSync(join(ROOT, "content/press.json"), "utf8"));
const text = [
  "THE ASHGROVE DEBT - PRESS KIT",
  "https://ashgrove.peikkolabs.com/press/",
  "",
  "FACT SHEET",
  ...press.facts.map((f) => `${f.label}: ${f.value}`),
  "",
  ...press.descriptions.flatMap((d) => [d.title.toUpperCase(), ...d.paragraphs, ""]),
  "IN THE GAME",
  ...press.features.map((f) => `- ${f.title}: ${f.text}`),
  "",
  "USING THESE MATERIALS",
  ...press.usage,
  "",
  "CREDITS",
  ...press.credits,
  "",
].join("\n");
writeFileSync(join(OUT, "fact-sheet.txt"), text);

rmSync(join(OUT, ZIP), { force: true });
execFileSync("zip", ["-q", "-r", "-X", ZIP, "fact-sheet.txt", "logo", "art", "screenshots"], { cwd: OUT });
console.log("built static/press");
