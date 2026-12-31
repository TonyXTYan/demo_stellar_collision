// The parts that the pages of all kits share, as text for a page that a kit's own builder writes: the bar over a lab, the list of labs with its search,
// the related labs, and the row of kits at the bottom. README.md says how a kit takes them. Nothing here knows how a lab works.

import { readFileSync } from "node:fs";
import { LEVELS, TAGS, apart, kits, own } from "./kit.mjs";

export { LEVELS, TAGS, kits };

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
/** What each kit says about itself, by its name: its kit.json. In a kit that is its own alone, and the page of all kits puts the others here. */
export const said = own ? { [own.name]: own } : {};
/** The typeface of the headings, for a page that has it from nowhere else. A Mac has it already. */
export const fonts = () => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=STIX+Two+Text:ital,wght@0,400;0,500;1,400&amp;display=swap">`;
export const HUB = "https://tonyxtyan.github.io/PhysicsKits/";
/** What a kit can do, in its kit.json: `can` opens its front page, its page's description and its README, and `use` says how to get at it, with `n` labs. A kit that has none yet
 *  has `soon` instead, which goes from there once it has. */
export const abstract = (name, n) => {
  const { can, use, soon } = said[name];
  return `${can} ${n || !soon ? use.replace("{labs} that run", n === 1 ? "1 lab that runs" : `${n} labs that run`) : soon}`;
};

/** What checks the kit besides its tests, as numbers that each lead to the place where they can be seen: `checks` in its kit.json. Lean proves a theorem, and SymPy and the Wolfram
 *  Language work a formula out again. A kit with none has nothing here. take.mjs holds the number of theorems against the kit's own lean/. */
export const checks = (name) => {
  const { code } = kits.find((kit) => kit.name === name), { checks: its = [] } = said[name] ?? {};
  return its.length ? `<ul class="checks" aria-label="How ${name} is checked">\n${its.map(({ n, what, of, at }) => `<li><a href="${code}/${at}"><b>${n.toLocaleString("en-GB")}</b> <span>${safe(what)}${of ? `, ${safe(of)}` : ""}</span></a></li>`).join("\n")}\n</ul>` : "";
};

const safe = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Words as a part of an address: "First course" is first-course. */
export const slug = (words) => words.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const script = (name) => `<script>\n${file(name).trim()}\n</script>`;

const LEVEL_WORDS = { intro: "Introduction", "first course": "First course", "second course": "Second course", advanced: "Advanced" };

/** What is known of a lab. One that isn't in kit.json yet still has its page and its card, under "More labs". */
export const about = (kit, name) => said[kit]?.labs[name] ?? { title: name, area: "More labs", level: "", tags: [], related: [] };
export const known = (kit) => Object.keys(said[kit]?.labs ?? {});

/** Where a kit is to be found: its site, or its code while it has none. */
export const home = (kit) => kit.site ?? kit.code;

/** The whole address of a lab of any kit. */
export const address = (kit, name) => {
  const { site, lab } = kits.find((it) => it.name === kit);
  if (!site) throw new Error(`${kit} has no site yet, so nothing can lead to its lab ${name}`);
  return site + (name.startsWith("xr/") ? `${name}/` : lab.replaceAll("*", name));
};

/** The style sheet, to go after the kit's own. It uses the kit's variables: --ink, --soft, --line, --edge, --well, --paper, --gutter, --corner, --sans and --serif. */
export const css = () => file("pages.css");
/** For a page of a site that hasn't QMKit's sheet, in front of css(). */
export const base = () => file("base.css");
/** Goes on <html>, so that the page has the accent of its kit. */
export const dress = (kit) => `data-kit="${kit}"`;

const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const tool = (what, words, d, more = "") => `<button class="tool ${what}" type="button" aria-label="${words}" title="${words}"${more} hidden>${icon(d)}</button>`;

