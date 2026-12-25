/**
 * Builds the wiki (wiki/*.html, wiki/search*.json) from content/wiki/. Called by tools/gen.mjs.
 *
 * content/wiki/data/*.json     facts written by tools/export_website_wiki.gd in the game repository
 * content/wiki/articles/*.md   written pages; "claims" joins data entries, biomes and jobs to them
 * content/wiki/quests/*.md     summary and tips of each quest, joined with its exported steps
 * content/wiki/wiki.json       interface text, menus, categories, spoiler list, names
 *
 * content/wiki/i18n/<lang>/    translations (see wiki-i18n.mjs); content/wiki/data/<lang>/ the game's
 *
 * English goes to wiki/, every other language to <lang>/wiki/. Both are emptied and written again
 * on every run: never hand-edit them. Slugs and section anchors are English in every language.
 */

import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { entryLead, groupLead, plainLead } from "./wiki-lead.mjs";
import { DATA_FILES, localizedConfig, overlay, tx, englishJson } from "./wiki-i18n.mjs";
import { escapeHtml, slugify, parseFrontMatter, inline, markdown, visibleText, guardPattern } from "./wiki-md.mjs";

const LONG_LIST = 8;
const HUGE_LIST = 40;
const NAVBOX_MAX = 90;

/** Captions whose values are separate things; other values belong together on one line. */
const LIST_CAPTIONS = new Set(["Made at a workbench", "Used in", "Active", "Seasons", "Found in", "Attack", "Gives", "Time of day", "Habitat", "Sells", "Buys", "Teaches", "See also", "A treat for", "Needs", "Planted from", "Laid by", "Eats", "Lays", "Milk from", "Gathered from", "In other bottles", "Grown from", "Ores", "Tips in crowns", "Price in crowns"]);

const EMBLEMS = {
  sword: "M19 3h2v2l-9.5 9.5 1.5 1.5-1.4 1.4-1.6-1.6-3 3 .9.9-1.4 1.4-3.2-3.2 1.4-1.4.9.9 3-3L5.9 11.9l1.4-1.4 1.5 1.5L18.3 2.5Z",
  leaf: "M20 4C10 4 4 9 4 16c0 1.4.3 2.7.8 3.8L3 21.6 4.4 23l1.9-1.9C7.400 21.700 8.700 22 10 22c7 0 11-7 10-18ZM8 17c2-5 5-7 9-9-3 3-6 6-8 10Z",
  paw: "M12 11c3 0 6 4 6 6.5S16 20 12 19s-6 1-6-1.5S9 11 12 11ZM5 8a2 2.6 0 1 1 0 5 2 2.6 0 0 1 0-5Zm14 0a2 2.6 0 1 1 0 5 2 2.6 0 0 1 0-5ZM9 3a2 2.8 0 1 1 0 6 2 2.8 0 0 1 0-6Zm6 0a2 2.8 0 1 1 0 6 2 2.8 0 0 1 0-6Z",
  flask: "M9 2h6v2h-1v5l5 9c.9 1.8-.3 4-2.3 4H7.300C5.300 22 4.100 19.800 5 18l5-9V4H9V2Zm1.6 10-2.200 4h7.200l-2.200-4Z",
  book: "M4 4c3-1.5 6-1 8 1 2-2 5-2.5 8-1v15c-3-1.2-6-.8-8 1-2-1.8-5-2.2-8-1V4Zm2 1.400v11.300c2-.4 3.600 0 5 .8V7c-1.400-1.600-3.200-2.100-5-1.600Zm12 0c-1.800-.5-3.600 0-5 1.600v10.500c1.400-.8 3-1.200 5-.8V5.400Z",
  person: "M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 11c5 0 9 3.500 9 9H3c0-5.500 4-9 9-9Z",
  star: "m12 2 2.900 6.400 7.100.8-5.300 4.700 1.500 6.900L12 17.300l-6.200 3.500 1.500-6.900L2 9.200l7.100-.8Z",
  house: "M12 3 2 12h3v9h5v-6h4v6h5v-9h3Z",
};
const CATEGORY_EMBLEM = { Weapons: "sword", Tools: "sword", Armour: "sword", Accessories: "star", Potions: "flask", Food: "leaf", Materials: "house", Plants: "leaf", Crops: "leaf", "Wild plants": "leaf", "Fruit trees": "leaf", "Seeds and saplings": "leaf", Creatures: "paw", "Farm animals": "paw", "Animals and eggs": "paw", "Night creatures": "paw", "Wild animals": "paw", Insects: "paw", Pets: "paw", Characters: "person", Items: "flask", Magic: "star", Spells: "star", Quests: "star", "Main quests": "star", "Side quests": "star", Story: "book", Books: "book", Guides: "book", World: "house" };

export function buildWiki({ root, site, render, write }) {
  return site.languages.flatMap((l) => buildLanguage({ root, site, render, write, lang: l.code }));
}

