# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**The Ashgrove Debt** game site, served by GitHub Pages from the repository root of the
default branch. [CNAME](CNAME) points it at `ashgrove.peikkolabs.com`.

It is a ten-language marketing page, plus an English game wiki under `wiki/`. The marketing page's primary conversion is a download of the test
build from itch.io (paid: never call it free). The studio's own site (`peikkolabs.com`) lives in a separate repository,
`peikko-labs-website`; the footer's "Made by Peikko Labs" block links to the studio page in
the same language. The game itself is in a private repository.

Deployment is `git push` to `main`; the workflow publishes the tree verbatim. There is no
build step, no package manager and no test suite. Preview locally with any static server:

```
python3 -m http.server 8000
```

## Generated pages — do not hand-edit

`index.html`, `<lang>/index.html`, `wiki/`, `sitemap.xml` and `robots.txt` are **generated**. Edit the
source, re-run and commit the output:

```
node tools/gen.mjs        # zero dependencies
```

| Edit this | To change |
|---|---|
| [content/site.json](content/site.json) | External URLs, trailer/video IDs, the older captures used by the feature bands and wiki, roadmap structure, the language list |
| [content/gallery.json](content/gallery.json) | The Screenshots section: its pictures, themes, order and captions (see "Screenshots gallery") |
| `content/<lang>.json` | All user-facing copy, including alt text and ARIA labels |
| [tools/template.html](tools/template.html) | Page structure and markup |
| [tools/cta.html](tools/cta.html) | The download section, shown at the top and near the bottom |
| [static/site.css](static/site.css), [static/site.js](static/site.js) | Styling and behaviour (referenced directly, never generated) |

All ten `content/<lang>.json` files must carry an identical key structure; `en` is the
reference. Any link in `site.json` with an empty `url` is omitted, as are sections left with
nothing to show. `steamUrl` is empty until there is a store page; setting it adds the Steam
button.

## Screenshots gallery

`content/gallery.json` is the only list of pictures: `file` (the number that starts the source PNG's
name), `theme`, `hero` (slideshow) or `featured` (highlight tile), array order, and a caption in all ten
languages. Pictures nobody has built are left out of the pages.

```
node tools/gallery.mjs ../evernight/marketing/screenshots   # static/shots/<file>-{480,960,1920}.webp
node tools/gen.mjs
```

It needs ImageMagick and `cwebp`, only reads the source folder, and never takes a `*_spoiler_*` file.
The marketing page stays spoiler-free: look at every new picture and its caption before publishing.

## Short videos

`content/videos.json` lists the Short videos section: `file` (the number in the source folder name),
array order, and a title in all ten languages. Videos nobody has built are left out of the pages.

```
node tools/videos.mjs ../evernight/output/videos   # static/videos/<file>.mp4 and .webp
node tools/gen.mjs
```

It needs ffmpeg and `cwebp` and only reads the source folder. The marketing page stays spoiler-free:
watch every new video and read its title before publishing.

## Press kit

`press/` (English only) is built by `tools/gen.mjs` from [content/press.json](content/press.json) and
[tools/press.html](tools/press.html); its downloads in `static/press/` by:

```
node tools/press.mjs ../evernight   # screenshots, key art, icon, trailer, fact-sheet.txt, ZIP
node tools/gen.mjs
```

Run both after the gallery, the trailer or the facts (price, platforms, content counts) change.
`--force` re-encodes the trailer. The page is spoiler-free like the marketing page.

## Wiki

A read-only wiki in all ten languages (English under `wiki/`, the others under `<lang>/wiki/`), built by [tools/gen-wiki.mjs](tools/gen-wiki.mjs),
which `tools/gen.mjs` calls. It empties and rewrites those folders on every run.

```
# in the game repository, after items, creatures, quests, books or lore change
godot --headless --path . -s tools/export_website_wiki.gd -- ../the-ashgrove-debt-website/content/wiki/data
# here
node tools/check-translations.mjs   # after translating; see "Translations" below
node tools/gen.mjs
node tools/check-wiki.mjs           # must end with OK
```

| Edit this | To change |
|---|---|
| `content/wiki/data/` | Nothing by hand: exported from the game (English, and a folder per language) |
| `content/wiki/i18n/<lang>/` | Translations of the articles, quest pages and `wiki.json` |
| `content/wiki/articles/*.md` | Written articles (front matter, then `##` sections, `[[Page name\|text]]` links) |
| `content/wiki/quests/<id>.md` | A quest's summary, story and tips; every exported quest needs one |
| `content/wiki/wiki.json` | Interface text, categories, menus, front page, spoiler ids and guard words |
| [tools/wiki-page.html](tools/wiki-page.html), [static/wiki.css](static/wiki.css), [static/wiki.js](static/wiki.js) | Page structure, look and behaviour |

**Translations.** Every change to an article, a quest page or a string in `wiki.json` is translated
into the nine other languages in the same change.

- A translation keeps the English page's structure: front matter keys, headings, list items, table
  rows, spoiler blocks, directives and link targets. Links stay `[[English target|translated text]]`.
- Use the game's own names (its `i18n/*.po`). Titles, summaries, infoboxes, aliases and body are
  translated; categories, claims, images and `spoiler` are read from the English file.
- After translating, `node tools/check-translations.mjs --stamp <lang> ...` records which English was
  translated. Without `--stamp` it reports missing, stale or misshapen files. Stamp only files
  you have brought up to date: it marks every file of the language.
- `i18n/<lang>/wiki.json` `guardWords` are that language's spoiler word stems. A new spoiler name needs
  one in every language (end a stem with `$` to match it only as a whole word).
- Slugs and section anchors are English in every language.

Page rules:

- State only what the lore, the exported data or the game code supports. No development notes,
  file names, or mention of AI; never call the game free in the wiki.
- **Spoilers.** Four secrets: who the goblins are, who caused the nights, that Edwin lives and how
  it ends. An article that tells one has `spoiler: page` in its front matter; a part of an open
  article goes between `:::spoiler` and `:::`; exported ids that give something away are listed in
  `spoilerIds`. The build fails when a word from `guardWords` shows on an open page, which catches
  names only: reread new open text for the meaning too.
- Pictures come only from `static/img/`; emblems are inline SVG.

## Assets

`static/img/**` and `static/fonts/*.woff2` are derivatives built from
originals that are **gitignored** and live only locally:

```
python3 tools/optimize-images.py   # screenshots, favicons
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

The marketing pages stay spoiler-free: never say there who the goblins are or who caused the
nights. The wiki may tell the story, but only behind its spoiler warnings (see "Wiki"). Only list
as playable what is playable.

## Before committing a change to the page

Re-run `node tools/gen.mjs`, then check in a browser at 320 / 768 / 1440 that no horizontal
scroll appears (`document.documentElement.scrollWidth > innerWidth`), in at least English
plus German or Finnish.
