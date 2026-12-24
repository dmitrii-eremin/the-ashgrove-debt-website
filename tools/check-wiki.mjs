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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

const cfg = json("content/wiki/wiki.json");
const guard = guardPattern(cfg.guardWords);
const files = readdirSync(join(ROOT, "wiki")).filter((f) => f.endsWith(".html")).sort();
const html = new Map(files.map((f) => [f, read(`wiki/${f}`)]));
const ids = new Map([...html].map(([f, s]) => [f, new Set([...s.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]))]));
const spoilerPage = new Set([...html].filter(([, s]) => s.includes('class="page page--spoiler"')).map(([f]) => f));

const failures = {};
const fail = (kind, message) => (failures[kind] ??= []).push(message);

// ---------- links, anchors, pictures, headings ----------
let links = 0;
let pictures = 0;
for (const [file, source] of html) {
  for (const [, tag, attr, raw] of source.matchAll(/<(a|link|img|script|source)\b[^>]*?\s(href|src|srcset)="([^"]*)"/g)) {
    for (const url of attr === "srcset" ? raw.split(",").map((s) => s.trim().split(" ")[0]) : [unescape(raw)]) {
      if (/^(https?:|mailto:)/.test(url)) {
        if (tag === "img") fail("picture", `${file}: ${url}`);
        continue;
      }
      links++;
      const [path, anchor] = url.split("#");
      const target = path ? normalize(join("wiki", path.endsWith("/") ? `${path}index.html` : path)) : `wiki/${file}`;
      if (tag === "img") {
        pictures++;
        if (!target.startsWith("static/img/")) fail("picture", `${file}: ${url}`);
      }
      if (!existsSync(join(ROOT, target))) fail("link", `${file}: ${url}`);
      else if (anchor && target.startsWith("wiki/") && !ids.get(target.slice(5))?.has(decodeURIComponent(anchor))) fail("anchor", `${file}: ${url}`);
    }
  }
  const h1 = source.match(/<h1\b/g)?.length ?? 0;
  if (h1 !== 1) fail("h1", `${file}: ${h1}`);
  const seen = [...source.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  for (const id of new Set(seen.filter((id, i) => seen.indexOf(id) !== i))) fail("duplicate id", `${file}: ${id}`);
}
for (const css of ["static/wiki.css", "static/site.css"]) {
  for (const [, url] of read(css).matchAll(/url\(["']?([^"')]+)/g)) {
    if (!/^(img|fonts)\//.test(url) || !existsSync(join(ROOT, "static", url))) fail("picture", `${css}: ${url}`);
  }
}

// ---------- coverage ----------
const open = json("wiki/search.json");
const hidden = json("wiki/search-spoilers.json");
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
const entries = json("content/wiki/data/entries.json");
const quests = json("content/wiki/data/quests.json");
const books = json("content/wiki/data/books.json");
for (const e of entries) coverage("entry", e.id, e.name);
for (const q of quests) coverage("quest", q.id, q.title);
for (const b of books) coverage("book", b.id, b.title);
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
    if (hit) fail("spoiler in meta", `${file}: "${hit[1]}"`);
  }
  if (spoilerPage.has(file)) {
    if (!source.includes('content="nosnippet"')) fail("spoiler page", `${file}: no nosnippet`);
    if (!source.includes('<details class="spoiler-body" data-nosnippet>')) fail("spoiler page", `${file}: body not folded`);
    const title = /<title>([^<]*)<\/title>/.exec(source)[1];
    if (!title.startsWith(`${cfg.ui.spoilerPage} ·`)) fail("spoiler page", `${file}: title "${title}"`);
    continue;
  }
  openPages++;
  if (/<details class="spoiler(-body)?"[^>]*\sopen/.test(source)) fail("spoiler page", `${file}: a fold is open`);
  const hit = guard.exec(visibleText(source));
  if (hit) fail("spoiler in text", `${file}: "${hit[1]}"`);
}
const openSearch = guard.exec(read("wiki/search.json"));
if (openSearch) fail("spoiler in search", openSearch[1]);
for (const [, slug] of open) if (spoilerPage.has(`${slug}.html`)) fail("spoiler in search", `${slug} is listed as open`);
const sitemap = read("sitemap.xml");
for (const file of spoilerPage) if (sitemap.includes(`/wiki/${file}<`)) fail("spoiler in sitemap", file);
for (const file of readdirSync(ROOT).concat(cfg ? ["ru", "fi", "es", "de", "ja", "fr", "pt-BR", "pl", "it"].map((l) => `${l}/index.html`) : [])) {
  if (!file.endsWith("index.html")) continue;
  const hit = guard.exec(visibleText(read(file)));
  if (hit) fail("spoiler in marketing page", `${file}: "${hit[1]}"`);
}

// ---------- words that do not belong ----------
const banned = /\b(Fandom|AI|[Ff]ree of charge|[Pp]roposal|planner|TODO)\b|\bidea #|\.(gd|tres|md)\b|\bBuilt(:| \(#)|\(#\d+\)/;
for (const [file, source] of html) {
  const main = source.slice(source.indexOf("<main"), source.indexOf("</main>")).replace(/<[^>]+>/g, " ");
  const hit = banned.exec(main);
  if (hit) fail("wording", `${file}: "${hit[0]}" in "${main.slice(Math.max(0, hit.index - 50), hit.index + 30).replace(/\s+/g, " ")}"`);
}

console.log(`pages: ${files.length} (${openPages} open, ${spoilerPage.size} spoiler)`);
console.log(`local links and pictures checked: ${links} (${pictures} pictures)`);
console.log(`coverage: ${entries.length} entries, ${quests.length} quests, ${books.length} books; search records: ${open.length} open, ${hidden.length} spoiler`);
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
