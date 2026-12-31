// The menu behind the circle, on every page: colours as the device has them, light or dark, and the style, Modern or Academic. dressed() in parts.mjs has the script that dresses the page,
// and hears of a choice here by the event "change". A workbench with settings of its own for these gives `window.viewChoices`, with get(name) and set(name, value).
// A lab whose graphics can be set gives `window.labGraphics`, and the menu then has a row for that too: `levels`, of which "auto" is one, get() for the one that was chosen, now() for
// the one that it is drawn on, set(level), and on(f), which calls f when any of this changes. The lab keeps the choice. why(), if it has that, says in a sentence why no level would help
// just now, or gives "". It is asked when the menu opens, which then has that sentence in place of the levels.
{
  const ROWS = [["colours", "Colours", [["system", "System"], ["light", "Light"], ["dark", "Dark"]]], ["look", "Style", [["modern", "Modern"], ["academic", "Academic"]]]];
  const root = document.documentElement;
  const says = () => (window.labGraphics ? "View: colours, style and graphics" : "View: colours and style");
  let menu = null, button = null;
  const GRAPHICS = { auto: "Automatic", lowest: "Lowest", low: "Low", medium: "Medium", high: "High" };
  const now = (name) => name === "graphics" ? window.labGraphics.get() : window.viewChoices?.get(name) ?? (name === "look" ? root.dataset.look : root.dataset.colours);
  // Under the circle, or over it where there is no room below. The menu is a child of the page itself, since a bar may cut off what stands out of it.
  const place = () => {
    const at = button.getBoundingClientRect(), high = menu.offsetHeight + 6;
    menu.style.top = `${at.bottom + high > innerHeight && at.top > high ? at.top - high : at.bottom + 6}px`;
    menu.style.right = `${Math.max(8, root.clientWidth - at.right)}px`;
  };
  const row = ([name, words, all]) => `<div class="row" data-row="${name}" role="radiogroup" aria-label="${words}"><span class="which">${words}</span><div class="its">${
    all.map(([value, its]) => `<label><input type="radio" name="${name}" value="${value}"><span>${its}</span></label>`).join("")}</div></div>`;
  // The lab comes after the page, so its row is made when the menu first opens with the lab there, never in an open one.
  const graphics = () => {
    const lab = window.labGraphics;
    if (!lab || menu.querySelector(".level")) return;
    menu.insertAdjacentHTML("beforeend", `${row(["graphics", "Graphics", lab.levels.map((it) => [it, GRAPHICS[it] ?? it])])}<p class="level" id="view-level" role="status"></p>`);
    const its = menu.querySelector('[data-row="graphics"]');
    its.setAttribute("aria-describedby", "view-level");
    let why = "";
    // Whether there are levels is settled when the menu opens. While it is open nothing in it comes, goes or moves, or a press could land beside what it was meant for.
    const tell = (opens) => {
      check(); // the choice may come from another tab while the menu is open
      if (opens === true) {
        its.hidden = Boolean(why = lab.why?.() ?? "");
        menu.classList.toggle("levels", !its.hidden); // the widest row, which a phone needs its own layout for
      }
      menu.querySelector(".level").textContent = why || (lab.get() === "auto" ? `Drawn on ${(GRAPHICS[lab.now()] ?? lab.now()).toLowerCase()} now, by how fast this computer is.` : "For every lab, until you choose another.");
    };
    lab.on(() => tell());
    menu.tell = tell;
  };
  const check = () => { for (const it of menu.querySelectorAll("input")) it.checked = it.value === now(it.name); };
  const show = (on) => {
    if (on) graphics();
    menu.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
    if (!on) return;
    check();
    menu.tell?.(true);
    place();
  };
  const make = () => {
    menu = Object.assign(document.createElement("div"), { className: "view", hidden: true });
    menu.setAttribute("role", "group");
    menu.setAttribute("aria-label", "View");
    menu.innerHTML = ROWS.map(row).join("");
    menu.addEventListener("change", ({ target: { name, value } }) => (name === "graphics" ? window.labGraphics.set(value) : window.viewChoices?.set(name, value)));
    document.body.append(menu);
    for (const type of ["scroll", "resize"]) addEventListener(type, () => { if (!menu.hidden) place(); }, { passive: true });
  };
  document.addEventListener("click", (e) => {
    const its = e.target.closest?.(".look");
    if (!its) {
      if (menu && !menu.hidden && !menu.contains(e.target)) show(false);
      return;
    }
    e.stopPropagation(); // a workbench has another use for its own circle
    button = its;
    if (!menu) make();
    const open = menu.hidden;
    show(open);
    if (open && !e.detail) menu.querySelector(":checked")?.focus(); // opened from the keyboard
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !menu || menu.hidden) return;
    e.preventDefault();
    show(false);
    button.focus();
  });
  document.addEventListener("focusin", ({ target }) => { if (menu && !menu.hidden && target !== button && !menu.contains(target)) show(false); });
  const name = () => {
    for (const it of document.querySelectorAll(".look")) {
      it.title = says();
      it.setAttribute("aria-label", says());
      if (!it.hasAttribute("aria-expanded")) it.setAttribute("aria-expanded", "false");
    }
  };
  // The lab may come only now, and a menu that is open then stays as it is: its row comes when the menu next opens.
  addEventListener("lab-ready", name);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", name);
  else name();
}
