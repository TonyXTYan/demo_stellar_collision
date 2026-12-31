// Takes these files into a kit, at one commit of the branch labs-shared, and checks that nobody has changed them there.
//
//     node take.mjs CHECKOUT COMMIT      from a clone of TonyXTYan.github.io: writes the files beside this one, and pin.json with the commit
//     node take.mjs --check              fails if a file here is not the one in pin.json, if something is wrong with the kit's kit.json, or if its README opens with other words than its page. The kit's own checks run this, with no clone and no network
//
// So a change to one of them is made on labs-shared, and reaches a kit only when the kit takes it.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { own, root, wrong as amiss } from "./kit.mjs";

export const FILES = ["README.md", "academic.css", "assets.mjs", "base.css", "below.css", "dates.mjs", "docs.css", "docs.js", "docs.mjs", "front.js", "intro.js", "kit.mjs", "kits.json", "lab.js", "pages.css", "parts.mjs", "popup.js", "site.mjs", "take.mjs", "view.js"];
const here = dirname(fileURLToPath(import.meta.url));
const sum = (text) => createHash("sha256").update(text).digest("hex");

const text = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");

/** How many theorems a folder of Lean files states, private ones and comments aside. */
export function theorems(folder) {
  if (!existsSync(folder)) return 0;
  return readdirSync(folder, { withFileTypes: true }).reduce((n, it) => {
    if (it.isDirectory()) return n + (it.name.startsWith(".") || ["bridge", "scripts"].includes(it.name) ? 0 : theorems(join(folder, it.name)));
    if (!it.name.endsWith(".lean")) return n;
    const bare = text(join(folder, it.name)).replace(/\/-[\s\S]*?-\//g, "").replace(/--.*/g, "");
    return n + (bare.match(/^\s*(?:@\[[^\]]*\]\s*)*(?:(?:protected|nonrec|noncomputable) )*(?:theorem|lemma)\s/gm)?.length ?? 0);
  }, 0);
}

/** Every kit has a kit.json. The page of all kits has none, and is known by the script that reads theirs. */
const hub = () => existsSync(join(root(), "tools/kits.mjs"));

/** The files here that are not as pin.json has them, and what is wrong with the kit's own kit.json: one that isn't there, or that promises more theorems than the kit's own lean/ has, is wrong too. */
export function changed() {
  const { files } = JSON.parse(readFileSync(join(here, "pin.json"), "utf8"));
  const wrong = FILES.filter((name) => files[name] !== sum(readFileSync(join(here, name))));
  if (!own) return hub() ? wrong : [...wrong, "kit.json: there is none at the top of the kit"];
  const told = amiss(own);
  const says = told.length ? 0 : own.checks?.find(({ what }) => what.endsWith("in Lean"))?.n ?? 0;
  const there = says && theorems(join(root(), "lean"));
  if (says > there) told.push(`it says ${says} theorems, and lean/ has ${there}`);
  return [...wrong, ...told.map((it) => `kit.json: ${it}`)];
}

/** What a kit can do is in its kit.json, and its README opens with the same words. The kit whose README does not, or nothing. */
export const astray = () => (own && !text(join(root(), "README.md")).replace(/\s+/g, " ").startsWith(`# ${own.name} ${own.can}`) ? own.name : undefined);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, commit] = process.argv.slice(2);
  if (from === "--check") {
    const wrong = changed();
    if (wrong.length) {
      console.error(`not as on labs-shared, or wrong:\n${wrong.join("\n")}`);
      process.exit(1);
    }
    const kit = astray();
    if (kit) {
      console.error(`README.md should open with what kit.json says that ${kit} can do`);
      process.exit(1);
    }
  } else if (from && /^[0-9a-f]{40}$/.test(commit ?? "")) {
    const texts = FILES.map((name) => [name, execFileSync("git", ["-C", from, "show", `${commit}:pages/${name}`])]);
    const before = existsSync(join(here, "pin.json")) ? Object.keys(JSON.parse(readFileSync(join(here, "pin.json"), "utf8")).files) : [];
    for (const name of before) if (!FILES.includes(name) && /^[\w-]+\.\w+$/.test(name)) rmSync(join(here, name), { force: true }); // what the pages had before and don't have now
    for (const [name, text] of texts) writeFileSync(join(here, name), text);
    writeFileSync(join(here, "pin.json"), `${JSON.stringify({ source: "https://github.com/TonyXTYan/TonyXTYan.github.io", commit, files: Object.fromEntries(texts.map(([name, text]) => [name, sum(text)])) }, null, 1)}\n`);
    console.log(`${texts.length} files from labs-shared ${commit.slice(0, 7)}`);
  } else throw new Error("usage: node take.mjs CHECKOUT COMMIT, with the whole commit, or --check");
}
