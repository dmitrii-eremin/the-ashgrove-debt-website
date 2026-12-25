/**
 * Checks the built wiki. Run after tools/gen.mjs:
 *
 *     node tools/check-wiki.mjs
 *
 * Exits with 1 on: a broken link or anchor, a page without exactly one h1, a journal entry,
 * quest or book missing from the pages or the search, a spoiler word where a reader who did
 * not ask would see it, or a picture from anywhere but static/img.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { visibleText, guardPattern } from "./wiki-md.mjs";
import { localizedConfig, overlay, tx } from "./wiki-i18n.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

const site = json("content/site.json");
const failures = {};
const fail = (kind, message) => (failures[kind] ??= []).push(message);
let links = 0;
let pictures = 0;

function checkLanguage(lang) {
const english = lang === site.defaultLang;
const dir = english ? "wiki" : `${lang}/wiki`;
const base = json("content/wiki/wiki.json");
const cfg = localizedConfig(base, english ? null : json(`content/wiki/i18n/${lang}/wiki.json`));
const guard = guardPattern(base.guardWords, lang, cfg.guardStems);
const data = (name) => {
  const out = json(`content/wiki/data/${name}.json`);
  if (!english) overlay(out, json(`content/wiki/data/${lang}/${name}.json`), name);
  return out;
};
const files = readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".html")).sort();
const html = new Map(files.map((f) => [f, read(`${dir}/${f}`)]));
const ids = new Map([...html].map(([f, s]) => [f, new Set([...s.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]))]));
const spoilerPage = new Set([...html].filter(([, s]) => s.includes('class="page page--spoiler"')).map(([f]) => f));

// ---------- links, anchors, pictures, headings ----------
for (const [file, source] of html) {
  for (const [, tag, attr, raw] of source.matchAll(/<(a|link|img|script|source)\b[^>]*?\s(href|src|srcset)="([^"]*)"/g)) {
    for (const url of attr === "srcset" ? raw.split(",").map((s) => s.trim().split(" ")[0]) : [unescape(raw)]) {
      if (/^(https?:|mailto:)/.test(url)) {
        if (tag === "img") fail("picture", `${dir}/${file}: ${url}`);
        continue;
      }
      links++;
      const [path, anchor] = url.split("#");
      const target = path ? normalize(join(dir, path.endsWith("/") ? `${path}index.html` : path)) : `${dir}/${file}`;
      if (tag === "img") {
        pictures++;
        if (!target.startsWith("static/img/")) fail("picture", `${dir}/${file}: ${url}`);
      }
      if (!existsSync(join(ROOT, target))) fail("link", `${dir}/${file}: ${url}`);
      else if (anchor && target.startsWith(`${dir}/`) && !ids.get(target.slice(dir.length + 1))?.has(decodeURIComponent(anchor))) fail("anchor", `${dir}/${file}: ${url}`);
    }
  }
  const h1 = source.match(/<h1\b/g)?.length ?? 0;
  if (h1 !== 1) fail("h1", `${dir}/${file}: ${h1}`);
  const seen = [...source.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  for (const id of new Set(seen.filter((id, i) => seen.indexOf(id) !== i))) fail("duplicate id", `${dir}/${file}: ${id}`);
}

// ---------- coverage ----------
const open = json(`${dir}/search.json`);
const hidden = json(`${dir}/search-spoilers.json`);
const found = new Map(); // searchable name -> [{slug, anchor}]
for (const [title, slug, , aliases] of [...open, ...hidden]) {
  for (const [name, anchor] of [[title, ""], ...aliases]) {
    // "Carrot (crops)" and "Bed (blue)" are found by "Carrot" and "Bed".
    for (const key of new Set([name, name.replace(/ \([^)]*\)$/, "")])) {
      if (!found.has(key)) found.set(key, []);
      found.get(key).push({ slug, anchor });
    }
  }
}
const coverage = (kind, id, name) => {
  const hits = found.get(name);
  if (!hits) return fail("coverage", `${kind} ${id}: "${name}" is not in the search`);
  if (!hits.some((h) => html.has(`${h.slug}.html`) && (!h.anchor || ids.get(`${h.slug}.html`).has(h.anchor)))) fail("coverage", `${kind} ${id}: "${name}" has no page or row`);
};
const entries = data("entries");
const quests = data("quests");
const books = data("books");
for (const e of entries) coverage("entry", e.id, tx(e, "name"));
for (const q of quests) coverage("quest", q.id, tx(q, "title"));
for (const b of books) coverage("book", b.id, tx(b, "title"));
// Every member of a shared page has its own row.
const searchable = new Set([...open, ...hidden].flatMap(([, slug, , aliases]) => aliases.map(([name, anchor]) => `${slug}#${anchor}`)));
for (const key of searchable) {
  const [slug, anchor] = key.split("#");
  if (anchor && !ids.get(`${slug}.html`)?.has(anchor)) fail("coverage", `search points at missing row ${key}`);
}

// ---------- spoilers ----------
let openPages = 0;
for (const [file, source] of html) {
  const metas = [...source.matchAll(/<title>([^<]*)<\/title>|<meta\b[^>]*\bcontent="([^"]*)"/g)].map((m) => unescape(m[1] ?? m[2])).filter((v) => !v.startsWith("http"));
  for (const value of metas) {
    const hit = guard.exec(value);
    if (hit) fail("spoiler in meta", `${dir}/${file}: "${hit[1]}"`);
  }
  if (spoilerPage.has(file)) {
    if (!source.includes('content="nosnippet"')) fail("spoiler page", `${dir}/${file}: no nosnippet`);
    if (!source.includes('<details class="spoiler-body" data-nosnippet>')) fail("spoiler page", `${dir}/${file}: body not folded`);
    const title = /<title>([^<]*)<\/title>/.exec(source)[1];
    if (!title.startsWith(`${cfg.ui.spoilerPage} ·`)) fail("spoiler page", `${dir}/${file}: title "${title}"`);
    continue;
  }
  openPages++;
  if (/<details class="spoiler(-body)?"[^>]*\sopen/.test(source)) fail("spoiler page", `${dir}/${file}: a fold is open`);
  const hit = guard.exec(visibleText(source));
  if (hit) fail("spoiler in text", `${dir}/${file}: "${hit[1]}"`);
}
const openSearch = guard.exec(read(`${dir}/search.json`));
if (openSearch) fail("spoiler in search", openSearch[1]);
for (const [, slug] of open) if (spoilerPage.has(`${slug}.html`)) fail("spoiler in search", `${slug} is listed as open`);
const sitemap = read("sitemap.xml");
for (const file of spoilerPage) if (sitemap.includes(`${site.origin}/${dir}/${file}<`)) fail("spoiler in sitemap", `${dir}/${file}`);
const marketing = english ? "index.html" : `${lang}/index.html`;
const shown = guard.exec(visibleText(read(marketing)));
if (shown) fail("spoiler in marketing page", `${marketing}: "${shown[1]}"`);

// ---------- words that do not belong ----------
const banned = /\b(Fandom|AI|[Ff]ree of charge|[Pp]roposal|planner|TODO)\b|\bidea #|\.(gd|tres|md)\b|\bBuilt(:| \(#)|\(#\d+\)/;
for (const [file, source] of html) {
  const main = source.slice(source.indexOf("<main"), source.indexOf("</main>")).replace(/<[^>]+>/g, " ");
  const hit = banned.exec(main);
  if (hit) fail("wording", `${dir}/${file}: "${hit[0]}" in "${main.slice(Math.max(0, hit.index - 50), hit.index + 30).replace(/\s+/g, " ")}"`);
}

console.log(`${lang}: pages: ${files.length} (${openPages} open, ${spoilerPage.size} spoiler)`);
console.log(`coverage: ${entries.length} entries, ${quests.length} quests, ${books.length} books; search records: ${open.length} open, ${hidden.length} spoiler`);
}

for (const { code } of site.languages) checkLanguage(code);
for (const css of ["static/wiki.css", "static/site.css"]) {
  for (const [, url] of read(css).matchAll(/url\(["']?([^"')]+)/g)) {
    if (!/^(img|fonts)\//.test(url) || !existsSync(join(ROOT, "static", url))) fail("picture", `${css}: ${url}`);
  }
}
console.log(`local links and pictures checked: ${links} (${pictures} pictures)`);

// ---------- word counts of the written pages (a report, not a check) ----------
for (const [kind, dir] of [["articles", "content/wiki/articles"], ["quests", "content/wiki/quests"]]) {
  const counts = readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const body = read(`${dir}/${f}`).split(/^---$/m).slice(2).join("---")
        .replace(/:::spoiler|:::|\{\{[^}]*\}\}|\[\[(?:[^\]|]*\|)?|\]\]|[#*|>`-]+/g, " ");
      return [body.match(/[\p{L}\p{N}']+/gu)?.length ?? 0, f.slice(0, -3)];
    })
    .sort((a, b) => a[0] - b[0]);
  const at = (p) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))][0];
  console.log(`words in ${counts.length} ${kind}: min ${counts[0][0]}, median ${at(0.5)}, 90th percentile ${at(0.9)}`);
  console.log(`  shortest: ${counts.slice(0, 10).map(([n, name]) => `${name} ${n}`).join(", ")}`);
}

const kinds = Object.entries(failures);
for (const [kind, list] of kinds) console.log(`\nFAIL ${kind}: ${list.length}\n  ${list.slice(0, 15).join("\n  ")}`);
console.log(kinds.length ? "\nFAILED" : "OK: links, anchors, headings, coverage, spoilers, pictures, wording");
process.exit(kinds.length ? 1 : 0);