/** Theorems as links. `its` are `[file, theorem, words]`, `dir` is the folder that has the files and `at` its address. A page is built from the commit that it links to,
 *  so a link goes to the theorem's own line, and a theorem that isn't there any more stops the build. */
export const proved = (dir, at, its = []) => its.map(([name, theorem, words]) => {
  const lines = readFileSync(new URL(`${name}.lean`, dir), "utf8").split("\n");
  let n = lines.findIndex((line) => new RegExp(`^(?:@\\[.*\\] )?(?:theorem|lemma) (?:[\\w.]*\\.)?${theorem}(?![\\w'.])`).test(line));
  if (n < 0) throw new Error(`${name}.lean has no theorem ${theorem}`);
  if (/-\/\s*$/.test(lines[n - 1])) while (n > 0 && !lines[n].startsWith("/-")) n -= 1; // from what it says in words
  return { to: `${at}${name}.lean#L${n + 1}`, words };
});
const PAGE = "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6"; // a page: a book is what the guide of a workbench has
/** The two ways to read more, in the bar of a lab. `docs` is `{ to, words, near }`: the part of the documentation about this lab, or with `near` the closest one.
 *  `lean` is what proved() gives. A lab that has no theorem has no link to one. */
export const reads = ({ docs, lean = [] } = {}) => [
  docs && `<a class="read" href="${docs.to}" title="${safe(`Documentation${docs.near ? ", the closest part" : ""}: ${docs.words}`)}">${icon(PAGE)}<span>Documentation</span></a>`,
  lean.length && `<a class="read lean" href="${lean[0].to}" title="${safe(`Proved in Lean: ${lean[0].words}`)}"><span>Lean</span></a>`,
].filter(Boolean).join("\n");
/** The same in words, on every lab's page under the lab. `links` are the kit's own: `[address, words]`. */
export const readMore = ({ docs, lean = [], links = [] } = {}) => `<section class="read-more" aria-label="Read more">
<dl>
${docs ? `<dt>Documentation</dt><dd><a href="${docs.to}">${safe(docs.words)}</a>${docs.near ? " is the closest part. None is about this lab alone." : ""}</dd>` : ""}
${lean.length ? `<dt>Proved in Lean</dt><dd>${lean.map(({ to, words }) => `<a href="${to}">${safe(words[0].toUpperCase() + words.slice(1))}</a>`).join("<br>\n")}<br>\n<small>Lean proves the formulas, in exact arithmetic. Tests check that the program follows them.</small></dd>` : ""}
${links.length ? `<dt>Use it</dt><dd>${links.map(([to, words]) => `<a href="${to}">${safe(words)}</a>`).join("<br>\n")}</dd>` : ""}
</dl>
</section>`;

/** The bar over a lab: one way back, to all labs of the kit, and what a visitor can do with the page. `read` is for reads(), and `look` is the kit's button for dark and light. */
export const bar = ({ kit, home, read, look = "", own = "" }) => `<div class="head labbar">
<a class="all" href="${home}" aria-label="All ${safe(kit)} labs">${icon("M15 5l-7 7 7 7")}<span><i>All </i>${safe(kit)}<i> labs</i></span></a>
<span class="told" role="status"></span>
${reads(read)}
${own && `<div class="own" role="group" aria-label="More for this lab">${own}</div>\n`}${tool("link", "Copy a link to the lab as it stands", "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1")}
${tool("side", "Hide the settings (S)", "M4 5h16v14H4zM15 5v14", ' aria-pressed="false"')}
${tool("full", "Full screen (F)", "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", ' aria-pressed="false"')}
${look}
</div>`;
/**
 * The same bar over a workbench, a lab whose page has a style sheet and buttons of its own. `page` is its HTML, whose first `<header>` this takes the place of, and `own` are the buttons
 * in there that go into the bar: `[id, word, title]`, where a button without an id goes by its data-open, or anything else as HTML. `id` is what the page's script calls the way back.
 * lab.js says how the page's own script joins in, and belowCss() has the style.
 */
