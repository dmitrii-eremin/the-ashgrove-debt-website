# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**The Ashgrove Debt** game site, served by GitHub Pages from the repository root of the
default branch. [CNAME](CNAME) points it at `ashgrove.peikkolabs.com`.

It is a ten-language marketing page whose primary conversion is a download of the free test
build from itch.io. The studio's own site (`peikkolabs.com`) lives in a separate repository,
`peikko-labs-website`; the footer's "Made by Peikko Labs" block links to the studio page in
the same language. The game itself is in a private repository.

Deployment is `git push` to `main`; the workflow publishes the tree verbatim. There is no
build step, no package manager and no test suite. Preview locally with any static server:

```
python3 -m http.server 8000
```

## Generated pages — do not hand-edit

`index.html`, `<lang>/index.html`, `sitemap.xml` and `robots.txt` are **generated**. Edit the
source, re-run and commit the output:

```
node tools/gen.mjs        # zero dependencies
```

| Edit this | To change |
|---|---|
| [content/site.json](content/site.json) | External URLs, trailer/video IDs, which screenshots appear, roadmap structure, the language list |
| `content/<lang>.json` | All user-facing copy, including alt text and ARIA labels |
| [tools/template.html](tools/template.html) | Page structure and markup |
| [static/site.css](static/site.css), [static/site.js](static/site.js) | Styling and behaviour (referenced directly, never generated) |

All ten `content/<lang>.json` files must carry an identical key structure; `en` is the
reference. Any link in `site.json` with an empty `url` is omitted, as are sections left with
nothing to show. `steamUrl` is empty until there is a store page; setting it adds the Steam
button.

## Assets

`static/img/**`, `static/fonts/*.woff2` and `static/press/*.zip` are derivatives built from
originals that are **gitignored** and live only locally:

```
python3 tools/optimize-images.py   # screenshots, favicons, press kit
python3 tools/subset-font.py       # re-run after changing copy: headings need new kanji
node tools/gen.mjs
```

The Python tools need `pip install Pillow fonttools brotli`.

**This repository is public.** The game uses licensed art packs that may not be
redistributed: publish only screenshots, videos and the app icon, never sprites, tilesets or
other files from the game's `assets/vendor/`.

## Fonts

Headings use Fusion Pixel (served as "Ashgrove Pixel"), which covers all ten languages; keep
heading sizes on multiples of 12px. Body text uses Lato (Latin and Cyrillic); Japanese body
text uses system faces. Licences are in `static/fonts/`.

## Conventions

**Links between pages are relative** (`ru/`, `../static/site.css`), never root-absolute. Only
canonical URLs, `hreflang` and Open Graph tags use the absolute origin from `site.json`. Keep
the site buildless — no framework or bundler unless the user asks.

The story has spoilers that must not appear here: never say who the goblins are or who caused
the nights. Only list as playable what is playable.

## Before committing a change to the page

Re-run `node tools/gen.mjs`, then check in a browser at 320 / 768 / 1440 that no horizontal
scroll appears (`document.documentElement.scrollWidth > innerWidth`), in at least English
plus German or Finnish.
