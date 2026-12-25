/**
 * The small Markdown dialect of the wiki's written pages (content/wiki/articles and quests):
 * front matter, "##"/"###" headings, paragraphs, "-" and "1." lists, pipe tables, "> " quotes,
 * **bold**, *italic*, [[Page]] / [[Page|text]] / [[Page#anchor|text]] links, {{directive:arg}}
 * on a line of its own and ":::spoiler" ... ":::" folded blocks.
 * Also holds the helpers that gen-wiki.mjs and check-wiki.mjs share.
 */

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const slugify = (s) =>
  String(s)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** "key: value" lines between "---" fences; a key with no value takes the "- ..." lines below it. */
export function parseFrontMatter(source, file) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r/g, ""));
  if (!m) throw new Error(`${file}: no front matter`);
  const meta = {};
  let list = null;
  for (const line of m[1].split("\n")) {
    if (!line.trim()) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && list) {
      meta[list].push(item[1].trim());
      continue;
    }
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`${file}: bad front matter line "${line}"`);
    if (kv[2] === "") {
      list = kv[1];
      meta[list] = [];
    } else {
      list = null;
      meta[kv[1]] = kv[2].trim();
    }
  }
  return { meta, body: m[2] };
}

/** Inline markup. `link(target, text)` returns the HTML of a [[link]]. */
export function inline(text, link) {
  const parts = String(text).split(/(\[\[[^\]]+\]\])/);
  return parts
    .map((part) => {
      const m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part);
      if (m) return link(m[1].trim(), m[2]?.trim());
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");
    })
    .join("");
}

/**
 * Turns a page body into {lead, sections: [{id, level, title, html}]}. A section holds only the
 * blocks under its own heading; folded blocks stay inside the section they were written in.
 */
export function markdown(body, { link, directive, file, spoilerLabel, idPrefix = "" }) {
  const out = { lead: "", sections: [] };
  const used = new Set();
  let current = null;
  let fold = null;
  const emit = (html) => {
    if (fold !== null) fold.push(html);
    else if (current) current.html += html;
    else out.lead += html;
  };
  const uniqueId = (title) => {
    const base = idPrefix + (slugify(title.replace(/\[\[([^\]|]+\|)?|\]\]/g, "")) || "section");
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
    } else if (line.trim() === ":::spoiler") {
      if (fold !== null) throw new Error(`${file}: nested :::spoiler`);
      fold = [];
      i++;
    } else if (line.trim() === ":::") {
      if (fold === null) throw new Error(`${file}: stray :::`);
      const html = `<details class="spoiler" data-nosnippet><summary>${escapeHtml(spoilerLabel)}</summary><div class="spoiler__body">${fold.join("")}</div></details>`;
      fold = null;
      emit(html);
      i++;
    } else if (/^#{2,3} /.test(line)) {
      const level = line.startsWith("###") ? 3 : 2;
      const title = line.replace(/^#+ /, "").trim();
      if (fold !== null) emit(`<h${level}>${inline(title, link)}</h${level}>`);
      else {
        current = { id: uniqueId(title), level, title: inline(title, link), html: "" };
        out.sections.push(current);
      }
      i++;
    } else if (/^\{\{[^}]+\}\}$/.test(line.trim())) {
      emit(directive(line.trim().slice(2, -2)));
      i++;
    } else if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) {
        // A "|" inside [[a|b]] is not a cell border.
        const cells = lines[i].replace(/\[\[([^\]|]+)\|/g, "[[$1\u0001").replace(/^\||\|\s*$/g, "").split("|");
        rows.push(cells.map((c) => c.replace(/\u0001/g, "|").trim()));
        i++;
      }
      const [head, ...rest] = rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
      emit(
        `<div class="tablebox"><table class="wtable sortable"><thead><tr>${head.map((c) => `<th scope="col">${inline(c, link)}</th>`).join("")}</tr></thead><tbody>${rest
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c, link)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
    } else if (/^(-|\d+\.) /.test(line)) {
      const tag = line.startsWith("-") ? "ul" : "ol";
      const items = [];
      while (i < lines.length && /^(-|\d+\.) /.test(lines[i])) {
        items.push(lines[i].replace(/^(-|\d+\.) /, ""));
        i++;
      }
      emit(`<${tag}>${items.map((t) => `<li>${inline(t, link)}</li>`).join("")}</${tag}>`);
    } else if (/^> /.test(line)) {
      const quote = [];
      while (i < lines.length && /^> /.test(lines[i])) quote.push(lines[i++].slice(2));
      emit(`<blockquote><p>${inline(quote.join(" "), link)}</p></blockquote>`);
    } else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#{2,3} |\||- |\d+\. |> |:::|\{\{)/.test(lines[i])) para.push(lines[i++].trim());
      if (!para.length) throw new Error(`${file}: cannot read line "${line}"`);
      emit(`<p>${inline(para.join(" "), link)}</p>`);
    }
  }
  if (fold !== null) throw new Error(`${file}: unclosed :::spoiler`);
  return out;
}

/** Removes every element whose opening tag matches `open`, with all its content. */
function strip(html, tag, open) {
  const token = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, "g");
  let out = "";
  let depth = 0;
  let from = 0;
  for (let m; (m = token.exec(html)); ) {
    if (depth === 0) {
      if (m[0][1] !== "/" && open.test(m[0])) {
        out += html.slice(from, m.index);
        depth = 1;
      }
    } else if (m[0][1] === "/") {
      if (--depth === 0) from = token.lastIndex;
    } else depth++;
  }
  return out + (depth === 0 ? html.slice(from) : "");
}

/** The text a reader sees with spoilers switched off: no folded blocks, no hidden names, no tags. */
export function visibleText(html) {
  let s = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
  s = strip(s, "details", /class="[^"]*\b(spoiler|spoiler-body)\b/);
  s = strip(s, "span", /class="[^"]*\bsp-name\b/);
  const attrs = [...s.matchAll(/\b(?:alt|title|aria-label|content|placeholder)="([^"]*)"/g)].map((m) => m[1]).filter((v) => !v.startsWith("http"));
  return `${s.replace(/<[^>]+>/g, " ")} ${attrs.join(" ")}`.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
}

/**
 * Case matters: the guarded words are names, and "engine" or "the other side" are ordinary words.
 * In other languages `stems` are the translated words, matched as word beginnings so that case
 * endings are caught too (Japanese has no spaces between words); the English words still count
 * there, but only whole.
 */
export const guardPattern = (words, lang = "en", stems = []) => {
  const list = (l) => l.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  if (lang === "en") return new RegExp(`(?<![A-Za-z])(${list(words)})(?![A-Za-z])`);
  const whole = lang === "ja" ? `(?<![A-Za-z])(?:${list(words)})(?![A-Za-z])` : `(?<!\\p{L})(?:${list(words)})(?!\\p{L})`;
  // A stem that ends in "$" is a whole word: it has no case endings and begins an innocent word.
  const ends = lang === "ja" ? "" : "(?!\\p{L})";
  const one = (w) => (w.endsWith("$") ? list([w.slice(0, -1)]) + ends : list([w]));
  const begins = stems.length ? `|${lang === "ja" ? "" : "(?<!\\p{L})"}(?:${stems.map(one).join("|")})` : "";
  return new RegExp(`(${whole}${begins})`, "u");
};
