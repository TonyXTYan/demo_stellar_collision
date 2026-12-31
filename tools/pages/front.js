// The list of labs on a front page: search, filters, how it is arranged and how large the pictures are. All of it stands in the address, as in
// ?filter=game,first-course&group=level&show=list, so that a view can be sent to somebody. Without this script the list is there all the same.
{
  const list = document.querySelector("#labs");
  const form = document.querySelector(".find");
  const words = window.labWords;
  const given = new URLSearchParams(location.search);
  if (list && form) {
    const all = [...list.querySelectorAll("[data-name]")];
    const home = new Map([...list.querySelectorAll("[data-group]")].map((it) => [it, [...it.querySelectorAll("[data-name]")]]));
    const found = list.querySelector(".found");
    const { q, group, show } = form.elements;
    const boxes = [...form.querySelectorAll("[type=checkbox]")];
    const KEEP = "labs-list";
    const sent = ["q", "filter", "group", "show"].some((it) => given.has(it)); // a view that somebody sent looks as it did for them
    const kept = sent ? {} : (() => { try { return JSON.parse(localStorage.getItem(KEEP)) ?? {}; } catch { return {}; } })();
    const flat = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const searched = new Map(all.map((it) => [it, flat(`${it.querySelector("a")?.textContent} ${it.dataset.name} ${it.dataset.area} ${it.dataset.level} ${it.dataset.tags}`)]));

    let more = []; // what an address asks for that the panel doesn't have: a lab's name, or a label that only a link has
    const ask = (terms) => {
      for (const it of boxes) it.checked = terms.includes(it.value);
      more = terms.filter((term) => !boxes.some((it) => it.value === term));
    };
    // Links from before had the kinds as parts of the page: #games, #educational.
    const OLD = { games: "game", educational: "educational", research: "research", utilities: "utility", webxr: "webxr" };
    const part = location.hash.slice(1);
    const terms = (given.get("filter") ?? "").toLowerCase().split(/[\s,+]+/).filter(Boolean);
    ask(terms.length || document.getElementById(part) || !OLD[part] ? terms : [OLD[part]]);
    q.value = given.get("q") ?? "";
    for (const [radio, name] of [[group, "group"], [show, "show"]]) {
      const usual = radio.value;
      for (const value of [usual, kept[name], given.get(name)]) if ([...radio].some((it) => it.value === value)) radio.value = value;
    }

    // Within a row a lab has to have one of what is pressed there, and it has to fit every row.
    const fits = (it) => {
      const { area, level, tags, labels = "", name } = it.dataset;
      const its = { area: [area], level: [level], tag: tags.split(" ") };
      return Object.entries(its).every(([row, has]) => {
        const asked = boxes.filter((box) => box.name === row && box.checked);
        return !asked.length || asked.some((box) => has.includes(box.value));
      }) && (!more.length || more.some((term) => name === term || labels.split(" ").includes(term)))
        && flat(q.value).split(/\s+/).every((word) => searched.get(it).includes(word));
    };
    const parts = document.createElement("div");
    list.append(parts);
    const byName = (a, b) => a.querySelector("h3").textContent.localeCompare(b.querySelector("h3").textContent);
    const byDate = (a, b) => (b.dataset.when ?? "").localeCompare(a.dataset.when ?? "");
    /** Another order than the page's own: a part for each level or kind, or one for all. A few that were found stand together, with no headings, and still in the order that was asked for. */
    const arranged = (few) => {
      const inOrder = { name: byName, updated: byDate }[group.value];
      if (few) return [["", inOrder ? [...all].sort(inOrder) : all]];
      const rest = (its) => [...its, ["More labs", all.filter((it) => !its.some(([, some]) => some.includes(it)))]]; // what has no level or kind yet
      if (group.value === "level") return rest(Object.entries(words.levels).map(([value, title]) => [title, all.filter((it) => it.dataset.level === value)]));
      const first = ["webxr", "game", "sandbox", "research", "utility", "educational"]; // a lab with several stands under what sets it apart
      if (group.value === "kind") return rest(Object.entries(words.tags).map(([value, title]) => [title, all.filter((it) => first.find((t) => it.dataset.tags.split(" ").includes(t)) === value)]));
      return [[group.value === "updated" ? "Last updated" : "All labs", [...all].sort(inOrder)]];
    };
    let stands = "area";
    const arrange = (few) => {
      const next = few ? `few ${group.value}` : group.value;
      if (next === stands) return;
      stands = next;
      parts.replaceChildren();
      for (const [section, its] of home) {
        section.hidden = stands !== "area";
        if (stands === "area") section.querySelector(".grid").append(...its);
      }
      if (stands === "area") return;
      for (const [title, its] of arranged(few)) {
        if (!its.length) continue;
        const section = document.createElement("section");
        const heading = document.createElement("h2");
        heading.textContent = title;
        heading.hidden = !title;
        const grid = Object.assign(document.createElement("ul"), { className: "grid" });
        grid.append(...its);
        section.append(heading, grid);
        parts.append(section);
      }
    };
    const draw = () => {
      const narrowed = q.value.trim() || boxes.some((it) => it.checked) || more.length;
      let n = 0;
      for (const it of all) n += !(it.hidden = !fits(it));
      arrange(narrowed && n < 13);
      list.dataset.show = show.value;
      list.dataset.by = group.value; // the dates show with the order that goes by them
      for (const section of stands === "area" ? home.keys() : parts.children) section.hidden = !section.querySelector("[data-name]:not([hidden])");
      found.hidden = !narrowed;
      if (narrowed) {
        const again = Object.assign(document.createElement("button"), { type: "button", textContent: "Show all labs" });
        again.addEventListener("click", () => { q.value = ""; ask([]); changed(); q.focus(); });
        const labs = `${n} ${n === 1 ? "lab" : "labs"}`;
        found.replaceChildren(!n ? "No lab fits. " : more.length ? `This link shows a chosen set of ${labs}, out of ${all.length}. ` : `${labs} `, again);
      }
      form.dispatchEvent(new CustomEvent("drawn", { detail: { labs: n, more: more.length } }));
    };
    const changed = () => {
      draw();
      const url = new URL(location.href);
      const filter = [...boxes.filter((it) => it.checked).map((it) => it.value), ...more].join(",");
      for (const [name, value] of [["q", q.value.trim()], ["filter", filter], ["group", group.value === "area" ? "" : group.value], ["show", show.value === "medium" ? "" : show.value]]) {
        if (value) url.searchParams.set(name, value);
        else url.searchParams.delete(name);
      }
      if (OLD[url.hash.slice(1)]) url.hash = "";
      history.replaceState(history.state, "", url.href.replaceAll("%2C", ","));
      try { localStorage.setItem(KEEP, JSON.stringify({ group: group.value, show: show.value })); } catch { /* no storage here, so it lasts for this page */ }
    };
    form.addEventListener("submit", (e) => e.preventDefault());
    form.addEventListener("input", ({ target }) => target.name !== "look" && changed()); // the style of the page is no part of the list, and dressed() sees to it
    form.addEventListener("cleared", () => { more = []; changed(); });
    form.hidden = false;
    draw();
  }
}
