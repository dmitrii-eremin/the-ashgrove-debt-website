/**
 * Builds the web copies of the short videos listed in content/videos.json.
 *
 *     node tools/videos.mjs ../evernight/output/videos
 *
 * Reads <folder>/V<file>-*\/final.mp4 and cover.jpg, writes static/videos/<file>.mp4 (540x960) and
 * <file>.webp. Existing outputs are kept; pass --force to rebuild them. Needs ffmpeg and cwebp.
 */
import { readFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const force = args.includes("--force");
const source = args.find((a) => !a.startsWith("--"));
if (!source) throw new Error("usage: node tools/videos.mjs <videos folder> [--force]");

const { videos } = JSON.parse(readFileSync(join(ROOT, "content/videos.json"), "utf8"));
const out = join(ROOT, "static/videos");
mkdirSync(out, { recursive: true });

// The same encoder everywhere it exists, else whatever H.264 this ffmpeg has.
const encoders = execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });
const h264 = encoders.includes("libx264") ? "libx264" : "h264_videotoolbox";

const folders = readdirSync(source);
for (const { file } of videos) {
  const folder = folders.find((f) => f.startsWith(`V${file}-`));
  if (!folder) throw new Error(`no folder V${file}-* in ${source}`);
  const mp4 = join(out, `${file}.mp4`);
  const poster = join(out, `${file}.webp`);
  if (force || !existsSync(mp4)) {
    execFileSync("ffmpeg", [
      "-v", "error", "-y", "-i", join(source, folder, "final.mp4"),
      "-vf", "scale=540:960:flags=area", "-c:v", h264, "-profile:v", "high",
      "-b:v", "900k", "-maxrate", "1400k", "-bufsize", "2800k", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", mp4,
    ]);
  }
  if (force || !existsSync(poster)) {
    execFileSync("cwebp", ["-quiet", "-q", "78", "-resize", "360", "640", join(source, folder, "cover.jpg"), "-o", poster]);
  }
  console.log("built", file);
}
