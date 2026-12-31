// Builds the site of a kit that has no builder of its own: a front page with its labs, and a page for each. A kit's tools/site.mjs calls it.
//
//     write({ kit, root, out, links, film, code })
//
// A lab is a folder of the kit, labs/<name>/, and an entry of the same name in the kit's kit.json, which has its title, area, level, tags and related labs. The folder has
//
//     lab.json       { "line": what a visitor can do there, in one sentence,
//                      "docs": [a file of the kit, a heading in it as an address has it or "", the words for the link],
//                      "near": true if that is only the closest part of the documentation,
//                      "lean": [[a file in lean/ without .lean, a theorem, what it says], …], or nothing }
//     lab.html       what is on the page under the title. A picture and its controls go side by side in <section class="demo"><div class="stage">…</div><div class="panel">…</div></section>
//     lab.js         the page's script, a module. ../../js/ is the kit's library, here as in the source
//     picture.svg    or picture.webp, 8 by 5: its card
//
// lab.js may send "lab-ready" to the window with `{ link: () => settings }` in detail, and then the bar has its buttons to copy a link, hide the settings and fill the screen.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { changes } from "./dates.mjs";
import { about, abstract, bar, barScript, base, checks, css, dress, dressed, finder, fonts, foot, intro, introScript, kits, known, list, listScript, look, proved, readMore, related } from "./parts.mjs";

const safe = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The labs that the kit has, in the order of kit.json, and then those that it doesn't have yet. */
export const labsOf = (kit, root) => {
  const at = join(root, "labs");
  const all = existsSync(at) ? readdirSync(at, { withFileTypes: true }).filter((it) => it.isDirectory()).map((it) => it.name) : [];
  return [...known(kit).filter((name) => all.includes(name)), ...all.filter((name) => !known(kit).includes(name)).sort()];
};
/** What is wrong with the labs of a kit, in words, for its tests: a lab with no entry, an entry with no lab, or a file that isn't there. */
export function wrong(kit, root) {
  const all = labsOf(kit, root);
  return [
    ...all.filter((name) => !known(kit).includes(name)).map((name) => `labs/${name}/ has no entry in kit.json`),
    ...known(kit).filter((name) => !all.includes(name)).map((name) => `kit.json has ${name}, and there is no labs/${name}/`),
    ...all.flatMap((name) => ["lab.json", "lab.html", "lab.js"].filter((file) => !existsSync(join(root, "labs", name, file))).map((file) => `labs/${name}/${file} is missing`)),
    ...all.filter((name) => !picture(root, name)).map((name) => `labs/${name}/ has no picture.svg or picture.webp`),
  ];
}
const picture = (root, name) => ["picture.svg", "picture.webp"].find((file) => existsSync(join(root, "labs", name, file)));

const STYLE = `
.lab { max-width: 1500px; margin: 0 auto; padding: 24px var(--gutter) 40px; }
.lab h1 { font-size: 1.9rem; }
.lab .line { margin: 6px 0 18px; color: var(--soft); }
.demo { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 320px); gap: 24px 32px; align-items: start; }
.demo.bare { grid-template-columns: minmax(0, 1fr); }
.demo.bare .panel { display: none; }
.stage :is(canvas, svg) { display: block; width: 100%; }
@media (max-width: 760px) { .demo { grid-template-columns: minmax(0, 1fr); } }
`;
const head = ({ kit, title, description, up, lab = false }) => `<!doctype html>
<html lang="en-GB" ${dress(kit)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)}</title>
<meta name="description" content="${safe(description)}">
${dressed()}
<link rel="icon" href="data:,">
${fonts()}
<link rel="stylesheet" href="${up}pages.css">
</head>`;

/** `links` are the kit's own, [address, words], of which the first, its documentation, is in the bar too, `film` is what intro() takes, and `code` is the address of the kit's files, up to and with blob/main/. */
export function write({ kit, root, out, links = [], film, code }) {
  const names = labsOf(kit, root);
  const its = Object.fromEntries(names.map((name) => [name, JSON.parse(readFileSync(join(root, "labs", name, "lab.json"), "utf8"))]));
  const dates = changes({ root, files: Object.fromEntries(names.map((name) => [name, [`labs/${name}`]])) });
  const put = (file, text) => writeFileSync(join(out, file), text);
  const card = (up) => (name) => its[name] && `<a class="card" href="${up}lab/${name}/"><span class="picture"><img src="${up}lab/${name}/${picture(root, name)}" width="640" height="400" alt="" loading="lazy" decoding="async"></span>
<h3>${safe(about(kit, name).title)}</h3><p>${safe(its[name].line)}</p></a>`;
  mkdirSync(out, { recursive: true });
  put("pages.css", `${base()}\n${css()}\n${STYLE}`);
  put("index.html", `${head({ kit, title: `${kit}: ${kits.find((it) => it.name === kit).subject.toLowerCase()} labs in your browser`, description: abstract(kit, names.length), up: "" })}
<body>
<a class="skip" href="#labs">Skip to the labs</a>
<header class="top">
<h1>${kit}</h1>
<p>${safe(abstract(kit, names.length))}</p>
${checks(kit)}
${film ? intro(film) : ""}
</header>
${finder({ kit, names, links: links.slice(0, 1), look, dates })}
<main>
${list({ kit, names, card: card(""), dates })}
</main>
${foot({ kit, links })}
${listScript()}
${film ? introScript() : ""}
</body>
</html>
`);
  if (names.length) cpSync(join(root, "js"), join(out, "js"), { recursive: true });
  for (const name of names) {
    const from = join(root, "labs", name);
    const { line, docs: [file, heading, words], near, lean } = its[name];
    const read = { docs: { to: `${code}${file}${heading && `#${heading}`}`, words, near }, lean: proved(pathToFileURL(`${join(root, "lean")}/`), `${code}lean/`, lean) };
    cpSync(from, join(out, "lab", name), { recursive: true, filter: (it) => !/\/lab\.(json|html)$/.test(it) });
    put(`lab/${name}/index.html`, `${head({ kit, title: `${about(kit, name).title} · ${kit} labs`, description: line, up: "../../", lab: true })}
<body>
${bar({ kit, home: "../../", read, look })}
<main class="lab">
<h1>${safe(about(kit, name).title)}</h1>
<p class="line">${safe(line)}</p>
${readFileSync(join(from, "lab.html"), "utf8").trim()}
</main>
${readMore(read)}
${related({ kit, name, card: card("../../") })}
${foot({ kit, links })}
${barScript()}
<script type="module" src="lab.js"></script>
</body>
</html>
`);
  }
  return names;
}
