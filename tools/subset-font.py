"""Subsets the two site fonts to WOFF2. Run manually after changing any copy.

    python tools/subset-font.py

Lato (body text) covers Latin and Cyrillic; Japanese body text uses system faces.
Fusion Pixel (headings) covers all ten languages: the subset keeps Latin, Cyrillic,
kana and whatever other characters content/*.json uses (the kanji).

Sources (gitignored): static/fonts/Lato-{Regular,Bold}.ttf from
github.com/google/fonts (ofl/lato), and static/fonts/fusion-pixel-source.woff2, the
"12px proportional ja" WOFF2 from github.com/TakWolf/fusion-pixel-font.
"""

from pathlib import Path

from fontTools import subset

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "static" / "fonts"

# Basic Latin, Latin-1, Latin Extended-A, punctuation, Cyrillic.
UNICODES = "U+0020-007E,U+00A0-00FF,U+0100-017F,U+0400-045F,U+2010-2027,U+2030-205E,U+20AC,U+2116,U+2122"
KANA = "U+3000-303F,U+3040-30FF,U+FF01-FF5E"


def build(source, target, unicodes, text=""):
    opts = subset.Options()
    opts.layout_features = ["*"]
    opts.flavor = "woff2"
    opts.notdef_outline = True
    opts.name_IDs = ["*"]
    opts.name_legacy = True
    opts.name_languages = ["*"]

    font = subset.load_font(FONTS / source, opts)
    subsetter = subset.Subsetter(options=opts)
    subsetter.populate(unicodes=subset.parse_unicodes(unicodes), text=text)
    subsetter.subset(font)
    subset.save_font(font, FONTS / target, opts)
    print(f"{(FONTS / target).stat().st_size:>9,}  {target}")


def main():
    copy = "".join(p.read_text(encoding="utf-8") for p in sorted((ROOT / "content").glob("*.json")))
    build("Lato-Regular.ttf", "lato-regular.woff2", UNICODES)
    build("Lato-Bold.ttf", "lato-bold.woff2", UNICODES)
    build("fusion-pixel-source.woff2", "ashgrove-pixel.woff2", f"{UNICODES},{KANA}", copy)


if __name__ == "__main__":
    main()