function buildLanguage({ root, site, render, write, lang }) {
  const english = lang === site.defaultLang;
  const dir = english ? "wiki" : `${lang}/wiki`;
  const up = english ? "../" : "../../";
  const read = (p) => readFileSync(join(root, p), "utf8");
  const json = (p) => JSON.parse(read(p));
  const i18n = `content/wiki/i18n/${lang}`;
  const cfg = localizedConfig(json("content/wiki/wiki.json"), english ? null : json(`${i18n}/wiki.json`));
  const ui = cfg.ui;
  const t = json(`content/${lang}.json`);
  const template = read("tools/wiki-page.html");
  const data = Object.fromEntries(DATA_FILES.map((n) => [n, json(`content/wiki/data/${n}.json`)]));
  if (!english) for (const n of DATA_FILES) overlay(data[n], json(`content/wiki/data/${lang}/${n}.json`), n);
  const catName = (c) => cfg.categoryStrings?.[c]?.name ?? c;
  const catText = (c) => cfg.categoryStrings?.[c]?.text ?? cfg.categories[c].text;
  const spoilerIds = new Set(cfg.spoilerIds);
  const guard = guardPattern(cfg.guardWords, lang, cfg.guardStems);

  const entryById = new Map(data.entries.map((e) => [e.id, e]));
  const bookById = new Map(data.books.map((b) => [b.id, b]));
  const questById = new Map(data.quests.map((q) => [q.id, q]));
  const known = (id) => entryById.has(id) || questById.has(id);
  for (const id of spoilerIds) if (!known(id)) throw new Error(`wiki.json spoilerIds: unknown id ${id}`);

  // ---------- page registry ----------

  const pages = [];
  const bySlug = new Map();
  const byName = new Map(); // lower-cased name -> {page, anchor}
  const byId = new Map(); // entry, quest and biome ids -> {page, anchor}

  /** `name` is the English name links use; `label` what a link with no text of its own says. */
  const addName = (name, page, anchor = "", label = "") => {
    const key = name.toLowerCase();
    if (!byName.has(key)) byName.set(key, { page, anchor, label });
  };

  function addPage({ title, name = title, cats, spoiler = false, suffix, kind, slug }) {
    let fullTitle = title;
    let s = slug || slugify(title);
    if (bySlug.has(s) || byName.has(fullTitle.toLowerCase())) {
      const extra = suffix || cats[0];
      fullTitle = `${title} (${extra.toLowerCase()})`;
      s = slugify(fullTitle);
    }
    if (!s || bySlug.has(s) || ["index", "all-pages"].includes(s)) throw new Error(`duplicate or empty slug "${s}" for ${title}`);
    for (const c of cats) if (!cfg.categories[c]) throw new Error(`${title}: unknown category "${c}"`);
    const extra = english ? (suffix || cats[0]).toLowerCase() : catName(cats[0]);
    const shownName = fullTitle === title ? name : `${name} (${extra})`;
    const page = { slug: s, title: fullTitle, name: shownName, cats, spoiler, kind, lead: "", sections: [], rows: [], image: "", summary: "", aliases: [], links: new Set(), related: null };
    pages.push(page);
    bySlug.set(s, page);
    addName(fullTitle, page);
    return page;
  }

  // ---------- links and values ----------

  function anchorTo(from, page, anchor, text) {
    if (from && from !== page) from.links.add(page);
    const href = `${page.slug}.html${anchor ? `#${anchor}` : ""}`;
    if (page.spoiler) return `<a class="spoiler-link" href="${href}"><span class="sp-hidden">${escapeHtml(ui.spoiler)}</span><span class="sp-name">${escapeHtml(text)}</span></a>`;
    return `<a href="${href}">${escapeHtml(text)}</a>`;
  }

  const linker = (from, file) => (target, text) => {
    const [name, anchor] = target.split("#");
    const hit = byName.get((cfg.aliases[name] ?? name).toLowerCase());
    // A name that is no page may be a category.
    if (!hit && cfg.categories[name]) return `<a href="category-${slugify(name)}.html">${escapeHtml(text ?? catName(name))}</a>`;
    if (!hit) throw new Error(`${file}: unknown link target [[${target}]]`);
    if (anchor) from.anchorsWanted?.push([hit.page, anchor]);
    return anchorTo(from, hit.page, anchor ?? hit.anchor, text ?? (english ? name : hit.label || hit.page.name));
  };

  function value(page, v) {
    if (v.link) {
      const hit = byId.get(v.link);
      if (!hit) throw new Error(`${page.title}: value links to unknown id ${v.link}`);
      // Keep a count that the game wrote into the label ("Timber ×1").
      return anchorTo(page, hit.page, hit.anchor, tx(v));
    }
    const hit = byName.get((cfg.valueLinks[v.text] ?? "").toLowerCase()) ?? byId.get(`place:${v.text}`);
    return hit ? anchorTo(page, hit.page, hit.anchor, tx(v)) : escapeHtml(tx(v));
  }

  /** Links with the same text to the same page become one link with a count. */
  function mergeSame(items) {
    const seen = new Map();
    for (const html of items) {
      const key = html.replace(/(href="[^"#]*)#[^"]*"/g, '$1"');
      const hit = seen.get(key);
      if (hit) hit.n++;
      else seen.set(key, { html, key, n: 1 });
    }
    return [...seen.values()].map((m) => (m.n === 1 ? m.html : `${m.key} <span class="count">${escapeHtml(ui.kindsCount.replace("{count}", m.n))}</span>`));
  }

  /** One caption's values as HTML. Several facts may share a caption (several shops). */
  function factHtml(page, caption, facts) {
    if (LIST_CAPTIONS.has(caption)) {
      const all = mergeSame(facts.flatMap((f) => f.values.map((v) => value(page, v))));
      return all.length === 1 ? all[0] : `<ul class="${all.length > LONG_LIST ? "columns" : "plain"}">${all.map((h) => `<li>${h}</li>`).join("")}</ul>`;
    }
    // "Bone ×1 40%" reads as one thing; a shop, its price and its towns are told apart.
    const gap = caption === "Drops" || caption === "Dropped by" ? " " : " · ";
    const lines = mergeSame(facts.map((f) => f.values.map((v) => value(page, v)).join(gap)));
    return lines.length === 1 ? lines[0] : `<ul class="plain">${lines.map((h) => `<li>${h}</li>`).join("")}</ul>`;
  }

  const byCaption = (facts) => {
    const out = new Map();
    for (const f of facts) {
      if (!out.has(f.caption)) out.set(f.caption, []);
      out.get(f.caption).push(f);
    }
    return out;
  };
  const valueCount = (facts) => facts.reduce((n, f) => n + f.values.length, 0);

  /** `key` is English and makes the anchor; `title` is what the page shows. */
  const section = (page, key, title, html, level = 2) => {
    let id = slugify(key) || "section";
    for (let n = 2; page.sections.some((s) => s.id === id); n++) id = `${slugify(key)}-${n}`;
    page.sections.push({ id, level, title: escapeHtml(title), html });
  };

  const longList = (html, count) => (count > HUGE_LIST ? `<details class="more"><summary>${escapeHtml(ui.showAll.replace("{count}", count))}</summary>${html}</details>` : html);

  /** Facts into the infobox; long lists become sections of their own. */
  function addFacts(page, facts) {
    for (const [key, list] of byCaption(facts)) {
      // "See also" is the page's own closing section.
      const caption = key === "See also" ? ui.related : tx(list[0], "caption");
      const count = valueCount(list);
      if (count > LONG_LIST) section(page, key === "See also" ? "Related" : key, caption, longList(factHtml(page, key, list), count));
      else page.rows.push({ label: caption, html: factHtml(page, key, list) });
    }
  }

  const paragraphs = (text) =>
    text
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
      .join("");
  const journal = (note) => (note ? `<blockquote class="journal"><p>${escapeHtml(note)}</p><footer>${escapeHtml(ui.journalSource)}</footer></blockquote>` : "");

  // ---------- written pages ----------

  const articles = readdirSync(join(root, "content/wiki/articles"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => {
      const file = `content/wiki/articles/${f}`;
      const { meta, body } = parseFrontMatter(read(file), file);
      for (const key of ["title", "category", "summary"]) if (!meta[key]) throw new Error(`${file}: missing "${key}"`);
      if (english) return { file, meta, body };
      // The structure is the English page's; only what a reader reads is taken from the translation.
      const translated = `${i18n}/articles/${f}`;
      const loc = parseFrontMatter(read(translated), translated);
      const ids = markdown(body, { link: () => "", file, spoilerLabel: "", directive: () => "" }).sections.map((s) => s.id);
      return { file: translated, meta, body: loc.body, loc: loc.meta, ids };
    });

  const claimed = new Map(); // entry id or biome:<id> or "jobs" -> article page
  const csv = (s) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : []);
  for (const a of articles) {
    const page = addPage({ title: a.meta.title, name: a.loc?.title ?? a.meta.title, cats: csv(a.meta.category), spoiler: a.meta.spoiler === "page", kind: "article" });
    a.page = page;
    page.article = a;
    page.summary = a.loc?.summary ?? a.meta.summary;
    page.image = a.meta.image ?? "";
    for (const id of csv(a.meta.claims)) {
      if (claimed.has(id)) throw new Error(`${a.file}: ${id} is already claimed`);
      claimed.set(id, page);
    }
    for (const name of csv(a.meta.aliases)) addName(name, page);
    for (const name of csv(a.loc ? a.loc.aliases : a.meta.aliases)) page.aliases.push([name, ""]);
  }
  for (const id of claimed.keys()) {
    if (id === "jobs") continue;
    if (id.startsWith("biome:")) {
      if (!data.biomes.some((b) => b.id === id.slice(6))) throw new Error(`unknown biome ${id}`);
    } else if (!entryById.has(id)) throw new Error(`claims unknown id ${id}`);
  }
  for (const b of data.biomes) {
    const page = claimed.get(`biome:${b.id}`);
    if (!page) throw new Error(`no article claims biome:${b.id}`);
    byId.set(`place:${b.name}`, { page, anchor: "" });
    addName(b.name, page, "", tx(b, "name"));
    if (tx(b, "name") !== page.name) page.aliases.push([tx(b, "name"), ""]);
  }

  // ---------- data pages ----------

  const sectionKey = (e) => `${e.tab}/${e.section}`;
  const category = (e) => {
    const c = cfg.sectionCategories[sectionKey(e)];
    if (!c) throw new Error(`no category for ${sectionKey(e)}`);
    return c;
  };
  const code = (e) => e.id.slice(e.id.indexOf(":") + 1);

  const groups = new Map();
  const order = ["people", "creatures", "items", "plants", "magic", "topics"];
  for (const e of [...data.entries].sort((a, b) => order.indexOf(a.tab) - order.indexOf(b.tab))) {
    if (claimed.has(e.id)) continue;
    let key = e.group || e.id;
    if (e.tab === "people" || e.tab === "magic" || bookById.has(e.id)) key = e.id;
    // Each crop and fruit tree has its own times and seeds, so its own page.
    if (e.section === "crop" || e.section === "fruit_tree") key = e.id;
    // Insects share a page only when every fact is the same.
    if (e.section === "insect") key = `${e.group}|${englishJson(e.facts)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }

  /** Data entries a written page claims: their names lead to it. */
  for (const e of data.entries) {
    const page = claimed.get(e.id);
    if (!page) continue;
    if (spoilerIds.has(e.id) && !page.spoiler && !page.article.meta.mixed) throw new Error(`${page.article.file}: claims spoiler entry ${e.id} on an open page`);
    const single = csv(page.article.meta.claims).filter((id) => entryById.has(id)).length === 1;
    const anchor = single ? "" : slugify(e.name);
    byId.set(e.id, { page, anchor });
    addName(e.name, page, anchor, tx(e, "name"));
    if (tx(e, "name") !== page.name) page.aliases.push([tx(e, "name"), anchor]);
    (page.entries ??= []).push(e);
  }

  for (const members of groups.values()) {
    const first = members[0];
    const names = new Set(members.map((e) => e.name));
    let title = first.name;
    let shownTitle = tx(first, "name");
    if (names.size > 1) {
      title = json("content/wiki/wiki.json").groupTitles[first.group];
      shownTitle = cfg.groupTitles[first.group];
      if (!title) throw new Error(`wiki.json groupTitles: no title for ${first.group} (${[...names].slice(0, 5).join(", ")})`);
    }
    const spoiler = members.some((e) => spoilerIds.has(e.id));
    if (bookById.has(first.id)) {
      const page = addPage({ title, name: shownTitle, cats: ["Books"], spoiler, suffix: "book", kind: "book" });
      page.book = bookById.get(first.id);
      page.entries = members;
      byId.set(first.id, { page, anchor: "" });
      addName(first.name, page);
      continue;
    }
    const cat = category(first);
    const page = addPage({ title, name: shownTitle, cats: [cat], spoiler, suffix: cfg.suffixes[sectionKey(first)], kind: members.length > 1 ? "group" : "entry" });
    page.entries = members;
    if (members.length === 1) {
      byId.set(first.id, { page, anchor: "" });
      addName(first.name, page);
      continue;
    }
    // Members of one name (colours) are told apart by the rest of their id.
    const sameName = new Map();
    for (const e of members) {
      if (!sameName.has(e.name)) sameName.set(e.name, []);
      sameName.get(e.name).push(code(e).split("_"));
    }
    page.labels = new Map();
    for (const e of members) {
      const twins = sameName.get(e.name);
      let label = tx(e, "name");
      let anchor = slugify(e.name);
      if (twins.length > 1) {
        let n = 0;
        while (twins.every((w) => w.length > n && w[n] === twins[0][n])) n++;
        const rest = code(e).split("_").slice(n).join(" ");
        if (rest && !cfg.variantWords[rest]) throw new Error(`wiki.json variantWords: nothing for "${rest}"`);
        label = `${tx(e, "name")} (${rest ? cfg.variantWords[rest] : ui.plainVariant})`;
        anchor = slugify(code(e));
      }
      page.labels.set(e.id, { label, anchor });
      byId.set(e.id, { page, anchor });
      addName(e.name, page, anchor, tx(e, "name"));
      page.aliases.push([label, anchor]);
    }
  }

  // ---------- quests and jobs ----------

  const actOf = (n) => (n <= 8 ? 0 : n <= 13 ? 1 : n <= 21 ? 2 : 3);
  for (const q of data.quests) {
    const file = `content/wiki/quests/${q.id}.md`;
    let written;
    try {
      written = parseFrontMatter(read(file), file);
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`no summary for quest ${q.id}: ${file}`);
      throw error;
    }
    if (!written.meta.summary) throw new Error(`${file}: missing "summary"`);
    let shownFile = file;
    if (!english) {
      shownFile = `${i18n}/quests/${q.id}.md`;
      const loc = parseFrontMatter(read(shownFile), shownFile);
      written.ids = markdown(written.body, { link: () => "", file, spoilerLabel: "", directive: () => "" }).sections.map((s) => s.id);
      written.body = loc.body;
      written.meta = { ...written.meta, summary: loc.meta.summary };
    }
    const page = addPage({ title: q.title, name: tx(q, "title"), cats: [q.line === "main" ? "Main quests" : "Side quests"], spoiler: spoilerIds.has(q.id), suffix: "quest", kind: "quest" });
    page.quest = q;
    page.written = { ...written, file: shownFile };
    page.summary = written.meta.summary;
    byId.set(q.id, { page, anchor: "" });
  }

  const jobsPage = claimed.get("jobs");
  if (!jobsPage) throw new Error("no article claims jobs");

  // ---------- page bodies ----------

  const questsWith = (ids) =>
    data.quests.filter(
      (q) =>
        q.people.some((p) => ids.has(p.link)) ||
        q.rewards.some((r) => ids.has(r.item?.link)) ||
        q.steps.some((s) => s.goals.some((g) => ids.has(g.item?.link))) ||
        ids.has(q.startsWith?.link),
    );

  function addQuestSection(page) {
    const list = questsWith(new Set((page.entries ?? []).map((e) => e.id)));
    if (!list.length) return;
    section(page, "Quests", ui.quests, `<ul>${list.map((q) => `<li>${anchorTo(page, byId.get(q.id).page, "", tx(q, "title"))}</li>`).join("")}</ul>`);
  }

  const noun = (e) => {
    const n = cfg.nouns[sectionKey(e)];
    if (!n) throw new Error(`wiki.json nouns: nothing for ${sectionKey(e)}`);
    return n;
  };

  const factsOf = (e, caption) => e.facts.filter((f) => f.caption === caption);
  // Seeds and saplings by id: the plant each one grows into.
  const plantOfSeed = new Map(data.entries.flatMap((e) => (e.tab === "plants" ? factsOf(e, "Planted from").flatMap((f) => f.values.filter((v) => v.link).map((v) => [v.link, e])) : [])));

  /**
   * A value in a generated sentence, as page HTML or as plain text for the summary. An open
   * page's sentences leave out what only a spoiler page tells.
   */
  const targetOf = (v) => (v.link ? byId.get(v.link)?.page : (byName.get((cfg.valueLinks[v.text] ?? "").toLowerCase()) ?? byId.get(`place:${v.text}`))?.page);
  const hidden = (page, v) => !page.spoiler && targetOf(v)?.spoiler;
  const inHtml = (page) => (v) => (hidden(page, v) ? "" : value(page, v));
  const inText = (page) => (v) => (hidden(page, v) ? "" : tx(v));
  /** Cuts at a space where the language has them. */
  const cut = (text, n) => {
    const at = text.lastIndexOf(" ", n);
    return text.slice(0, at > n / 2 ? at : n);
  };
  const clipLead = (text) => (text.length <= 220 ? text : `${cut(text, 217)}...`);
  const leadOf = (e, name, shown) => (english ? entryLead(e, noun(e), name, shown, plantOfSeed) : plainLead(e, noun(e), name, shown, ui));
  const groupLeadOf = (members, name, shown) =>
    english ? groupLead(members, noun(members[0]), name, shown) : `${name}${ui.colon}${ui.groupLead.replace("{count}", members.length).replace("{noun}", noun(members[0])[1])}`;
  const bold = (name) => `<strong>${escapeHtml(name)}</strong>`;

  function buildEntry(page) {
    const [e] = page.entries;
    page.lead = `<p>${leadOf(e, bold(tx(e, "name")), inHtml(page))}</p>${journal(tx(e, "note"))}`;
    page.summary = clipLead(leadOf(e, tx(e, "name"), inText(page)));
    addFacts(page, e.facts);
    addQuestSection(page);
  }

  function buildGroup(page) {
    const members = page.entries;
    const [first] = members;
    page.lead = `<p>${groupLeadOf(members, bold(page.name), inHtml(page))}</p>${journal(members.every((e) => e.note === first.note) ? tx(first, "note") : "")}`;
    page.summary = clipLead(groupLeadOf(members, page.name, inText(page)));
    const captions = [...new Set(members.flatMap((e) => e.facts.map((f) => f.caption)))];
    const of = (e, c) => e.facts.filter((f) => f.caption === c);
    const shared = [];
    const columns = [];
    const long = [];
    for (const c of captions) {
      const rows = members.map((e) => englishJson(of(e, c)));
      if (rows.every((r) => r === rows[0])) shared.push(...of(first, c));
      else if (members.every((e) => valueCount(of(e, c)) <= LONG_LIST)) columns.push(c);
      else long.push(c);
    }
    addFacts(page, shared);
    const notes = new Set(members.map((e) => e.note)).size > 1;
    const captionOf = (c) => tx(members.flatMap((e) => of(e, c))[0], "caption");
    const head = [ui.name, ...columns.map(captionOf), ...(notes ? [ui.note] : [])];
    const body = members
      .map((e) => {
        const { label, anchor } = page.labels.get(e.id);
        const cells = [...columns.map((c) => (of(e, c).length ? factHtml(page, c, of(e, c)) : "—")), ...(notes ? [escapeHtml(tx(e, "note"))] : [])];
        return `<tr id="${anchor}"><th scope="row">${escapeHtml(label)}</th>${cells.map((h) => `<td>${h}</td>`).join("")}</tr>`;
      })
      .join("");
    section(page, "Kinds", ui.variants, `<div class="tablebox"><table class="wtable sortable"><thead><tr>${head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`);
    for (const c of long) {
      section(
        page,
        c,
        captionOf(c),
        members
          .filter((e) => of(e, c).length)
          .map((e) => `<details class="more"><summary>${escapeHtml(page.labels.get(e.id).label)}</summary>${factHtml(page, c, of(e, c))}</details>`)
          .join(""),
      );
    }
    addQuestSection(page);
  }

  function buildBook(page) {
    const { book } = page;
    const [e] = page.entries;
    page.lead = `<p><strong>${escapeHtml(tx(book, "title"))}</strong> ${escapeHtml(ui.bookLead)}${book.byline ? ` <em>${escapeHtml(tx(book, "byline"))}</em>` : ""}</p>${journal(tx(e, "note"))}`;
    page.summary = ui.bookSummary.replace("{title}", tx(book, "title"));
    addFacts(page, e.facts);
    const pageHtml = (list) => list.map((p) => `<div class="bookpage">${paragraphs(tx(p))}</div>`).join("");
    if (book.pages.some((p) => p.kind)) {
      for (const kind of ["plain", "night", "found"]) {
        const list = book.pages.filter((p) => p.kind === kind);
        const html = pageHtml(list);
        section(page, kind, ui.diary[kind], kind === "found" ? `<details class="spoiler" data-nosnippet><summary>${escapeHtml(ui.spoilerSection)}</summary><div class="spoiler__body">${html}</div></details>` : html);
      }
    } else section(page, "Text", ui.bookText, pageHtml(book.pages));
  }

  function questLinks(page, ids) {
    return ids.map((id) => anchorTo(page, byId.get(id).page, "", tx(questById.get(id), "title"))).join("<br>");
  }

  function buildQuest(page) {
    const q = page.quest;
    const link = linker(page, page.written.file);
    const main = q.line === "main";
    const md = markdown(page.written.body, { link, file: page.written.file, spoilerLabel: ui.spoilerSection, directive: (d) => directive(page, d) });
    keepAnchors(md, page.written);
    page.lead = `<p>${inline(page.written.meta.summary, link)}</p>${md.lead}`;
    page.summary = page.written.meta.summary.replace(/\[\[([^\]|]+\|)?|\]\]/g, "");
    const row = (label, html) => html && page.rows.push({ label, html });
    row(ui.questType, main ? ui.mainQuest : ui.sideQuest);
    if (main) {
      row(ui.chapter, String(q.chapter));
      row(ui.act, escapeHtml(cfg.acts[actOf(q.chapter)]));
    }
    const who = (p) => {
      let html = p.text ? value(page, p) : escapeHtml(p.child ? ui.aChild : ui.someone);
      if (p.town) html += ` (${escapeHtml(tx(p, "town"))})`;
      return html;
    };
    row(ui.givenBy, q.people.length ? who(q.people[0]) : "");
    row(ui.also, q.people.slice(1).map(who).join("<br>"));
    row(ui.startsWith, q.startsWith ? value(page, q.startsWith) : "");
    row(ui.requires, questLinks(page, q.requires));

    const goal = (g) => {
      const what = g.text ? escapeHtml(tx(g)) : g.item ? value(page, g.item) : "";
      return `${what}${g.count > 1 ? ` ×${g.count}` : ""}`;
    };
    let last = "";
    const steps = [];
    for (const s of q.steps) {
      const goals = s.goals.map(goal).filter(Boolean);
      const label = s.outcome ? outcome(q, s.outcome) : "";
      const html = `${label ? `<em>${escapeHtml(label)}:</em> ` : ""}${escapeHtml(tx(s))}${goals.length ? `<ul>${goals.map((g) => `<li>${g}</li>`).join("")}</ul>` : ""}`;
      if (html !== last) steps.push(`<li>${html}</li>`);
      last = html;
    }
    const tips = md.sections.filter((s) => s.id === "tips");
    page.sections.push(...md.sections.filter((s) => s.id !== "tips"));
    section(page, "Objectives", ui.objectives, `<ol>${steps.join("")}</ol>`);
    const endings = q.endings.filter((e) => e.text);
    if (endings.length) section(page, "Endings", ui.endings, `<ul>${endings.map((e) => `<li>${e.outcome ? `<strong>${escapeHtml(outcome(q, e.outcome))}.</strong> ` : ""}${escapeHtml(tx(e))}</li>`).join("")}</ul>`);
    const rewards = q.rewards.map((r) => {
      const parts = [];
      if (r.coins) parts.push(escapeHtml(ui.coins.replace("{count}", r.coins)));
      if (r.xp) parts.push(escapeHtml(ui.xp.replace("{count}", r.xp)));
      if (r.item) parts.push(`${value(page, r.item)}${r.count > 1 ? ` ×${r.count}` : ""}`);
      return `<li>${r.outcome ? `<em>${escapeHtml(outcome(q, r.outcome))}:</em> ` : ""}${parts.join(", ")}</li>`;
    });
    if (rewards.length) section(page, "Rewards", ui.rewards, `<ul>${rewards.join("")}</ul>`);
    page.sections.push(...tips);
    if (main) {
      const near = [-1, 1].map((d) => data.quests.find((x) => x.line === "main" && x.chapter === q.chapter + d));
      page.after = `<nav class="chapters" aria-label="${escapeHtml(ui.chapter)}">${near.map((x, i) => (x ? `<span class="chapters__${i ? "next" : "prev"}">${escapeHtml(i ? ui.next : ui.previous)}: ${anchorTo(page, byId.get(x.id).page, "", tx(x, "title"))}</span>` : "<span></span>")).join("")}</nav>`;
    }
  }

  function outcome(q, key) {
    const label = cfg.outcomes[q.id]?.[key];
    if (!label) throw new Error(`wiki.json outcomes: no label for ${q.id} "${key}"`);
    return label;
  }

  function tableOf(head, rows) {
    return `<div class="tablebox"><table class="wtable sortable"><thead><tr>${head.map((h) => `<th scope="col">${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  /** {{directive:argument}} lines in written pages. */
  function directive(page, text) {
    const [name, ...rest] = text.split(":");
    const arg = rest.join(":").trim();
    const link = (p) => anchorTo(page, p, "", p.name);
    if (name === "list") {
      const list = pages.filter((p) => p.cats.includes(arg) && p !== page).sort(byTitle);
      if (!list.length) throw new Error(`${page.title}: {{list:${arg}}} is empty`);
      return `<ul class="columns">${list.map((p) => `<li>${link(p)}</li>`).join("")}</ul>`;
    }
    if (name === "quests") {
      const main = arg === "main";
      const list = data.quests.filter((q) => q.line === arg);
      return tableOf(
        [main ? ui.chapter : ui.number, ui.quest, main ? ui.act : ui.givenBy],
        list.map((q) => [String(main ? q.chapter : q.number), link(byId.get(q.id).page), main ? escapeHtml(cfg.acts[actOf(q.chapter)]) : q.people[0]?.text ? value(page, q.people[0]) : escapeHtml(ui.someone)]),
      );
    }
    if (name === "spells") {
      const spells = data.entries.filter((e) => e.tab === "magic" && (!arg || e.section === arg));
      const cost = spells.flatMap((e) => e.facts).find((f) => f.caption === "Mana cost");
      const cell = (e, c) => (e.facts.some((f) => f.caption === c) ? factHtml(page, c, e.facts.filter((f) => f.caption === c)) : "—");
      return tableOf(
        [ui.spell, cost ? tx(cost, "caption") : "", ui.effect],
        spells.map((e) => [anchorTo(page, byId.get(e.id).page, "", tx(e, "name")), cell(e, "Mana cost"), escapeHtml(tx(e, "note"))]),
      );
    }
    if (name === "family-tree") {
      const branch = (node) => `<li><span class="tree__person">${inline(node.name, linker(page, "wiki.json familyTree"))}${node.note ? `<small>${escapeHtml(node.note)}</small>` : ""}</span>${node.children ? `<ul>${node.children.map(branch).join("")}</ul>` : ""}</li>`;
      return `<ul class="tree">${branch(cfg.familyTree)}</ul>`;
    }
    throw new Error(`${page.title}: unknown directive {{${text}}}`);
  }

  /** A journal note that gives the story away is folded even on an open page. */
  const entryJournal = (page, e) =>
    spoilerIds.has(e.id) && !page.spoiler
      ? `<details class="spoiler" data-nosnippet><summary>${escapeHtml(ui.spoilerSection)}</summary><div class="spoiler__body">${journal(tx(e, "note"))}</div></details>`
      : journal(tx(e, "note"));

  function buildArticle(page) {
    const { meta, body, file } = page.article;
    const link = linker(page, file);
    const md = markdown(body, { link, file, spoilerLabel: ui.spoilerSection, directive: (d) => directive(page, d) });
    keepAnchors(md, page.article);
    if (!md.lead) throw new Error(`${file}: no lead paragraph before the first heading`);
    page.lead = md.lead;
    for (const line of page.article.loc?.infobox ?? meta.infobox ?? []) {
      const m = /^([^:]+):\s*(.+)$/.exec(line);
      if (!m) throw new Error(`${file}: infobox line "${line}"`);
      page.rows.push({ label: m[1], html: inline(m[2], link) });
    }
    page.sections = md.sections;
    const entries = page.entries ?? [];
    if (entries.length === 1) {
      const [e] = entries;
      if (e.note) page.lead += entryJournal(page, e);
      addFacts(page, e.facts);
    } else {
      for (const e of entries) {
        const rows = [...byCaption(e.facts)].map(([c, list]) => `<tr><th scope="row">${escapeHtml(c === "See also" ? ui.related : tx(list[0], "caption"))}</th><td>${longList(factHtml(page, c, list), valueCount(list))}</td></tr>`).join("");
        // The entry's name is the anchor that links and the search use.
        for (const s of page.sections) if (s.id === slugify(e.name)) s.id = `${s.id}-guide`;
        section(page, e.name, tx(e, "name"), `${entryJournal(page, e)}${rows ? `<div class="tablebox"><table class="wtable facts"><tbody>${rows}</tbody></table></div>` : ""}`);
        page.sections.at(-1).id = slugify(e.name);
      }
    }
    for (const b of data.biomes) {
      if (claimed.get(`biome:${b.id}`) !== page) continue;
      for (const [key, title] of [["creatures", ui.creaturesHere], ["plants", ui.plantsHere], ["items", ui.itemsHere]]) {
        if (!b[key].length) continue;
        const names = b[key].map((id) => anchorTo(page, byId.get(id).page, byId.get(id).anchor, tx(entryById.get(id), "name")));
        section(page, key, title, `<ul class="columns">${mergeSame(names).map((n) => `<li>${n}</li>`).join("")}</ul>`);
      }
    }
    if (page === jobsPage) {
      for (const job of data.jobs) {
        const title = cfg.jobKinds[job.id];
        if (!title) throw new Error(`wiki.json jobKinds: nothing for ${job.id}`);
        const has = (key) => job.entries.some((x) => x[key] !== undefined);
        const head = [ui.wanted, ui.amount, ui.level, ...(has("pay") || has("perOne") ? [ui.pay] : []), ...(has("seasons") ? [ui.seasons] : [])];
        const rows = job.entries.map((x) => [
          x.thing.text ? value(page, x.thing) : "—",
          x.min === x.max ? String(x.min) : ui.range.replace("{min}", x.min).replace("{max}", x.max),
          String(x.level),
          ...(has("pay") || has("perOne") ? [String(x.pay ?? x.perOne ?? "—")] : []),
          ...(has("seasons") ? [escapeHtml((tx(x, "seasons") ?? []).join(ui.listSep) || ui.allYear)] : []),
        ]);
        section(page, job.id, title, `<p>${escapeHtml(ui.jobTitles)} ${tx(job, "titles").map((x) => `<em>${escapeHtml(x)}</em>`).join(ui.listSep)}${ui.stop.trim()}</p>${tableOf(head, rows)}`);
      }
    }
    addQuestSection(page);
  }

  /** A translated page keeps the English anchors, heading by heading. */
  function keepAnchors(md, written) {
    if (!written.ids) return;
    if (md.sections.length !== written.ids.length) throw new Error(`${written.file}: ${md.sections.length} headings, the English page has ${written.ids.length}`);
    md.sections.forEach((s, i) => (s.id = written.ids[i]));
  }

  const byTitle = (a, b) => a.name.localeCompare(b.name, lang);
  const build = { article: buildArticle, entry: buildEntry, group: buildGroup, book: buildBook, quest: buildQuest };
  for (const page of pages) {
    page.anchorsWanted = [];
    build[page.kind](page);
  }

  // ---------- assembly ----------

  const inCategory = new Map(Object.keys(cfg.categories).map((c) => [c, []]));
  for (const page of pages) for (const c of page.cats) inCategory.get(c).push(page);
  for (const list of inCategory.values()) list.sort(byTitle);
  const childCategories = (c) => Object.keys(cfg.categories).filter((k) => cfg.categories[k].parent === c);
  const everyIn = (c) => [...new Set([...inCategory.get(c), ...childCategories(c).flatMap(everyIn)])].sort(byTitle);
  for (const c of Object.keys(cfg.categories)) if (!everyIn(c).length) throw new Error(`category "${c}" is empty`);
  const catSlug = (c) => `category-${slugify(c)}`;
  const catLink = (c) => `<a href="${catSlug(c)}.html">${escapeHtml(catName(c))}</a>`;

  const backlinks = new Map(pages.map((p) => [p, []]));
  for (const from of pages) for (const to of from.links) backlinks.get(to).push(from);

  const emblem = (name) => `<svg class="emblem" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${EMBLEMS[name]}"/></svg>`;
  const emblemFor = (page) => CATEGORY_EMBLEM[page.cats[0]] ?? CATEGORY_EMBLEM[cfg.categories[page.cats[0]].parent] ?? "house";
  const screenshot = (id, alt, cls = "") => {
    if (!site.gallery.some((g) => g.id === id)) throw new Error(`unknown screenshot "${id}"`);
    return `<img${cls ? ` class="${cls}"` : ""} src="${up}static/img/${id}-thumb.webp" alt="${escapeHtml(alt)}" width="735" height="462" loading="lazy" decoding="async">`;
  };

  function hash(s) {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  }

  const items = (from, list) => list.map((p) => `<li>${anchorTo(null, p, "", p.name)}</li>`).join("");

  function rail(page) {
    const fact = cfg.didYouKnow[hash(page?.slug ?? "index") % cfg.didYouKnow.length];
    const main = page?.cats[0];
    const around = main ? inCategory.get(main).filter((p) => p !== page && !p.spoiler) : [];
    const start = around.length ? hash(page.slug) % around.length : 0;
    const related = [...around.slice(start), ...around.slice(0, start)].slice(0, 6).sort(byTitle);
    return `<section class="railbox"><h2>${escapeHtml(ui.didYouKnow)}</h2><p>${inline(fact, linker({ links: new Set() }, "wiki.json didYouKnow"))}</p></section>${related.length ? `<section class="railbox"><h2>${escapeHtml(ui.relatedPages)}</h2><ul>${items(page, related)}</ul></section>` : ""}<section class="railbox"><h2>${escapeHtml(ui.explore)}</h2><p><a href="all-pages.html" data-random>${escapeHtml(ui.randomPage)}</a></p></section>`;
  }

  function infobox(page) {
    if (!page.rows.length && !page.image) return "";
    const picture = page.image ? screenshot(page.image, page.name, "infobox__shot") : `<div class="infobox__emblem">${emblem(emblemFor(page))}</div>`;
    return `<aside class="infobox" aria-label="${escapeHtml(ui.infobox)}"><p class="infobox__title">${escapeHtml(page.name)}</p>${picture}${page.rows.length ? `<dl>${page.rows.map((r) => `<div><dt>${escapeHtml(r.label)}</dt><dd>${r.html}</dd></div>`).join("")}</dl>` : ""}</aside>`;
  }

  function navbox(page) {
    const c = page.cats[0];
    const list = inCategory.get(c);
    if (list.length < 3 || list.length > NAVBOX_MAX) return "";
    const ordered = page.kind === "quest" ? [...list].sort((a, b) => (a.quest.chapter || a.quest.number) - (b.quest.chapter || b.quest.number)) : list;
    return `<details class="navbox" open><summary>${escapeHtml(catName(c))}</summary><ul>${ordered.map((p) => {
      const inner = p !== page ? anchorTo(null, p, "", p.name) : `<strong>${p.spoiler ? `<span class="sp-name">${escapeHtml(p.name)}</span>` : escapeHtml(p.name)}</strong>`;
      // Hidden pages are left out of the box altogether until the switch is on.
      return `<li${p.spoiler ? ' class="sp-only"' : ""}>${inner}</li>`;
    }).join("")}</ul></details>`;
  }

  function article(page) {
    const headings = page.sections;
    const toc = headings.length >= 3 ? `<details class="toc" open><summary>${escapeHtml(ui.contents)}</summary><ol>${headings.map((s) => `<li class="toc__l${s.level}"><a href="#${s.id}">${s.title}</a></li>`).join("")}</ol></details>` : "";
    // A written page may name its own related pages (or categories); others show what links here.
    const related = linker({ links: new Set() }, `${page.article?.file}: related`);
    const see = page.article?.meta.related
      ? csv(page.article.meta.related).map((name) => `<li>${related(name)}</li>`).join("")
      : items(page, backlinks.get(page).sort(byTitle).slice(0, 12));
    const seeAlso = see ? `<section><h2 id="see-also">${escapeHtml(ui.seeAlso)}</h2><ul class="columns">${see}</ul></section>` : "";
    const body = `${infobox(page)}<div class="lead">${page.lead}</div>${toc}${headings.map((s) => `<section><h${s.level} id="${s.id}">${s.title}</h${s.level}>${s.html}</section>`).join("")}${page.after ?? ""}${seeAlso}`;
    const h1 = page.spoiler
      ? `<h1><span class="sp-hidden">${escapeHtml(ui.spoilerPage)}</span><span class="sp-name" data-nosnippet>${escapeHtml(page.name)}</span></h1>`
      : `<h1>${escapeHtml(page.name)}</h1>`;
    const folded = page.spoiler
      ? `<div class="spoilerbanner" role="note">${escapeHtml(ui.spoilerBanner)}</div><details class="spoiler-body" data-nosnippet><summary>${escapeHtml(ui.showPage)}</summary><div class="spoiler__body">${body}</div></details>`
      : body;
    const nav = page.spoiler ? `<div data-nosnippet>${navbox(page)}</div>` : navbox(page);
    return `<article class="page${page.spoiler ? " page--spoiler" : ""}"><p class="cats">${page.cats.map(catLink).join(" · ")}</p>${h1}${folded}${nav}<footer class="catbar">${escapeHtml(ui.categories)}: ${page.cats.map(catLink).join(" · ")}</footer></article>`;
  }

  function fail(message) {
    throw new Error(message);
  }

  /** Alphabetical with letter headings; spoiler pages apart, so their place gives nothing away. */
  function listing(list) {
    const open = list.filter((p) => !p.spoiler);
    const hidden = list.filter((p) => p.spoiler);
    const letters = new Map();
    for (const p of open) {
      // "É" files under "E"; Cyrillic letters such as "Й" stay themselves.
      const initial = p.name[0].toLocaleUpperCase(lang);
      const base = initial.normalize("NFKD")[0];
      const first = /[A-Z]/.test(base) ? base : initial;
      const letter = /\p{L}/u.test(first) ? first : "#";
      if (!letters.has(letter)) letters.set(letter, []);
      letters.get(letter).push(p);
    }
    // Japanese has too many first characters for headings to help.
    let html = lang === "ja" ? `<ul class="columns">${items(null, open)}</ul>` : `<div class="letters">${[...letters].sort(([a], [b]) => a.localeCompare(b, lang)).map(([letter, ps]) => `<section><h2>${letter}</h2><ul>${items(null, ps)}</ul></section>`).join("")}</div>`;
    if (hidden.length) html += `<section class="hiddenpages"><h2>${escapeHtml(ui.spoilerPages)} (${hidden.length})</h2><p>${escapeHtml(ui.spoilerListNote)}</p><ul class="columns" data-nosnippet>${items(null, hidden)}</ul></section>`;
    return html;
  }

  const countText = (n) => escapeHtml(ui.pageCount.replace("{count}", n));

  // ---------- output ----------

  const menu = cfg.menu
    .map((m) => `<li><details class="menu__drop" data-menu><summary>${escapeHtml(m.label)}</summary><ul>${m.items.map((name) => {
      const hit = byName.get(name.toLowerCase());
      if (hit) return `<li>${anchorTo(null, hit.page, "", english ? name : hit.page.name)}</li>`;
      if (!cfg.categories[name]) throw new Error(`wiki.json menu: unknown "${name}"`);
      return `<li>${catLink(name)}</li>`;
    }).join("")}</ul></details></li>`)
    .join("");

  const year = new Date().getFullYear();
  const violations = [];
  const outputs = [];
  const urlOf = (code, slug) => `${site.origin}/${code === site.defaultLang ? "" : `${code}/`}wiki/${slug === "index" ? "" : `${slug}.html`}`;
  function output(slug, { title, description, content, side, spoiler = false }) {
    const file = `${dir}/${slug}.html`;
    const url = urlOf(lang, slug);
    const html = render(template, {
      t,
      ui,
      lang,
      up,
      langName: site.languages.find((l) => l.code === lang).name,
      languages: site.languages.map((l) => ({
        code: l.code,
        name: l.name,
        url: urlOf(l.code, slug),
        href: `${up}${l.code === site.defaultLang ? "" : `${l.code}/`}wiki/${slug}.html`,
        current: l.code === lang,
      })),
      site,
      headTitle: spoiler ? `${ui.spoilerPage} · ${cfg.name}` : slug === "index" ? cfg.name : `${title} · ${cfg.name}`,
      description: spoiler ? ui.spoilerDescription : description,
      canonical: url,
      spoiler,
      front: slug === "index",
      wikiName: cfg.name,
      pageCount: ui.pageCount.replace("{count}", pages.length),
      menu,
      content,
      rail: spoiler ? "" : side,
      rights: t.footer.rights.replace("{year}", year),
    });
    const shown = visibleText(html);
    const hit = guard.exec(shown);
    if (hit) violations.push(`${file}: "${hit[1]}" in "…${shown.slice(Math.max(0, hit.index - 60), hit.index + 40)}…"`);
    outputs.push([file, html]);
    return url;
  }

  const clip = (s, n = 155) => (s.length <= n ? s : `${cut(s, n)}…`);
  const urls = [];
  for (const page of pages) {
    const url = output(page.slug, { title: page.name, description: clip(page.summary), content: article(page), side: rail(page), spoiler: page.spoiler });
    if (!page.spoiler) urls.push(url);
  }

  for (const [name, info] of Object.entries(cfg.categories)) {
    const all = inCategory.get(name);
    const subs = childCategories(name);
    const content = `<article class="page"><p class="cats">${info.parent ? catLink(info.parent) : escapeHtml(ui.categoryKind)}</p><h1>${escapeHtml(catName(name))}</h1><p>${inline(catText(name), linker({ links: new Set() }, `wiki.json category ${name}`))}</p>${
      subs.length ? `<h2>${escapeHtml(ui.subcategories)}</h2><ul class="columns">${subs.map((c) => `<li>${catLink(c)} <small>(${everyIn(c).length})</small></li>`).join("")}</ul>` : ""
    }${all.length ? `<p class="count">${countText(all.length)}</p>${listing(all)}` : ""}</article>`;
    urls.push(output(catSlug(name), { title: catName(name), description: clip(`${catName(name)}${ui.colon}${catText(name).replace(/\[\[([^\]|]+\|)?|\]\]/g, "")}`), content, side: rail() }));
  }

  urls.push(output("all-pages", { title: ui.allPages, description: ui.allPagesDescription, side: rail(), content: `<article class="page"><h1>${escapeHtml(ui.allPages)}</h1><p class="count">${countText(pages.length)}</p>${listing([...pages].sort(byTitle))}</article>` }));

  // Front page
  const front = cfg.front;
  const named = (name) => byName.get(name.toLowerCase())?.page ?? fail(`wiki.json front: unknown page "${name}"`);
  const frontLink = linker({ links: new Set() }, "wiki.json front");
  const box = (title, html, cls = "") => `<section class="box ${cls}"><h2>${escapeHtml(title)}</h2>${html}</section>`;
  const featured = named(front.featured);
  const tiles = front.tiles
    .map((tile) => `<li><a class="tile" href="${catSlug(tile.category)}.html">${emblem(CATEGORY_EMBLEM[tile.category])}<span class="tile__name">${escapeHtml(catName(tile.category))}</span><span class="tile__count">${countText(everyIn(tile.category).length)}</span></a></li>`)
    .join("");
  const links = (names) => `<ul class="columns">${names.map((n) => `<li>${frontLink(n)}</li>`).join("")}</ul>`;
  const frontContent = `<article class="page page--front"><h1>${escapeHtml(front.title)}</h1><div class="welcome">${front.welcome.map((p) => `<p>${inline(p, frontLink)}</p>`).join("")}</div>
<ul class="tiles">${tiles}</ul>
<div class="boxes">${box(ui.startHere, links(front.startHere))}${box(ui.featured, `${featured.image ? screenshot(featured.image, featured.name) : ""}<h3>${anchorTo(null, featured, "", featured.name)}</h3>${featured.lead.split("</p>")[0]}</p>`)}${box(ui.creatures, links(front.creatures))}${box(ui.spellsBox, `<ul class="columns">${items(null, inCategory.get("Spells"))}</ul>`)}${box(ui.storyWarning, `<p>${inline(front.storyWarning, frontLink)}</p><ul class="columns" data-nosnippet>${front.spoilerStory.map((n) => `<li>${frontLink(n)}</li>`).join("")}</ul>`, "box--warning")}</div></article>`;
  urls.unshift(output("index", { title: cfg.name, description: front.description, content: frontContent, side: rail() }));

  if (violations.length) throw new Error(`spoiler words in the visible text of open pages:\n${violations.slice(0, 40).join("\n")}\n(${violations.length} pages)`);
  for (const p of pages) for (const [to, anchor] of p.anchorsWanted) if (!to.sections.some((s) => s.id === anchor) && !to.aliases.some((a) => a[1] === anchor)) throw new Error(`${p.title}: no anchor #${anchor} on ${to.title}`);

  rmSync(join(root, dir), { recursive: true, force: true });
  for (const [file, html] of outputs) write(file, html);
  // A translated wiki is searched by the English name too.
  const aliasesOf = (p) => (p.name === p.title ? p.aliases : [...p.aliases, [p.title, ""]]);
  const index = (list) => `${JSON.stringify(list.sort(byTitle).map((p) => [p.name, p.slug, catName(p.cats[0]), aliasesOf(p)]))}\n`;
  write(`${dir}/search.json`, index(pages.filter((p) => !p.spoiler)));
  write(`${dir}/search-spoilers.json`, index(pages.filter((p) => p.spoiler)));

  const kinds = {};
  for (const p of pages) kinds[p.kind] = (kinds[p.kind] ?? 0) + 1;
  console.log(`wiki ${lang}: ${pages.length} pages`, JSON.stringify(kinds), `+ ${Object.keys(cfg.categories).length} categories, front, all pages; ${pages.filter((p) => p.spoiler).length} spoiler pages`);
  return urls;
}
