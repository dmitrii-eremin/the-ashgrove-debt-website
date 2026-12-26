/**
 * Generates the localized pages from content/ + tools/template.html.
 *
 *     node tools/gen.mjs
 *
 * This is a local authoring tool, NOT a deploy step. Its output (index.html, the
 * per-language directories, sitemap.xml and robots.txt) is committed, and GitHub Pages
 * serves that output verbatim. Never hand-edit a generated file: edit content/*.json or
 * tools/template.html and re-run. The wiki (wiki/) is built by tools/gen-wiki.mjs, called from here.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildWiki } from "./gen-wiki.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const readJson = (p) => JSON.parse(read(p));

const site = readJson("content/site.json");
// The download section appears twice, at the top and near the bottom, from one partial.
const ctaPartial = read("tools/cta.html").trimEnd();
const ctaVariants = {
  top: { "%MOD%": " cta--top", "%ID%": "ctaTopHeading", "%LOADING%": "" },
  bottom: { "%MOD%": "", "%ID%": "ctaHeading", "%LOADING%": ' loading="lazy"' },
};
const template = read("tools/template.html").replace(/\{\{> cta (\w+)\}\}/g, (m, variant) =>
  ctaPartial.replace(/%\w+%/g, (token) => ctaVariants[variant][token]),
);

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

const lookup = (ctx, path) =>
  path.split(".").reduce((acc, key) => (acc == null ? acc : acc[key]), ctx);

/** Truthy for template conditionals: empty string, empty array and 0 are all false. */
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v));

/**
 * Minimal mustache-ish renderer. Blocks are resolved outermost-first and their bodies
 * rendered recursively, so an inner {{#each}} sees the outer item's scope:
 *   {{#each list}} ... {{/each}}     with `this`, `@index`, `@number`, `@first`, `@last`
 *   {{#if path}} ... {{else}} ... {{/if}}   and {{#unless path}}
 *   {{{path}}} raw, {{path}} HTML-escaped
 * Inside {{#each}} the enclosing scope stays reachable, since each item is spread over
 * a copy of the parent context.
 */
function render(tpl, ctx) {
  let out = "";
  let rest = tpl;

  for (;;) {
    const block = findFirstBlock(rest);
    if (!block) break;

    const { type, arg, body, start, end } = block;
    out += rest.slice(0, start);

    if (type === "each") {
      const list = lookup(ctx, arg);
      if (Array.isArray(list)) {
        out += list
          .map((item, i) =>
            render(body, {
              ...ctx,
              ...(item && typeof item === "object" && !Array.isArray(item) ? item : {}),
              this: item,
              "@index": i,
              "@number": i + 1,
              "@first": i === 0,
              "@last": i === list.length - 1,
            }),
          )
          .join("");
      }
    } else {
      const [ifBody, elseBody] = splitElse(body);
      const cond = truthy(lookup(ctx, arg));
      const taken = type === "if" ? (cond ? ifBody : elseBody) : cond ? elseBody : ifBody;
      out += render(taken, ctx);
    }

    rest = rest.slice(end);
  }
  out += rest;

  out = out.replace(/\{\{\{\s*([\w.@]+)\s*\}\}\}/g, (m, p) => {
    const v = lookup(ctx, p);
    return v == null ? "" : String(v);
  });

  return out.replace(/\{\{\s*([\w.@]+)\s*\}\}/g, (m, p) => {
    const v = lookup(ctx, p);
    if (v == null) throw new Error(`unknown template key: {{${p}}}`);
    return escapeHtml(v);
  });
}