export function over({ page, kit, home, read, look = "", own = [], id = "all" }) {
  const [head] = /<header\b[\s\S]*?<\/header>/.exec(page) ?? [];
  if (!head) throw new Error("the page has no header for the bar");
  const word = (it) => {
    if (typeof it === "string") return it;
    const [name, words, title] = it;
    const [, tag, its] = new RegExp(`<(button|a)\\b([^>]*\\b(?:id|data-open)="${name}"[^>]*)>[\\s\\S]*?</\\1>`).exec(head) ?? [];
    if (!tag) throw new Error(`the page has no ${name} for the bar`);
    return `<${tag}${its.replace(/\s(?:class|title|aria-label)="[^"]*"/g, "")} class="tool word"${title ? ` title="${safe(title)}"` : ""}>${safe(words)}</${tag}>`;
  };
  return page.replace(head, () => `<header id="lab-bar" ${dress(kit)}>\n${bar({ kit, home, read, look, own: own.map(word).join("\n") })
    .replace('class="all"', `class="all" id="${id}"`)}\n</header>\n${barScript()}`);
}
/** Goes at the end of a lab's page. The page's own script says when its lab is there: page.js in each kit. */
export const barScript = () => script("lab.js");

/** The labs that go with this one, at the very bottom of its page. `card(name)` is the kit's own card for one of its labs, as in its list. */
export function related({ kit, name, card = () => "" }) {
  const own = [];
  const others = [];
  for (const it of about(kit, name).related) {
    const [there, lab] = apart(it, kit);
    if (there === kit) own.push(lab);
    else others.push(`<li><a href="${address(there, lab)}">${safe(said[kit].elsewhere[it])}</a> <span>${there}</span></li>`);
  }
  const cards = own.map(card).filter(Boolean); // a site may be built without some of them
  if (!cards.length && !others.length) return "";
  return `<section class="related" aria-labelledby="related-labs">
<h2 id="related-labs">Related labs</h2>
${cards.length ? `<ul class="grid">\n${cards.map((it) => `<li>${it}</li>`).join("\n")}\n</ul>` : ""}
${others.length ? `<ul class="elsewhere">\n${others.join("\n")}\n</ul>` : ""}
</section>`;
}

/** The row of kits at the bottom of every page. `links` are the kit's own: [address, words]. */
export const foot = ({ kit, links = [] }) => `<footer class="kits">
<nav aria-label="Physics Kits">
<a class="hub" href="${HUB}">Physics Kits</a>
<ul>
${kits.map((k) => `<li>${k.name === kit ? `<b aria-current="true">${k.name}</b>` : `<a href="${home(k)}">${k.name}</a>`} <span>${safe(k.subject)}</span></li>`).join("\n")}
</ul>
</nav>
${links.length ? `<p>${links.map(([to, words]) => `<a href="${to}">${safe(words)}</a>`).join("\n")}</p>` : ""}
</footer>`;

