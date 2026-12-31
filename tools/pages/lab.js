// What the bar over a lab does: copy a link to it as it stands, hide its settings, and full screen. The page's own script sends "lab-ready" once
// the lab is there, with `link()`, which writes its settings as they stand in an address.
// A workbench, which over() in parts.mjs gives this bar, keeps its own ways: it sends `url()`, the whole address, `side()`, which hides or shows its panel and
// leaves data-panel="hidden" on the root of the page while it is hidden, and in `keys` those of S and F that it hears itself.
{
  const [link, side, full] = ["link", "side", "full"].map((name) => document.querySelector(`.labbar .${name}`));
  const told = document.querySelector(".labbar .told");
  const section = document.querySelector(".demo");
  let settings = () => "";
  let why = () => ""; // the words for a state that no link can hold, a drawing by hand say
  let bench = null;
  let quiet = 0;
  const say = (words) => {
    told.textContent = words;
    clearTimeout(quiet);
    quiet = setTimeout(() => (told.textContent = ""), 4000);
  };
  const label = (button, words) => { button.title = words; button.setAttribute("aria-label", words); };
  const isBare = () => (bench ? document.documentElement.dataset.panel === "hidden" : section.classList.contains("bare"));
  const tell = () => {
    side.setAttribute("aria-pressed", String(isBare()));
    label(side, isBare() ? "Show the settings (S)" : "Hide the settings (S)");
  };
  const bare = (on) => {
    if (bench) return bench.side();
    section.classList.toggle("bare", on);
    tell();
    dispatchEvent(new Event("resize"));
  };
  const isFull = () => Boolean(document.fullscreenElement);
  const fill = async () => {
    try {
      if (isFull()) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { say("This browser keeps its bars"); }
  };
  link.addEventListener("click", async () => {
    if (why()) return say(why());
    const query = [settings(), isBare() ? "panel=off" : ""].filter(Boolean).join("&");
    const url = bench ? String(bench.url()) : `${location.origin}${location.pathname}${query ? `?${query}` : ""}`;
    try {
      await navigator.clipboard.writeText(url);
      say("Link copied");
    } catch {
      history.replaceState(history.state, "", url);
      dispatchEvent(new Event("lab-linked")); // so that the page takes it away again once a setting changes
      say("The link is in the address bar");
    }
  });
  side.addEventListener("click", () => bare(!isBare()));
  full.addEventListener("click", fill);
  const heard = (key) => Boolean(bench?.keys?.includes(key));
  const filled = () => {
    full.setAttribute("aria-pressed", String(isFull()));
    label(full, `${isFull() ? "Leave full screen" : "Full screen"}${heard("f") ? "" : " (F)"}`);
  };
  document.addEventListener("fullscreenchange", filled);
  // S and F count only once the lab is there, and only while the focus is in the lab or in its bar: somebody who speaks to the computer types letters without meaning a key.
  // No key is taken from a lab that uses it, or from somebody who is typing.
  addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.("input:not([type=range], [type=checkbox], [type=radio]), textarea, select, dialog, [contenteditable]")) return;
    const here = Boolean(e.target.closest?.(bench ? "main, #lab-bar" : ".demo, .labbar"));
    if ((e.key === "s" || e.key === "S") && here && !heard("s") && !side.hidden) bare(!isBare());
    else if ((e.key === "f" || e.key === "F") && here && !heard("f") && !full.hidden) fill();
    else if (e.key === "Escape" && !bench && isBare() && !isFull()) bare(false);
  });
  // What only this lab has stands in the bar, and under it where the bar is too narrow for it.
  const bar = document.querySelector(".labbar");
  const own = globalThis.ResizeObserver && document.querySelector(".labbar .own");
  const fit = () => {
    if (own.contains(document.activeElement) && own.parentElement !== bar) return; // not from under somebody's fingers
    link.before(own);
    if (bar.scrollWidth > bar.clientWidth) bar.after(own);
  };
  if (own) {
    let wide = 0;
    new ResizeObserver(() => { if (wide !== (wide = bar.clientWidth)) fit(); }).observe(bar);
  }
  addEventListener("lab-ready", ({ detail }) => {
    if (detail.url) {
      bench = detail;
      new MutationObserver(tell).observe(document.documentElement, { attributes: true, attributeFilter: ["data-panel"] });
      tell();
      filled();
    } else settings = detail.link;
    why = detail.why ?? why;
    link.hidden = side.hidden = false;
    full.hidden = !document.fullscreenEnabled;
    if (own) fit();
    if (!bench && new URLSearchParams(location.search).get("panel") === "off") bare(true);
  });
}
