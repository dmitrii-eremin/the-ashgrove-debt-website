/**
 * What a translation of the wiki consists of, shared by gen-wiki.mjs, check-wiki.mjs and
 * check-translations.mjs.
 *
 * content/wiki/i18n/<lang>/wiki.json      the interface text, the same shape as sourceStrings()
 * content/wiki/i18n/<lang>/articles/*.md  one per English article; "source" is the English hash
 * content/wiki/i18n/<lang>/quests/*.md    one per English quest summary
 */

import { createHash } from "node:crypto";

export const DATA_FILES = ["entries", "quests", "jobs", "books", "biomes"];

export const hashOf = (text) => createHash("sha1").update(text.replace(/\r/g, "")).digest("hex").slice(0, 10);

/** The parts of wiki.json that a translation replaces. */
export function sourceStrings(cfg) {
  return {
    name: cfg.name,
    ui: cfg.ui,
    categories: Object.fromEntries(Object.entries(cfg.categories).map(([k, v]) => [k, { name: k, text: v.text }])),
    nouns: cfg.nouns,
    groupTitles: cfg.groupTitles,
    jobKinds: cfg.jobKinds,
    acts: cfg.acts,
    outcomes: cfg.outcomes,
    familyTree: cfg.familyTree,
    menu: Object.fromEntries(cfg.menu.map((m) => [m.label, m.label])),
    front: { title: cfg.front.title, description: cfg.front.description, welcome: cfg.front.welcome, storyWarning: cfg.front.storyWarning },
    didYouKnow: cfg.didYouKnow,
    variantWords: cfg.variantWords,
    guardWords: cfg.guardWords,
  };
}

/** wiki.json with a language's strings laid over it. */
export function localizedConfig(cfg, strings) {
  if (!strings) return cfg;
  return {
    ...cfg,
    ...strings,
    guardWords: cfg.guardWords,
    guardStems: strings.guardWords,
    ui: { ...cfg.ui, ...strings.ui, diary: { ...cfg.ui.diary, ...strings.ui.diary } },
    categories: cfg.categories,
    categoryStrings: strings.categories,
    menu: cfg.menu.map((m) => ({ ...m, label: strings.menu[m.label] ?? m.label })),
    front: { ...cfg.front, ...strings.front },
    suffixes: cfg.suffixes,
  };
}

/** Puts each translated string of `loc` beside its English one in `en`, as "<key>_l". */
export function overlay(en, loc, path) {
  if (Array.isArray(en)) {
    if (!Array.isArray(loc) || loc.length !== en.length) throw new Error(`${path}: the translated data does not match; export again`);
    en.forEach((item, i) => typeof item === "object" && overlay(item, loc[i], `${path}[${i}]`));
    return;
  }
  for (const key of Object.keys(en)) {
    const value = en[key];
    if (typeof value === "string" || (Array.isArray(value) && value.every((v) => typeof v === "string"))) en[`${key}_l`] = loc?.[key];
    else if (value && typeof value === "object") overlay(value, loc?.[key], `${path}.${key}`);
  }
}

/** A string (or list of strings) of the data in the page's language. */
export const tx = (o, key = "text") => o[`${key}_l`] ?? o[key];

/** JSON of the English data alone, so that grouping is the same in every language. */
export const englishJson = (o) => JSON.stringify(o, (key, value) => (key.endsWith("_l") ? undefined : value));