/** The bottom of a lab's page that has a style sheet of its own: related labs and the row of kits. belowCss() is its sheet, with that of the bar, and nothing else of css() is needed there. */
export const below = ({ kit, name, card, links, read }) => `<div class="below" ${dress(kit)}>\n${read ? `${readMore(read)}\n` : ""}${related({ kit, name, card })}\n${foot({ kit, links })}\n</div>`;
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
/** What is in the bar over a lab, for such a page. Its own rules for buttons and links have no say in there. */
const overCss = () => between(file("pages.css"), "/* --- the bar", "/* Where to read more").replace(/^( *(?:@media[^{]*\{ )?)(\.[^{]+)(?= \{)/gm, (_, before, all) => before + all.split(", ").map((it) => `#lab-bar ${it}`).join(", "));
export const belowCss = () => `${file("pages.css").split("/* --- the bar")[0].split("*/")[1].replace(/^\.top.*$/m, "").trim()}\n${between(file("pages.css"), "/* The menu behind the circle", "/* --- a front page")}\n${file("below.css")}\n${overCss()}\n${bare("academic.css")}`;
/** For the head of such a page, before its own scripts, in a script: Modern or Academic as on the other pages. A lab that lets a visitor choose it keeps that under `name`
 *  in the browser's storage, where "plain" is Academic, and its script sets data-look on <html>. A change in the lab goes to the other pages. */
export function share(name) {
  const [root, LOOK] = [document.documentElement, "physics-kits-look"];
  try {
    const chosen = localStorage.getItem(LOOK), asked = /[?&]look=(modern|academic)/.exec(location.search)?.[1];
    const layout = (look) => (look === "academic" ? "plain" : "workbench");
    if (chosen && name === "thermokit.view") {
      const view = new URLSearchParams(localStorage.getItem(name) ?? "");
      view.set("layout", layout(chosen));
      localStorage.setItem(name, String(view));
    } else if (chosen) localStorage.setItem(name, layout(chosen));
    if (asked && !/[?&]layout=/.test(location.search)) history.replaceState(history.state, "", `${location.search}&layout=${layout(asked)}${location.hash}`);
    root.dataset.look = asked ?? chosen ?? "modern";
    let was;
    addEventListener("load", () => { was = root.dataset.look; });
    addEventListener("pagehide", () => { if (was && root.dataset.look !== was) localStorage.setItem(LOOK, root.dataset.look); });
  } catch { root.dataset.look ??= "modern"; }
}

const bare = (name) => file(name).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n+/g, "\n").trim();
/** The menu behind the button `look`, which dressed() has already. A workbench with its own settings takes it alone: view.js says how. */
export const viewScript = () => script("view.js");
/**
 * For the head of every page, before its style sheets. A page is dark or light as the device says, or as the visitor chose on any page of any kit, and Modern or Academic. The button `look`
 * opens a menu with both, which view.js has. All of it stands before anything is drawn, so that no page flashes. `keys` are the names that the colours are kept under, "system" for the
 * device's, and the first one counts. Pictures hear of a change by the events qmkit-theme and physics-kits-look.
 */
export const dressed = (...keys) => `<meta name="theme-color" content="#000000">
<style>
${bare("academic.css")}
</style>
<script>
{
  const [root, keys] = [document.documentElement, ${JSON.stringify(keys.length ? keys : ["qmkit-theme"])}];
  const device = globalThis.matchMedia?.("(prefers-color-scheme: light)");
  const LOOK = "physics-kits-look";
  const chosen = {}; // here, for a browser that keeps nothing
  const kept = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const keep = (names, value) => {
    for (const key of names) {
      chosen[key] = value;
      try { localStorage.setItem(key, value); } catch { /* it lasts for this page */ }
    }
  };
  const first = (known, ...all) => all.find((name) => known.includes(name));

  // Dark or light: as the device says, or as the visitor chose.
  const COLOURS = ["system", "dark", "light"];
  const wear = () => {
    const was = root.dataset.theme;
    const choice = root.dataset.colours = first(COLOURS, kept(keys[0]), chosen[keys[0]], "system");
    const now = choice !== "system" ? choice : device?.matches ? "light" : "dark";
    if (was === now) return;
    root.dataset.theme = now;
    document.querySelector('meta[name="theme-color"]').content = now === "light" ? "#ffffff" : "#000000";
    if (was) dispatchEvent(new CustomEvent("qmkit-theme", { detail: now }));
  };
  // Modern or Academic. An address may say which, as in ?look=academic, and that is for this page alone.
  const LOOKS = ["modern", "academic"];
  let asked = /[?&]look=([a-z]+)/.exec(globalThis.location?.search)?.[1];
  const style = () => {
    const was = root.dataset.look;
    root.dataset.look = first(LOOKS, asked, kept(LOOK), chosen[LOOK], "modern");
    if (was === root.dataset.look) return;
    if (was) dispatchEvent(new CustomEvent("physics-kits-look", { detail: root.dataset.look }));
  };
  const pick = (name) => {
    keep([LOOK], name);
    if (asked) {
      const url = new URL(location.href);
      url.searchParams.delete("look");
      history.replaceState(history.state, "", url);
      asked = null;
    }
    style();
  };
  wear();
  style();
  document.addEventListener("change", ({ target }) => {
    if (target.name === "look" && LOOKS.includes(target.value)) pick(target.value);
    else if (target.name === "colours" && COLOURS.includes(target.value)) {
      keep(keys, target.value);
      wear();
    }
  });
  // Either may change meanwhile: on the device, in another tab, or before the visitor comes back to this page.
  const see = () => { wear(); style(); };
  device?.addEventListener?.("change", wear);
  addEventListener("storage", see);
  addEventListener("pageshow", ({ persisted }) => persisted && see());
}
</script>
${viewScript()}`;
export const look = `<button class="look" type="button" aria-label="View: colours and style" title="View: colours and style" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z"/></svg></button>`;

/**
 * One button, and a panel with every choice there is, each a button to press: no menu in a menu. `rows` are `{ name, words, all: [[value, words, n]] }`, of which a visitor may press
 * several or none, and with `one` a single one, which is `one` to begin with. popup.js opens and closes it, and `words` is what is on the button.
 */
export const popup = ({ rows, words = "Filters" }) => `<button class="open" type="button" aria-expanded="false" aria-controls="filters">${icon("M4 7h16M7 12h10M10 17h4")}<span>${safe(words).replace(/( and layout)$/, `<span class="wide">$1</span>`)}</span><b hidden></b></button>
<div class="filters" id="filters" role="group" aria-label="${safe(words)}" hidden>
${rows.map(({ name, words: title, all, one }) => `<div class="row" role="${one ? "radiogroup" : "group"}" aria-labelledby="filters-${name}"><span class="which" id="filters-${name}">${safe(title)}</span><div class="its">
${all.map(([value, label, n]) => `<label><input type="${one ? "radio" : "checkbox"}" name="${name}" value="${value}"${one === value ? " checked" : ""}><span>${safe(label)}${n ? ` <small>${n}</small>` : ""}</span></label>`).join("\n")}
</div></div>`).join("\n")}
<div class="done"><button class="clear" type="button">Clear filters</button><button class="shut" type="button">Done</button></div>
</div>`;
/**
 * The short film beside the name of a kit, the last thing in its `<header class="top">`: the same place, size and buttons in every kit. `film` and `still` are 16 by 9,
 * `label` tells someone who can't see it what it shows, and `more: { to, words }` is a page to go on to, which with `at` opens at the film's own time, as ?t=.
 * introScript() goes after it. GRKit's front page has the same thing by itself, since its film turns into a live picture in its place.
 */
export const intro = ({ film, still, label, more }) => `<figure id="intro">
<video muted playsinline preload="none" width="960" height="540" poster="${still}" src="${film}" aria-label="${safe(label)}"></video>
<div class="over"><button type="button" hidden>Pause</button>${more ? ` <a href="${more.to}"${more.at ? " data-at" : ""}>${safe(more.words)}</a>` : ""}</div>
</figure>`;
export const introScript = () => script("intro.js");
/** Goes before the page's own script for its list. */
export const popupScript = () => script("popup.js");
const SIZES = [["list", "List"], ["small", "Small"], ["medium", "Medium"], ["large", "Large"]];
/** Labs fewer than this stand together under one heading, and need no search. */
const FEW = 10;
const byArea = (kit, names) => {
  const order = [...Object.keys(said[kit]?.areas ?? {}), "More labs"];
  return order.map((area) => [area, names.filter((name) => about(kit, name).area === area)]).filter(([, its]) => its.length);
};

/**
 * The row that stays at the top of a kit's front page: search, filters and how the labs are shown. A kit with few labs has only its links there.
 * `names` are its labs, `links` go at the right, and `look` is its button for dark and light. With `dates`, from dates.mjs, the labs can also stand by when they were last changed.
 */
export function finder({ kit, names, links = [], look = "", dates = {} }) {
  const count = (test) => names.filter((name) => test(about(kit, name))).length;
  const levels = LEVELS.map((level) => [slug(level), LEVEL_WORDS[level], count((it) => it.level === level)]).filter(([, , n]) => n);
  const tags = Object.entries(TAGS).map(([tag, words]) => [tag, words, count((it) => it.tags.includes(tag))]).filter(([, , n]) => n);
  const few = names.length < FEW;
  return `<div class="head">
${few ? "" : `<form class="find" role="search" hidden>
<input type="search" name="q" placeholder="Find a lab" aria-label="Find a lab" autocomplete="off" spellcheck="false">
${popup({ words: "Filters and layout", rows: [
    { name: "area", words: "Area", all: byArea(kit, names).map(([area, its]) => [slug(area), area, its.length]) },
    { name: "level", words: "Level", all: levels },
    { name: "tag", words: "Kind", all: tags },
    { name: "group", words: "Arrange", one: "area", all: [["area", "By area"], ["level", "By level"], ["kind", "By kind"], ["name", "A to Z"], ...(names.some((name) => dates[name]) ? [["updated", "Last updated"]] : [])] },
    { name: "show", words: "Pictures", one: "medium", all: SIZES },
  ] })}
</form>`}
<nav class="kinds" aria-label="${safe(kit)}">${links.map(([to, words]) => `<a class="link" href="${to}">${safe(words)}</a>`).join("\n")}</nav>
${look}
</div>`;
}

/** The days in a list are those of the place where the kits are made. */
const ZONE = "Australia/Sydney";
const day = (date) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: ZONE });
/** The labs of a kit in the areas of physics that they belong to. `card(name)` is the kit's own card for one of its labs, `words` a sentence over a list that is too short for areas,
 *  and `labels` what the kit alone knows of its labs, by name: a course that a link asks for, as in ?filter=course_QM1, and that no menu has. `dates` is what dates.mjs says of when each was last changed. */
export const list = ({ kit, names, card, words = "", labels = {}, dates = {} }) => `<div class="labs" id="labs" data-show="medium">
<p class="found" role="status" hidden></p>
${(names.length < FEW ? [["Labs", names, words]] : byArea(kit, names).map(([area, its]) => [area, its, said[kit]?.areas[area]])).map(([title, its, line]) => `<section id="${title === "Labs" ? "all-labs" : slug(title)}" data-group>
<h2>${safe(title)}</h2>
${line || !its.length ? `<p>${safe(line || "The first labs are on the way.")}</p>` : ""}
${its.length ? `<ul class="grid">
${its.map((name) => {
    const it = about(kit, name);
    return `<li data-name="${name}" data-area="${slug(it.area)}" data-level="${slug(it.level)}" data-tags="${it.tags.join(" ")}"${labels[name]?.length ? ` data-labels="${labels[name].join(" ").toLowerCase()}"` : ""}${dates[name] ? ` data-when="${dates[name]}"` : ""}>${card(name)}${dates[name] ? `<time class="when" datetime="${dates[name]}">Changed ${day(dates[name])}</time>` : ""}</li>`;
  }).join("\n")}
</ul>` : ""}
</section>`).join("\n")}
</div>`;
/** Goes at the end of a front page. */
export const listScript = () => `<script>window.labWords = ${JSON.stringify({ tags: TAGS, levels: Object.fromEntries(LEVELS.map((it) => [slug(it), LEVEL_WORDS[it]])) })};</script>\n${popupScript()}\n${script("front.js")}`;
