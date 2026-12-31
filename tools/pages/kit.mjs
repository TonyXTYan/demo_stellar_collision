// What a kit says about itself: kit.json, at the top of its repository. The kit's own pages take their words, their numbers and their labs from it, and so does the page of all kits,
// https://tonyxtyan.github.io/PhysicsKits/, which reads the kit.json on each kit's main. So a new lab is described there and nowhere else. README.md has what goes in it.
// Nothing here runs a file of the kit: it is read as data, and wrong() says in words what is not right with it.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The kits: what each is about, and where it is. One without a `site` has none yet, and nothing leads to one. */
export const kits = JSON.parse(readFileSync(new URL("kits.json", import.meta.url), "utf8"));
export const LEVELS = ["intro", "first course", "second course", "advanced"];
/** Tags as an address has them, with the words that a visitor reads. */
export const TAGS = { educational: "Educational", game: "Games", sandbox: "Sandboxes", research: "Research", utility: "Utilities", webxr: "For a headset", physics: "Used in physics" };

/** The top of the repository that these files were taken into. */
export const root = () => {
  let at = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(at, "LICENSE")) && dirname(at) !== at) at = dirname(at);
  return at;
};
const mine = join(root(), "kit.json");
/** The kit.json of the kit that these files are in, or nothing: PhysicsKits has none. */
export const own = existsSync(mine) ? JSON.parse(readFileSync(mine, "utf8")) : undefined;

/** A lab of a kit as others write it, "SRKit/twins", in two: the kit and the lab. One of the kit's own has no kit in front. */
export const apart = (to, kit) => /^(\w+Kit)\/(.+)$/.exec(to)?.slice(1) ?? [kit, to];

const words = (it) => typeof it === "string" && it.trim() === it && it !== "" && !/[\u0000-\u001f\u007f]/.test(it);
const plain = (it) => it !== null && typeof it === "object" && !Array.isArray(it);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)?$/;
const PATH = /^(?!.*\.\.)[\w*][\w*./-]*$/;
const KNOWN = ["_", "name", "line", "can", "use", "soon", "docs", "checks", "featured", "pictures", "areas", "labs", "elsewhere"];
const OF_A_LAB = ["title", "area", "level", "tags", "related"];

/** What is wrong with a kit.json, each in a sentence. Nothing, if it can go on a page. */
export function wrong(kit) {
  if (!plain(kit)) return ["it is not an object"];
  const it = kits.find(({ name }) => name === kit.name);
  if (!it) return [`"name" is ${JSON.stringify(kit.name)}, which is none of ${kits.map(({ name }) => name).join(", ")}`];
  const all = [];
  const say = (test, what) => { if (!test) all.push(what); return test; };
  for (const key of Object.keys(kit)) say(KNOWN.includes(key), `"${key}" is not something that a kit says`);
  for (const key of ["line", "can", "use"]) say(words(kit[key]), `"${key}" has to be a line of words`);
  for (const key of ["areas", "labs", "pictures"]) say(plain(kit[key]), `"${key}" has to be an object`);
  for (const key of ["checks", "featured"]) say(kit[key] === undefined || Array.isArray(kit[key]), `"${key}" has to be a list`);
  say(kit.elsewhere === undefined || plain(kit.elsewhere), `"elsewhere" has to be an object`);
  if (all.length) return all;
  const labs = Object.keys(kit.labs), elsewhere = kit.elsewhere ?? {};
  say(labs.length || words(kit.soon), `it has no lab yet, so "soon" has to say what there is instead`);
  say(kit.docs === undefined || (words(kit.docs) && (PATH.test(kit.docs) || kit.docs.startsWith(`${it.code}/`))), `"docs" has to be a page of the kit's site or of its repository`);
  for (const [area, line] of Object.entries(kit.areas)) say(words(area) && words(line), `the area "${area}" has to have a line of words`);
  for (const it of kit.checks ?? []) {
    const { n, what, of, at, ...more } = plain(it) ? it : {};
    say(Number.isInteger(n) && n > 0 && words(what) && (of === undefined || words(of)) && /^(blob|tree)\/main\/(?!.*\.\.)[\w./-]+$/.test(at ?? "") && !Object.keys(more).length, `"checks" has one that is not { n, what, of, at }, with "at" in the kit's main: ${JSON.stringify(what ?? it)}`);
  }
  for (const [name, path] of Object.entries(kit.pictures)) say(/^([a-z0-9-]+\/)?\*$/.test(name) && words(path) && PATH.test(path) && path.split("*").length === 2, `"pictures" has to say where the pictures are, as in { "*": "thumbs/*" }: ${name}`);
  for (const [name, lab] of Object.entries(kit.labs)) {
    if (!say(NAME.test(name), `${JSON.stringify(name)} can't be the name of a lab: small letters, digits and hyphens`)) continue;
    if (!say(plain(lab), `${name} has to be an object`)) continue;
    for (const key of Object.keys(lab)) say(OF_A_LAB.includes(key), `${name} has "${key}", which is none of ${OF_A_LAB.join(", ")}`);
    say(words(lab.title), `${name} has no title`);
    say(Object.hasOwn(kit.areas, lab.area), `${name} has the area ${JSON.stringify(lab.area)}, which is none of ${Object.keys(kit.areas).join(", ")}`);
    say(LEVELS.includes(lab.level), `${name} has the level ${JSON.stringify(lab.level)}, which is none of ${LEVELS.join(", ")}`);
    say(Array.isArray(lab.tags) && lab.tags.length && lab.tags.every((tag) => Object.hasOwn(TAGS, tag)), `${name} has the tags ${JSON.stringify(lab.tags)}, which have to be some of ${Object.keys(TAGS).join(", ")}`);
    if (!say(Array.isArray(lab.related), `${name} has no list of related labs`)) continue;
    for (const to of lab.related) {
      const [there, one] = apart(to, kit.name);
      if (there !== kit.name) say(Object.hasOwn(elsewhere, to), `${name} leads to ${to}, whose title "elsewhere" has to have`);
      else say(one !== name && Object.hasOwn(kit.labs, one), `${name} leads to ${to}, which is ${one === name ? "itself" : "no lab here"}`);
    }
  }
  const led = new Set(Object.values(kit.labs).flatMap((lab) => lab?.related ?? []));
  for (const [to, title] of Object.entries(elsewhere)) {
    const [there, one] = apart(to);
    say(words(title) && NAME.test(one) && there !== kit.name && kits.some(({ name, site }) => name === there && site), `"elsewhere" has ${to}, which has to be a lab of another kit that has a site, with its title`);
    say(led.has(to), `"elsewhere" has ${to}, which no lab leads to`);
  }
  const featured = kit.featured ?? [];
  say(featured.length <= 4 && new Set(featured).size === featured.length && featured.every((name) => Object.hasOwn(kit.labs, name)), `"featured" has to be up to four labs of the kit: ${JSON.stringify(featured)}`);
  return all;
}
