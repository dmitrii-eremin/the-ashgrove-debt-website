/**
 * The first sentences of the generated pages, built from the exported facts.
 *
 * `show(value)` renders one value (a linked name, a plain text) and returns "" for a name
 * that must not be shown, so the same code makes the page's HTML and its plain summary.
 * Every sentence starts with the page's name followed by a colon, or with "This <kind>",
 * so that no verb has to agree with a name that may be singular or plural.
 */

const list = (items, word = "and") => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`);
const short = (items, rest, word = "and") => (items.length > 3 ? `${items.slice(0, 3).join(", ")} ${word} ${rest}` : list(items, word));
/** Once each by what a reader sees: two links to parts of one page may read the same. */
const unique = (items) => [...new Map(items.filter(Boolean).map((i) => [i.replace(/<[^>]*>/g, ""), i])).values()];
const lower = (s) => s.toLowerCase();
const factsOf = (e, caption) => e.facts.filter((f) => f.caption === caption);
const texts = (e, caption) => unique(factsOf(e, caption).flatMap((f) => f.values.map((v) => v.text)));
const first = (e, caption) => factsOf(e, caption)[0]?.values[0]?.text;
const number = (s) => /-?\d+/.exec(s ?? "")?.[0];

const FOUND = { Bookshelves: "found on bookshelves", "Somebody's trouble": "given as a quest reward", Ruins: "found in ruins", "Your first belongings": "had among your first belongings" };
const ACTIVE = { "By day": "by day", "At night": "at night", Dusk: "at dusk", "Not in winter": "", "Only on a Highshine": "" };

/** Ways to come by an item, the most telling first. */
function sources(e, show) {
  const out = [];
  const names = (caption, rest = "others") => short(unique(factsOf(e, caption).flatMap((f) => f.values).filter((v) => v.link).map(show)), rest, "or");
  const add = (text) => text && out.push(text);
  if (first(e, "Gathered from")) add(`gathered (${list(texts(e, "Gathered from").map(lower), "or")})`);
  if (names("Grown from")) add(`grown from the ${names("Grown from")}`);
  if (names("Laid by")) add(`collected from the ${names("Laid by")}`);
  if (names("Milk from")) add(`milked from the ${names("Milk from")}`);
  if (first(e, "Fished in")) add(`fished from ${first(e, "Fished in") === "The sea" ? "the sea" : "rivers and ponds"}`);
  const made = factsOf(e, "Made at a workbench")[0];
  if (made) {
    const parts = unique(made.values.filter((v) => !v.text.startsWith("makes ")).map(show));
    add(`made at a workbench${parts.length ? ` from ${short(parts, "more")}` : ""}`);
  }
  const shop = factsOf(e, "Sold by")[0];
  if (shop) {
    const who = show(shop.values[0]);
    const price = shop.values.find((v) => v.text.startsWith("about "));
    if (who) add(`bought from the ${who}${price ? ` for ${price.text}` : ""}`);
  }
  if (names("Dropped by")) add(`taken from a beaten ${names("Dropped by", "another creature")}`);
  for (const t of texts(e, "Found in")) add(FOUND[t] ?? `found in ${t}`);
  if (first(e, "Mines")) add(`dug out of the mines ${lower(first(e, "Mines"))} down`);
  if (first(e, "Towers")) add("found in towers");
  return out;
}

/** What an item is good for, as sentences beginning "This <kind>". */
function uses(e, kind, show, plants) {
  const out = [];
  const level = number(first(e, "To use it"));
  const needs = level ? ` and needs level ${level}` : "";
  const made = () => short(unique(factsOf(e, "Used in").flatMap((f) => f.values).map(show)), "other things");
  if (first(e, "Damage")) out.push(`This ${kind} does ${first(e, "Damage")} damage${needs}.`);
  else if (first(e, "Damage blocked")) out.push(`This ${kind} blocks ${first(e, "Damage blocked")} of damage${needs}.`);
  else if (first(e, "Power")) out.push(`This ${kind} has a power of ${first(e, "Power")}${needs}.`);
  else if (level) out.push(`This ${kind} needs level ${level}.`);
  const gains = [];
  const costs = [];
  for (const [caption, word] of [["Health", "health"], ["Stamina", "stamina"], ["Mana", "mana"]]) {
    const n = number(first(e, caption));
    if (n) (n < 0 ? costs : gains).push(`${Math.abs(n)} ${word}`);
  }
  if (gains.length) out.push(`This ${kind} restores ${list(gains)}.`);
  if (costs.length) out.push(`This ${kind} costs ${list(costs)} when eaten.`);
  if (first(e, "Coats a weapon")) out.push(`This ${kind} can coat a weapon for ${first(e, "Coats a weapon")}.`);
  const crop = plants.get(e.id);
  if (crop) out.push(`This ${kind} grows into ${show({ text: crop.name, link: crop.id })}.`.replace(" grows into .", " can be planted."));
  if (first(e, "Teaches")) out.push(`This ${kind} teaches ${show(factsOf(e, "Teaches")[0].values[0])}.`);
  if (e.section !== "animal" && first(e, "Used in") && made()) out.push(`This ${kind} goes into ${made()}.`);
  if (out.length < 1 && first(e, "At your stall")) out.push(`This ${kind} fetches ${first(e, "At your stall")} at a stall of your own.`);
  return out.slice(0, 2);
}

function creature(e, noun, show) {
  const temper = first(e, "Temper");
  const kind = noun.replace(/^an? /, "");
  const what = temper === "Peaceful" ? `a peaceful ${kind}` : temper === "Attacks on sight" ? `a ${kind} that attacks on sight` : temper === "Fights back" ? `a ${kind} that fights back` : noun;
  const when = list((texts(e, "Active").length ? texts(e, "Active") : texts(e, "Time of day").map((t) => ({ Day: "By day", Night: "At night" })[t] ?? t)).map((t) => ACTIVE[t] ?? `at ${lower(t)}`).filter(Boolean));
  const places = factsOf(e, "Found in").flatMap((f) => f.values);
  const seasons = texts(e, "Seasons").map(lower);
  const out = [`${what}${when ? `, about ${when}` : ""}${seasons.length ? ` in ${list(seasons)}` : ""}.`];
  if (texts(e, "Active").includes("Only on a Highshine")) out.push(`This ${kind} comes out only on a Highshine.`);
  if (places.length) out.push(places[0].text === "Every land" ? "Found in every land." : `Where to look: ${list(unique(places.map(show)))}.`);
  const drops = unique(factsOf(e, "Drops").map((f) => show(f.values[0])));
  if (drops.length) out.push(`Drops ${short(drops, "more")}.`);
  const yields = unique([...factsOf(e, "Lays"), ...factsOf(e, "Gives")].flatMap((f) => f.values).filter((v) => v.link).map(show));
  if (yields.length) out.push(`Kept on a farm, this animal provides ${short(yields, "more")}.`);
  const eats = unique(factsOf(e, "Eats").flatMap((f) => f.values).map(show));
  if (eats.length) out.push(`Likes ${short(eats, "other food", "or")}.`);
  if (first(e, "Caught with a net")) out.push("Catch one with a bug net.");
  return out;
}

function plant(e, noun, show) {
  const seasons = texts(e, "Seasons").map(lower);
  if (e.section === "crop") {
    const sold = texts(e, "Seeds sold in").map(lower);
    return [`${noun}${first(e, "Ripens (kept wet)") ? ` that ripens in ${first(e, "Ripens (kept wet)")} if kept wet` : ""}.`, sold.length ? `Seeds are on sale in ${list(sold)}.` : "", first(e, "Grows back in") ? `After a harvest this ${noun.replace(/^an? /, "")} grows back in ${first(e, "Grows back in")}.` : ""];
  }
  if (e.section === "fruit_tree") {
    const grown = first(e, "Full grown in");
    const again = first(e, "New fruit every");
    return [`${noun}${grown ? ` that is full grown in ${grown}` : ""}${again ? ` and then bears fruit every ${again}` : ""}.`];
  }
  const places = unique(factsOf(e, "Found in").flatMap((f) => f.values).map(show));
  const when = seasons.length === 0 ? "" : seasons[0] === "all year" ? " all year" : ` in ${list(seasons)}`;
  return [`${noun} that grows${when}.`, places.length ? `Where to look: ${list(places)}.` : "", first(e, "Habitat") ? `Habitat: ${lower(first(e, "Habitat"))}.` : ""];
}

function person(e, noun, show) {
  const goods = (caption) => unique(factsOf(e, caption).flatMap((f) => f.values).map(show));
  const out = [`${noun}.`];
  const sells = goods("Sells");
  const buys = goods("Buys");
  const where = first(e, "Where");
  if (sells.length) out.push(`Sells ${short(sells, "more")}.`);
  if (buys.length) out.push(`Buys ${short(buys, "more")}.`);
  const teaches = factsOf(e, "Teaches").map((f) => show(f.values[0])).filter(Boolean);
  if (teaches.length) out.push(`Teaches ${list(teaches)}.`);
  if (where) out.push(`Found at ${lower(where)}.`);
  return out;
}

function spell(e, show) {
  const from = factsOf(e, "Learned from")[0]?.values[0];
  const fee = first(e, "Lesson fee");
  const level = number(first(e, "To use it"));
  const cost = first(e, "Mana cost");
  const what = from?.link ? `a spell learned from the ${show(from)}${fee ? ` for ${fee}` : ""}${level ? ` at level ${level}` : ""}` : `a spell found on ${lower(from?.text ?? "a torn diary page")}`;
  return [`${what}.`, cost ? `Casting costs ${cost} mana.` : ""];
}

/** `plants` maps a seed's id to the plant grown from it. */
export function entryLead(e, [noun, plural], name, show, plants) {
  let parts;
  if (e.tab === "creatures") parts = creature(e, noun, show);
  else if (e.tab === "plants") parts = plant(e, noun, show);
  else if (e.tab === "people") parts = person(e, noun, show);
  else if (e.tab === "magic") parts = spell(e, show);
  else if (e.tab === "topics") parts = [`${noun}.`];
  else {
    const kind = noun.replace(/^an? /, "").replace("kind of seed or sapling", "seed or sapling").replace("animal item", "item");
    const from = sources(e, show);
    const what = /Bottle|Mortar/.test(e.name) && e.section === "potion" && e.name.includes("Empty") ? "something for making potions" : noun.replace("a kind of seed or sapling", "a seed or sapling").replace("an animal item", "an animal or egg");
    parts = [from.length ? `${what} that can be ${list(from.slice(0, 3), "or")}.` : `${what}, listed among the ${plural}.`, ...uses(e, e.section === "potion" && e.name.includes("Empty") ? "vessel" : kind, show, plants)];
  }
  const [head, ...tail] = parts.filter(Boolean);
  return `${name}: ${[head, ...tail].join(" ")}`;
}

/** One sentence for a page of several entries: the count, then what all of them share. */
export function groupLead(members, [, plural], name, show) {
  const common = members.map((e) => sources(e, show).map((s) => s.replace(/^(made at a workbench|collected where|milked from|taken from a beaten|grown from|collected from|fished from|bought from the [^ ].*?(?= for |$)).*$/, "$1")));
  const shared = common[0].filter((s) => common.every((c) => c.includes(s)) && !/^(collected|milked|taken|grown)/.test(s));
  return `${name}: ${members.length} ${plural} that share this page.${shared.length ? ` Each of them can be ${list(shared.slice(0, 3), "or")}.` : ""}`;
}

/**
 * The first sentences in the other languages: what the page is, then up to three facts as
 * "Caption: values", which needs no grammar of its own.
 */
export function plainLead(e, [noun], name, show, ui) {
  const captions = [...new Set(e.facts.filter((f) => f.caption !== "See also").map((f) => f.caption))];
  const out = [`${noun}${ui.stop}`];
  for (const caption of captions) {
    if (out.length > 3) break;
    const facts = factsOf(e, caption);
    const values = unique(facts.flatMap((f) => f.values.map(show))).slice(0, 3);
    if (values.length) out.push(`${facts[0].caption_l ?? caption}${ui.colon}${values.join(ui.listSep)}${ui.stop}`);
  }
  return `${name}${ui.colon}${out.join("")}`.trim();
}