const BLOCK_TOKEN = /\{\{#(each|if|unless)\s+([\w.@]+)\s*\}\}|\{\{\/(each|if|unless)\}\}/g;

/** Finds the first block, matching its close across any nested blocks of the same kind. */
function findFirstBlock(s) {
  BLOCK_TOKEN.lastIndex = 0;
  const open = BLOCK_TOKEN.exec(s);
  if (!open) return null;
  if (open[3]) throw new Error(`stray {{/${open[3]}}}`);

  const type = open[1];
  const arg = open[2];
  const bodyStart = open.index + open[0].length;

  let depth = 1;
  let token;
  while ((token = BLOCK_TOKEN.exec(s))) {
    if (token[1]) depth++;
    else if (--depth === 0) {
      if (token[3] !== type) throw new Error(`{{#${type} ${arg}}} closed by {{/${token[3]}}}`);
      return { type, arg, body: s.slice(bodyStart, token.index), start: open.index, end: BLOCK_TOKEN.lastIndex };
    }
  }
  throw new Error(`unclosed {{#${type} ${arg}}}`);
}

/** Splits an {{else}} at this block's own depth, ignoring any in nested blocks. */
function splitElse(body) {
  const scan = /\{\{#(?:each|if|unless)\s|\{\{\/(?:each|if|unless)\}\}|\{\{else\}\}/g;
  let depth = 0;
  let m;
  while ((m = scan.exec(body))) {
    if (m[0].startsWith("{{#")) depth++;
    else if (m[0].startsWith("{{/")) depth--;
    else if (depth === 0) return [body.slice(0, m.index), body.slice(m.index + m[0].length)];
  }
  return [body, ""];
}

// --- gallery -----------------------------------------------------------------------

/** Width and height of a WebP file, from its first chunk. */
function webpSize(path) {
  const b = readFileSync(join(ROOT, path));
  const chunk = b.toString("ascii", 12, 16);
  if (chunk === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (chunk === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  if (chunk === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  throw new Error(`not a WebP file: ${path}`);
}

/** content/gallery.json, without the pictures tools/gallery.mjs has not built yet. */
const galleryData = readJson("content/gallery.json");
const pictures = galleryData.pictures.flatMap((p) => {
  if (!galleryData.themes.includes(p.theme)) throw new Error(`gallery ${p.file}: unknown theme "${p.theme}"`);
  for (const l of site.languages) if (!p.caption[l.code]) throw new Error(`gallery ${p.file}: no ${l.code} caption`);
  if (![480, 960, 1920].every((w) => existsSync(join(ROOT, `static/shots/${p.file}-${w}.webp`)))) return [];
  const [w, h] = webpSize(`static/shots/${p.file}-1920.webp`);
  const [tw, th] = webpSize(`static/shots/${p.file}-480.webp`);
  return [{ ...p, hero: Boolean(p.hero), featured: Boolean(p.featured), w, h, tw, th }];
});

// --- short videos ------------------------------------------------------------------

/** content/videos.json, without the videos tools/videos.mjs has not built yet. */
const clipData = readJson("content/videos.json").videos.filter((v) => {
  for (const l of site.languages) if (!v.title[l.code]) throw new Error(`video ${v.file}: no ${l.code} title`);
  return ["mp4", "webp"].every((ext) => existsSync(join(ROOT, `static/videos/${v.file}.${ext}`)));
});

// --- build the per-language context ------------------------------------------------

const langs = site.languages;
const isDefault = (l) => l.code === site.defaultLang;
/** Relative prefix back to the site root, so pages work under a repo subpath too. */
const baseFor = (l) => (isDefault(l) ? "" : "../");
const urlFor = (l) => site.origin + l.path;

const fmt = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

function buildContext(lang) {
  const t = readJson(`content/${lang.code}.json`);
  const base = baseFor(lang);
  const year = new Date().getFullYear();

  const links = site.links
    .filter((l) => l.url)
    .map((l) => ({
      ...l,
      label: t.links[l.id] ?? l.id,
      external: !/^(mailto|tel):/.test(l.url),
    }));

  const shots = pictures.map((p) => ({ ...p, caption: p.caption[lang.code] }));
  const slides = (shots.some((p) => p.hero) ? shots.filter((p) => p.hero) : shots.slice(0, 1)).map((p, i) => ({
    ...p,
    slideLabel: fmt(t.screenshots.slide, { number: i + 1 }),
  }));
  const themes = galleryData.themes
    .filter((id) => shots.some((p) => p.theme === id))
    .map((id) => ({ id, label: t.screenshots[id] }));

  const features = site.features.map((f, i) => ({
    ...f,
    title: t.features[f.id].title,
    text: t.features[f.id].text,
    imageAlt: t.features[f.id].imageAlt,
    flip: i % 2 === 1,
  }));

  const roadmap = site.roadmap.map((g) => ({
    ...g,
    title: t.roadmap.groups[g.id],
    items: g.items.map((it) => ({
      ...it,
      label: t.roadmap.items[it.id],
      statusLabel: t.roadmap[it.status],
      done: it.status === "done",
      planned: it.status === "planned",
    })),
  }));

  const videos = [
    ...(site.trailerId ? [{ id: site.trailerId, title: t.media.trailerTitle, featured: true }] : []),
    ...site.videos.map((v) => ({ ...v, title: v.titleKey ? lookup(t, v.titleKey) : v.title, featured: false })),
  ].map((v) => ({
    ...v,
    playLabel: fmt(t.media.playLabel, { title: v.title }),
    thumbAlt: fmt(t.media.thumbAlt, { title: v.title }),
  }));

  const clips = clipData.map((v) => ({
    file: v.file,
    title: v.title[lang.code],
    playLabel: fmt(t.clips.play, { title: v.title[lang.code] }),
  }));

  return {
    t,
    clips,
    hasClips: clips.length > 0,
    showAllClipsLabel: fmt(t.clips.showAll, { count: clips.length }),
    site,
    base,
    lang: lang.code,
    langName: lang.name,
    canonical: urlFor(lang),
    ogLocale: { en: "en_US", ru: "ru_RU", fi: "fi_FI", es: "es_ES", de: "de_DE", ja: "ja_JP", fr: "fr_FR", "pt-BR": "pt_BR", pl: "pl_PL", it: "it_IT" }[lang.code],
    year,
    rights: fmt(t.footer.rights, { year }),
    otherLangs: langs.map((l) => ({
      code: l.code,
      name: l.name,
      href: base + (isDefault(l) ? "" : `${l.code}/`),
      current: l.code === lang.code,
      switchLabel: fmt(t.langBanner.switch, { language: l.name }),
      bannerText: fmt(t.langBanner.text, { language: l.name }),
    })),
    /** The studio site (peikkolabs.com) has the same /<code>/ paths for the same languages. */
    studioUrl: `https://peikkolabs.com/${isDefault(lang) ? "" : `${lang.code}/`}`,
    hreflang: langs.map((l) => ({ code: l.code, url: urlFor(l) })),
    xDefault: site.origin + "/",
    links,
    shots,
    slides,
    themes,
    hasShots: shots.length > 0,
    showAllLabel: fmt(t.screenshots.showAll, { count: shots.length }),
    features,
    roadmap,
    videos,
    hasSteam: Boolean(site.steamUrl),
    hasItch: Boolean(site.itchUrl),
    itchUrl: site.itchUrl,
    hasItchWidget: Boolean(site.itchWidgetUrl),
    itchWidgetUrl: site.itchWidgetUrl,
    hasTrailer: Boolean(site.trailerId),
    trailer: videos.find((v) => v.featured),
    moreVideos: videos.filter((v) => !v.featured),
    hasMoreVideos: videos.some((v) => !v.featured),
    hasLinks: links.length > 0,
    steamUrl: site.steamUrl,
  };
}

// --- write -------------------------------------------------------------------------

const written = [];
function write(relPath, contents) {
  const full = join(ROOT, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, contents);
  written.push(relPath);
}

for (const lang of langs) {
  const outPath = isDefault(lang) ? "index.html" : `${lang.code}/index.html`;
  write(outPath, render(template, buildContext(lang)));
}

// --- press kit (English only) ------------------------------------------------------

const press = readJson("content/press.json");
const sizeOf = (p) => `${Math.round(statSync(join(ROOT, p)).size / 1e6)} MB`;
const linkify = (s) =>
  escapeHtml(s)
    .replace(/https:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)
    .replace(/[\w.]+@[\w.]+\w/g, (mail) => `<a href="mailto:${mail}">${mail}</a>`);
const en = readJson("content/en.json");
write(
  "press/index.html",
  render(read("tools/press.html"), {
    site,
    p: { ...press, facts: press.facts.map((f) => ({ ...f, html: linkify(f.value) })) },
    year: new Date().getFullYear(),
    zipSize: sizeOf("static/press/The_Ashgrove_Debt_press_kit.zip"),
    trailerSize: sizeOf("static/press/video/the-ashgrove-debt-trailer-1080p.mp4"),
    clips: clipData.map((v) => ({ file: v.file, title: v.title.en })),
    clipCount: clipData.length,
    languages: langs
      .filter((l) => !isDefault(l))
      .map((l) => {
        const t = readJson(`content/${l.code}.json`);
        return { ...l, tagline: t.hero.tagline, text: t.meta.description };
      }),
    groups: galleryData.themes.map((id) => ({
      label: en.screenshots[id],
      shots: pictures.filter((p) => p.theme === id).map((p) => ({ ...p, alt: p.caption.en })),
    })),
    art: [
      ["logo/the-ashgrove-debt-logo.png", "Game logo, transparent", 1124, 570, "pixel"],
      ["art/the-ashgrove-debt-key-art.png", "Key art", 1260, 1000, "pixel"],
      ["art/the-ashgrove-debt-icon.png", "App icon", 1024, 1024, "pixel"],
      ["logo/peikko-labs-logo.png", "Peikko Labs logo", 1024, 1024, "smooth"],
    ].map(([path, label, w, h, kind]) => ({ path, label, w, h, kind })),
    links: site.links
      .filter((l) => l.url && !/^mailto:/.test(l.url))
      .map((l) => ({ url: l.url, label: en.links[l.id] })),
  }),
);

const wikiUrls = buildWiki({ root: ROOT, site, render, write });

write(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${langs
  .map(
    (l) => `  <url>
    <loc>${urlFor(l)}</loc>
${langs.map((a) => `    <xhtml:link rel="alternate" hreflang="${a.code}" href="${urlFor(a)}"/>`).join("\n")}
    <xhtml:link rel="alternate" hreflang="x-default" href="${site.origin}/"/>
  </url>`,
  )
  .join("\n")}
  <url>
    <loc>${site.origin}/press/</loc>
  </url>
${wikiUrls.map((url) => `  <url>\n    <loc>${url}</loc>\n  </url>`).join("\n")}
</urlset>
`,
);

write("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${site.origin}/sitemap.xml\n`);

for (const p of written.filter((p) => !p.startsWith("wiki/"))) console.log("wrote", p);
console.log(`\n${written.length} files`);
