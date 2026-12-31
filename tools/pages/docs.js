// What the pages do beyond being read: buttons to copy a block of code and to choose its language, and a list of pages that starts
// closed on a narrow screen. Without this script everything shows, one thing under another.

const store = {
  get() { try { return localStorage.getItem("qmkit-docs-language"); } catch { return null; } },
  set(v) { try { localStorage.setItem("qmkit-docs-language", v); } catch { /* it then lasts for this page only */ } },
};

for (const pre of document.querySelectorAll("pre")) {
  const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Copy" });
  button.addEventListener("click", async () => {
    let said = "Copied";
    try { await navigator.clipboard.writeText(pre.querySelector("code").textContent); } catch { said = "Select it and copy"; }
    button.textContent = said;
    setTimeout(() => { button.textContent = "Copy"; }, 1500);
  });
  pre.append(button);
}

const choices = [];
function choose(lang) {
  for (const { lang: its, tab, pre, langs } of choices) {
    if (!langs.includes(lang)) continue;
    const on = its === lang;
    pre.hidden = !on;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
  }
}
for (const [i, box] of [...document.querySelectorAll(".tabs")].entries()) {
  const blocks = [...box.querySelectorAll("pre")];
  const langs = blocks.map((pre) => pre.dataset.lang);
  const list = document.createElement("div");
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Language");
  blocks.forEach((pre, j) => {
    const tab = Object.assign(document.createElement("button"), { type: "button", textContent: langs[j], id: `tab-${i}-${j}` });
    tab.setAttribute("role", "tab");
    pre.id = `code-${i}-${j}`;
    pre.setAttribute("role", "tabpanel");
    pre.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", pre.id);
    tab.addEventListener("click", () => {
      const before = tab.getBoundingClientRect().top;
      choose(langs[j]);
      store.set(langs[j]);
      scrollBy(0, tab.getBoundingClientRect().top - before); // blocks further up may have changed their height
    });
    list.append(tab);
    choices.push({ lang: langs[j], tab, pre, langs });
  });
  list.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const tabs = [...list.children];
    const to = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
    to.focus();
    to.click();
  });
  box.prepend(list);
  choose(langs[0]);
}
const last = store.get();
if (last) choose(last);

const menu = document.querySelector(".menu");
const wide = matchMedia("(min-width: 861px)");
const fit = () => { menu.open = wide.matches; };
wide.addEventListener("change", fit);
fit();

// A lab that is on a page starts when the reader opens it, and stops when it is closed again.
for (const trial of document.querySelectorAll(".trial details")) {
  trial.addEventListener("toggle", () => {
    if (trial.open) trial.append(trial.querySelector("template").content.cloneNode(true));
    else trial.querySelector("iframe")?.remove();
  });
}
