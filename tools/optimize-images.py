"""One-off asset pipeline. Run manually; commit static/img/ and static/press/.

Reads the large originals in static/ (which are gitignored) and writes the small,
committed derivatives the site actually links to. Re-running is idempotent.

    python tools/optimize-images.py
"""

from io import BytesIO
from pathlib import Path
import zipfile

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "static"
OUT = SRC / "img"
PRESS = SRC / "press" / "The_Ashgrove_Debt_press_kit.zip"

# Keep in step with "gallery" in content/site.json.
SCREENSHOTS = [
    "town-market", "autumn-ride", "fishmonger", "mine-entrance", "mine-tunnels",
    "coast-ship", "shore-fishing", "meadow-fight", "night-orchard", "night-goblins",
    "home-interior", "workbench", "journal",
]

# The captures are 2940x1912 macOS Retina grabs with a 66px black strip on top.
CROP_TOP = 66
FULL_W = 1470
THUMB_W = 735
OG_NAME = "town-market"
OG_SIZE = (1200, 630)
ICON_BG = "#131226"

README = """The Ashgrove Debt - press kit
Peikko Labs, Helsinki

A 2D top-down cozy-fantasy action RPG with farming, building and night defense.
In early development. Free test build: https://peikko-labs.itch.io/the-ashgrove-debt
Trailer: https://youtu.be/QQRgQyikdvk
Contact: peikko.labs@gmail.com

screenshots/  captured in the game
icon/         app icon
"""


def resized(im, width):
    height = round(im.height * width / im.width)
    return im.resize((width, height), Image.LANCZOS)


def save_webp(im, name, quality):
    path = OUT / name
    im.save(path, "WEBP", quality=quality, method=6)
    return path


def cover_crop(im, size):
    target = size[0] / size[1]
    if im.width / im.height > target:
        w = round(im.height * target)
        box = ((im.width - w) // 2, 0, (im.width - w) // 2 + w, im.height)
    else:
        h = round(im.width / target)
        box = (0, (im.height - h) // 2, im.width, (im.height - h) // 2 + h)
    return im.crop(box).resize(size, Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    PRESS.parent.mkdir(parents=True, exist_ok=True)
    written = []

    with zipfile.ZipFile(PRESS, "w", zipfile.ZIP_DEFLATED) as press:
        press.writestr("README.txt", README)
        for name in SCREENSHOTS:
            src = SRC / "screenshots" / f"{name}.png"
            if not src.exists():
                raise SystemExit(f"missing source: {src}")
            with Image.open(src) as original:
                im = original.convert("RGB").crop((0, CROP_TOP, original.width, original.height))
            written.append(save_webp(resized(im, FULL_W), f"{name}.webp", 82))
            written.append(save_webp(resized(im, THUMB_W), f"{name}-thumb.webp", 80))
            png = BytesIO()
            resized(im, FULL_W).save(png, "PNG", optimize=True)
            press.writestr(f"screenshots/{name}.png", png.getvalue())
            if name == OG_NAME:
                p = OUT / "og-cover.jpg"
                cover_crop(im, OG_SIZE).save(p, "JPEG", quality=86, optimize=True)
                written.append(p)
        press.write(SRC / "app_icon.png", "icon/app_icon.png")

    # Pixel-art app icon -> favicons. Nearest-neighbour to stay crisp.
    with Image.open(SRC / "app_icon.png") as im:
        im = im.convert("RGBA")
        for size, fname in ((32, "favicon-32.png"), (192, "favicon-192.png")):
            p = OUT / fname
            im.resize((size, size), Image.NEAREST).save(p, "PNG", optimize=True)
            written.append(p)
        p = OUT / "apple-touch-icon.png"
        bg = Image.new("RGBA", (180, 180), ICON_BG)
        Image.alpha_composite(bg, im.resize((180, 180), Image.NEAREST)).convert("RGB").save(p, "PNG", optimize=True)
        written.append(p)

    written.append(PRESS)
    for p in sorted(written):
        print(f"{p.stat().st_size:>10,}  {p.relative_to(ROOT).as_posix()}")


if __name__ == "__main__":
    main()
