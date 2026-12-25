/**
 * Checks the translated text of the wiki against the English:
 *
 *     node tools/check-translations.mjs [lang ...]
 *     node tools/check-translations.mjs --stamp [lang ...]   # also records which English was translated
 *
 * Reports missing files, files whose structure differs from the English page, and files whose
 * English changed since they were translated (their "source" line). Exits with 1 on any.
 */

import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontMatter } from "./wiki-md.mjs";
import { sourceStrings, hashOf } from "./wiki-i18n.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));

const args = process.argv.slice(2);
const stamp = args.includes("--stamp");
const site = json("content/site.json");
const langs = args.filter((a) => a !== "--stamp");
if (!langs.length) langs.push(...site.languages.map((l) => l.code).filter((c) => c !== site.defaultLang));

const source = sourceStrings(json("content/wiki/wiki.json"));
const problems = [];
const bad = (file, what) => problems.push(`${file}: ${what}`);

const all = (text, re) => [...text.matchAll(re)].map((m) => m[1] ?? m[0]).sort().join(" | ");
/** What must be the same in a page and its translation. */
const shape = (body) => ({
  headings: body.split("\n").filter((l) => /^#{2,3} /.test(l)).map((l) => l.split(" ")[0]).join(" "),
  "link targets": all(body, /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g),
  directives: all(body, /^\{\{[^}]+\}\}$/gm),
  "spoiler blocks": all(body, /^:::.*$/gm),
  "list items": String(body.match(/^(-|\d+\.) /gm)?.length ?? 0),
  "table rows": body.split("\n").filter((l) => l.startsWith("|")).map((l) => l.replace(/\[\[[^\]]*\]\]/g, "x").split("|").length).join(" "),
});

/** The same keys, list lengths, {placeholders} and [[link targets]] all the way down. */
function compare(en, loc, path, file) {
  if (typeof en === "string") {
    if (typeof loc !== "string" || (!loc.trim() && en.trim())) return bad(file, `${path}: missing`);
    for (const [name, re] of [["placeholders", /\{\w+\}/g], ["link targets", /\[\[([^\]|]+)/g]]) {
      if (path.startsWith("ui.") || name === "link targets") if (all(en, re) !== all(loc, re)) bad(file, `${path}: ${name} differ`);
    }
  } else if (Array.isArray(en) && path === "guardWords") {
    if (!Array.isArray(loc) || !loc.length) bad(file, "guardWords: missing");
  } else if (Array.isArray(en)) {
    if (!Array.isArray(loc) || loc.length !== en.length) return bad(file, `${path}: ${en.length} items expected`);
    en.forEach((v, i) => compare(v, loc[i], `${path}[${i}]`, file));
  } else {
    for (const key of Object.keys(en)) compare(en[key], loc?.[key], path ? `${path}.${key}` : key, file);
  }
}

for (const lang of langs) {
  const dir = `content/wiki/i18n/${lang}`;
  const strings = `${dir}/wiki.json`;
  const sourceHash = hashOf(JSON.stringify(source));
  if (!existsSync(join(ROOT, strings))) bad(strings, "missing");
  else {
    try {
      const loc = json(strings);
      compare(source, loc, "", strings);
      if (stamp) writeFileSync(join(ROOT, strings), `${JSON.stringify({ source: sourceHash, ...loc, ...{ source: sourceHash } }, null, 1)}\n`);
      else if (loc.source !== sourceHash) bad(strings, "the English changed since this was translated");
    } catch (error) {
      bad(strings, error.message);
    }
  }
  for (const kind of ["articles", "quests"]) {
    for (const f of readdirSync(join(ROOT, `content/wiki/${kind}`)).filter((n) => n.endsWith(".md")).sort()) {
      const file = `${dir}/${kind}/${f}`;
      if (!existsSync(join(ROOT, file))) {
        bad(file, "missing");
        continue;
      }
      try {
        const english = read(`content/wiki/${kind}/${f}`);
        const en = parseFrontMatter(english, f);
        const loc = parseFrontMatter(read(file), file);
        for (const key of kind === "articles" ? ["title", "summary"] : ["summary"]) if (!loc.meta[key]) bad(file, `no "${key}"`);
        if ((en.meta.infobox?.length ?? 0) !== (loc.meta.infobox?.length ?? 0)) bad(file, "infobox lines differ");
        for (const line of loc.meta.infobox ?? []) if (!/^[^:]+:\s*.+$/.test(line)) bad(file, `infobox line needs "Label: value" with an ASCII colon: ${line}`);
        const links = (m) => all([m.summary, ...(m.infobox ?? [])].join("\n"), /\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g);
        if (links(en.meta) !== links(loc.meta)) bad(file, "link targets in the front matter differ");
        const a = shape(en.body);
        const b = shape(loc.body);
        for (const key of Object.keys(a)) if (a[key] !== b[key]) bad(file, `${key} differ (English: ${a[key].slice(0, 200)})`);
        if (en.body.trim() === loc.body.trim() && en.body.length > 80) bad(file, "not translated");
        const hash = hashOf(english);
        if (stamp) {
          const text = read(file).replace(/^source:.*\n/m, "").replace(/^---\n/, `---\nsource: ${hash}\n`);
          writeFileSync(join(ROOT, file), text);
        } else if (loc.meta.source !== hash) bad(file, "the English changed since this was translated");
      } catch (error) {
        bad(file, error.message);
      }
    }
  }
}

if (problems.length) console.log(problems.slice(0, 60).join("\n"));
console.log(problems.length ? `FAILED: ${problems.length} problems` : `OK: ${langs.join(", ")}`);
process.exit(problems.length ? 1 : 0);
