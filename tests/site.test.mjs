// The two pages as they are published: the shared parts are the ones that tools/pages/pin.json names, every part that a script asks for is there once,
// the credits stand, and what is drawn on the page can be read in the dark and in the light style. Run: node --test tests/site.test.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { pages, RELATED } from "../tools/site.mjs";
import { changed } from "../tools/pages/take.mjs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const { "index.html": lab, "merger/index.html": merger, "shared.css": shared } = pages("abc1234");
const ids = (page) => [...page.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);

test("the shared pages are as they were taken", () => {
  // take.mjs also wants a kit.json, which only a kit has.
  assert.deepEqual(changed().filter((it) => !it.startsWith("kit.json: there is none")), []);
});

test("each page has every part that its scripts ask for, once", () => {
  const wants = {
    lab: [...read("app.mjs").matchAll(/\bid\('([\w-]+)'\)/g), ...read("hydro-view.mjs").matchAll(/\bq\('#([\w-]+)'\)/g)].map(([, id]) => id)
      .concat([...read("hydro-view.mjs").matchAll(/show\('(\w+)'/g)].map(([, name]) => `stat-${name}`)),
    // The second row is what the renderer of the merger asks for, which is not in this repository.
    merger: [...read("merger/studio.mjs").matchAll(/\$\('([\w-]+)'\)/g)].map(([, id]) => id)
      .concat("fail", "status", "settings", "fps", "help", "note", "view", "method", "cam", "full", "rate", "time", "shift", "mergerEV", "evText", "guide", "diag", "diaglog", "hud", "error",
        "s-detail", "s-tol", "s-scale", "s-aa", "s-refine", "s-adapt", "s-accum"),
  };
  assert.ok(wants.lab.length > 40 && wants.merger.length > 40);
  for (const [name, page] of [["lab", lab], ["merger", merger]]) {
    const has = ids(page);
    assert.equal(new Set(has).size, has.length, `${name}: an id twice`);
    for (const id of wants[name]) assert.ok(has.includes(id), `${name} has no ${id}`);
    for (const [, target] of page.matchAll(/\s(?:for|aria-controls|aria-labelledby)="([^"]+)"/g)) assert.ok(has.includes(target), `${name}: nothing is called ${target}`);
  }
});

test("both have the bar, the looks and a way back, and the lab has the row of kits", () => {
  for (const page of [lab, merger]) {
    assert.equal(page.split('class="head labbar"').length, 2);
    for (const part of ['class="look"', "physics-kits-look", 'data-kit="PhysicsKits"', "shared.css?v=abc1234", "lab-ready"]) assert.ok(page.includes(part), part);
    assert.ok(!page.includes("<!-- shared:"));
  }
  assert.match(lab, /class="all" href="https:\/\/tonyxtyan\.github\.io\/PhysicsKits\/"/);
  assert.match(merger, /class="all" href="\.\.\/"/);
  assert.equal(lab.split('<footer class="kits">').length, 2);
  for (const [kit, name] of RELATED) assert.ok(lab.includes(`https://tonyxtyan.github.io/${kit}/lab/${name}/`));
});

test("the ways in and the credits are where they were", () => {
  assert.ok(lab.includes('href="./merger/"') && read("app.mjs").includes("address.get('srkit')==='1'"));
  for (const words of ["SXS Collaboration, SXS:BBH:0305", "https://doi.org/10.5281/zenodo.13182440", "https://creativecommons.org/licenses/by/4.0/", "modified: the run’s masses, spins and horizon tracks were resampled",
    "Milky Way panorama by Axel Mellinger, University of Potsdam, via Stellarium."]) assert.ok(merger.includes(words), words);
  assert.ok(existsSync(new URL("../sr/vendor/SRKIT-LICENSE.txt", import.meta.url)));
});

test("words and lines can be read in every style", () => {
  const light = (colour) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
  const find = (text, from, name) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(text.slice(text.indexOf(from)))[1];
  const own = read("style.css");
  for (const theme of ["dark", "light"]) {
    const from = `[data-theme="${theme}"] {`, paper = find(shared, from, "paper");
    for (const name of ["ink", "soft"]) assert.ok(ratio(find(shared, from, name), paper) > 4.5, `${name}, ${theme}`);
    assert.ok(ratio(find(own, theme === "light" ? ':root[data-theme="light"]' : ":root {", "curve"), paper) > 4.5, `the light curve, ${theme}`);
  }
});
