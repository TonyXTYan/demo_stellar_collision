// Writes the two pages of the site, the lab and the merger, with what every page of the Physics Kits has round a lab: the bar, the colours and styles, and the row of kits.
//
//     node tools/site.mjs OUT [VERSION]     VERSION goes after the names of the files, so that a browser doesn't mix an old one with a new page
//
// All of that comes from tools/pages/, which is a copy: change it on the branch labs-shared that its pin.json names, never here. This lab belongs to no kit, so it has no kit.json.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HUB, address, bar, barScript, base, css, dress, dressed, fonts, foot, look, readMore } from "./pages/parts.mjs";

const CODE = "https://github.com/TonyXTYan/demo_stellar_collision";
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

/** Labs of the kits that go with this one: [kit, lab, its title]. */
export const RELATED = [["GRKit", "merger", "Two black holes merge"], ["SRKit", "jets", "Faster than light, to look at"]];

const DOCS = { to: `${CODE}/blob/main/hydro/README.md`, words: "How the gas is computed, how it was checked, and where it stops being right" };
const related = `<section class="related" aria-labelledby="related-labs">
<h2 id="related-labs">Related labs</h2>
<ul class="elsewhere">
${RELATED.map(([kit, lab, title]) => `<li><a href="${address(kit, lab)}">${title}</a> <span>${kit}</span></li>`).join("\n")}
</ul>
</section>`;

/** Puts each part in the place that the page keeps for it, <!-- shared:NAME -->. */
const fill = (page, parts) => {
  const out = Object.entries(parts).reduce((text, [name, part]) => {
    if (text.split(`<!-- shared:${name} -->`).length !== 2) throw new Error(`the page has no place for ${name}, or more than one`);
    return text.replace(`<!-- shared:${name} -->`, () => part);
  }, page);
  if (out.includes("<!-- shared:")) throw new Error("a place in the page stays empty");
  return out.replace('<html lang="en">', `<html lang="en" ${dress("PhysicsKits")}>`);
};
const head = (up, v) => `${dressed()}\n${fonts()}\n<link rel="stylesheet" href="${up}shared.css${v}">`;

export function pages(version = "") {
  const v = version && `?v=${version}`;
  const versioned = (page, names) => names.reduce((text, name) => text.replace(`${name}"`, `${name}${v}"`), page);
  const lab = versioned(fill(read("index.html"), {
    head: head("./", v),
    bar: bar({ kit: "Physics Kits", home: HUB, read: { docs: DOCS }, look }),
    below: `${readMore({ docs: DOCS, links: [[CODE, "The solver, its runs and this page"]] })}\n${related}\n${foot({ kit: "", links: [[`${CODE}#readme`, "Documentation"], [CODE, "Code"]] })}\n${barScript()}`,
  }), ["./style.css", "./app.mjs"]);
  const words = [["settings", "Settings", "Settings of the picture (I)", ' aria-controls="inspector" aria-expanded="false"'], ["help", "About", "About this picture (H)", ""]];
  const over = bar({ kit: "Stellar collision", home: "../", look, own: words.map(([id, word, title, more]) => `<button class="word" id="${id}" type="button" data-action="${id}" title="${title}"${more}>${word}</button>`).join("\n") })
    .replace(' aria-label="All Stellar collision labs"', "").replace("<i>All </i>", "").replace("<i> labs</i>", "")
    .replace('class="tool full"', 'class="tool full" id="full"'); // the renderer asks for it by this name
  const merger = versioned(fill(read("merger/index.html"), { head: head("../", v), bar: over, script: barScript() }), ["studio.css", "studio.mjs"]);
  return { "index.html": lab, "merger/index.html": merger, "shared.css": `${base()}\n${css()}` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out, version] = process.argv.slice(2);
  if (!out) throw new Error("usage: node tools/site.mjs OUT [VERSION]");
  mkdirSync(join(out, "merger"), { recursive: true });
  for (const [name, text] of Object.entries(pages(version))) writeFileSync(join(out, name), text);
}
