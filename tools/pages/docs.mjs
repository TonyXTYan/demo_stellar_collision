// The documentation of a kit in the look of its front page. The kit makes the text of each page from its own files, with its own tools, and this puts the rest around it:
//
//     docPage({ kit, up, menu, body, … })     a whole page
//     docsCss()                               its style sheet, and docsScript() its script, which are files of the site
//
// or, from a tool in another language, `node docs.mjs OUT < pages.json`, with { kit, menu, links, pages: [{ file, title, body, … }] }.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { base, css, dress, dressed, foot, look, slug } from "./parts.mjs";

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const safe = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** The words between the tags. */
const plain = (html) => [...html.matchAll(/(?:^|>)([^<]*)/g)].map((it) => it[1]).join("");

/** The colours that only the documentation needs, for code and quiet lines. */
const MORE = { dark: "--mid: #6d6a7b; --panel: #131219; --code: #1b1a23;", light: "--mid: #a5a1b2; --panel: #f3f2f6; --code: #eceaf1;" };
const MATHS = '--maths: "STIX Two Math", "STIXTwoMath", "Cambria Math", math;';
const between = (text, from, to) => text.slice(text.indexOf(from), to ? text.indexOf(to) : undefined);

/** The style sheet: the colours of base.css, docs.css, and of pages.css the accents, the bar and the row of kits. */
export function docsCss() {
  const colours = base().split("\n").filter((line) => /^(:root|\[data-theme)/.test(line));
  const light = /^\[data-theme="light"\] \{([^}]*)\}/m.exec(base())[1];
  const pages = css();
  return [
    ...colours, `:root { ${MATHS} }`,
    `:root, [data-theme="dark"] { ${MORE.dark} }`, `[data-theme="light"] { ${MORE.light} }`,
    between(pages, "[data-kit]", ".top h1"),
    between(pages, "/* --- the bar over a lab", "/* --- the short film"),
    between(pages, "/* The menu behind the circle", "/* --- a front page: search"),
    between(pages, ".kits {", "/* A still that comes"),
    file("docs.css"),
    `/* On paper there is one style, whatever the screen shows. */\n@media print { :root, [data-theme] {${light}${MORE.light} } .kits { display: none; } }\n`,
  ].join("\n");
}
export const docsScript = () => file("docs.js");

/** The row at the top: one way back, to all labs of the kit, then the documentation's own first page, and the kit's code. `up` leads to the folder of the documentation. */
export const docBar = ({ kit, up = "", code, look: button = look }) => `<header class="head labbar docbar">
<a class="all" href="${up}../" aria-label="All ${safe(kit)} labs"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span><i>All </i>${safe(kit)}<i> labs</i></span></a>
<a class="to" href="${up || "./"}">Documentation</a>
<a class="to" href="${code}">GitHub</a>
${button}
</header>`;

/** Gives every heading an address, by its words if it has none, and lists the parts of the page: { body, parts: [[id, its words in HTML]] }. A mark on a line of its own before a heading, <p><a id="x"></a></p>, becomes the heading's address. */
export function outline(body) {
  const seen = new Set([...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const parts = [];
  const text = body.replace(/(?:<p><a (?:id|name)="([^"]+)"><\/a><\/p>\s*)?<h([23])([^>]*)>([\s\S]*?)<\/h\2>/g, (_, mark, depth, rest, words) => {
    let id = mark ?? /\bid="([^"]+)"/.exec(rest)?.[1];
    if (!id) {
      const name = slug(plain(words).replace(/&[#\w]+;/g, "")) || "part";
      for (let n = 1; seen.has(id = n > 1 ? `${name}-${n}` : name); n += 1);
      seen.add(id);
    }
    if (depth === "2") parts.push([id, words.replace(/<\/?a\b[^>]*>/g, "")]);
    return `<h${depth} id="${id}">${words}</h${depth}>`;
  });
  return { body: text, parts };
}

/** `menu` is [[a group, [[an address from the folder of the documentation, its words]]]], and `here` this page's own address in it. A page that isn't made here, a reference by another tool say, has `true` at the end of its entry: it is in the list, and not among the pages before and next.
    `source` is a line under the text, in HTML, and `head` goes at the end of the page's head. */
export function docPage({ kit, title, description = "", up = "", here, menu, body, contents = true, source = "", links = [], code, fonts, head = "" }) {
  const all = menu.flatMap(([, its]) => its.filter(([, , away]) => !away));
  const i = all.findIndex(([to]) => to === here);
  const link = (it, rel, words) => (it ? `<a rel="${rel}" href="${up}${it[0] || "./"}"><span>${words}</span> ${safe(it[1])}</a>` : "<span></span>");
  const { body: text, parts } = outline(body.replace(/(<div class="table">\s*)?<table\b[\s\S]*?<\/table>/g, (it, has) => (has ? it : `<div class="table">${it}</div>`))); // a wide one scrolls by itself
  const list = contents && parts.length > 2 ? `<details class="parts"><summary>On this page</summary><ul>\n${parts.map(([id, words]) => `<li><a href="#${id}">${words}</a></li>`).join("\n")}\n</ul></details>\n` : "";
  return `<!doctype html>
<html lang="en-GB" ${dress(kit)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title === `${kit} documentation` ? title : `${title} · ${kit} documentation`)}</title>
${description && `<meta name="description" content="${safe(description)}">\n`}${dressed("qmkit-theme")}
${fonts ?? `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=STIX+Two+Math&amp;family=STIX+Two+Text:ital,wght@0,400;0,500;1,400&amp;display=swap">`}
<link rel="stylesheet" href="${up}docs.css">
${head}</head>
<body>
<a class="skip" href="#text">Skip to the text</a>
${docBar({ kit, up, code })}
<div class="page">
<details class="menu" open><summary>All pages</summary><nav aria-label="Pages">
${menu.map(([group, its]) => `<h2>${safe(group)}</h2>\n<ul>\n${its.map(([to, words]) => `<li><a href="${up}${to || "./"}"${to === here ? ' aria-current="page"' : ""}>${safe(words)}</a></li>`).join("\n")}\n</ul>`).join("\n")}
</nav></details>
<main id="text">
${text.replace(/<\/h1>/, () => `</h1>\n${list}`)}
<nav class="next" aria-label="Next and previous page">${i < 0 ? "" : `${link(all[i - 1], "prev", "Before")}${link(all[i + 1], "next", "Next")}`}</nav>
${source && `<footer>${source}</footer>`}
</main>
</div>
${foot({ kit, links: links.map(([to, words]) => [/^https?:/.test(to) ? to : up + to, words]) })}
<script src="${up}docs.js"></script>
</body>
</html>
`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: node docs.mjs OUT < pages.json");
  const { pages, ...all } = JSON.parse(readFileSync(0, "utf8"));
  for (const { file: name, ...page } of pages) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), docPage({ ...all, here: name === "index.html" ? "" : name, up: "../".repeat(name.split("/").length - 1), ...page }));
  }
  writeFileSync(join(out, "docs.css"), docsCss());
  writeFileSync(join(out, "docs.js"), docsScript());
}
