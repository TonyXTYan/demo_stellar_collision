// The panel with the filters of a list: opens and closes it, says how many filters are on, and clears them. The list's own script goes by the form's "input" and
// "cleared", and answers with "drawn": how many labs are shown, and how many filters are on that the panel doesn't have, as a course that a link asked for.
{
  const form = document.querySelector(".find");
  const panel = form?.querySelector(".filters");
  if (panel) {
    const open = form.querySelector(".open");
    const [n, clear, shut] = [open.querySelector("b"), panel.querySelector(".clear"), panel.querySelector(".shut")];
    const show = (on, moves = false) => {
      panel.hidden = !on;
      open.setAttribute("aria-expanded", String(on));
      if (!on) return;
      const room = () => innerHeight - open.getBoundingClientRect().bottom - 16;
      if (moves && panel.scrollHeight > room()) (form.closest(".head") ?? form).scrollIntoView({ block: "start" }); // on a phone, the row goes to the top to make room
      panel.style.setProperty("--room", `${Math.max(220, room())}px`); // and the panel scrolls by itself where a window is too low for it
    };
    open.addEventListener("click", () => show(panel.hidden, true));
    shut.addEventListener("click", () => { show(false); open.focus(); });
    clear.addEventListener("click", () => {
      for (const it of panel.querySelectorAll("[type=checkbox]")) it.checked = false;
      form.dispatchEvent(new Event("cleared"));
    });
    addEventListener("pointerdown", ({ target }) => { if (!panel.hidden && !panel.contains(target) && !open.contains(target)) show(false); });
    form.addEventListener("focusout", ({ relatedTarget }) => { if (relatedTarget && !form.contains(relatedTarget)) show(false); });
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || panel.hidden) return;
      e.preventDefault();
      show(false);
      open.focus();
    });
    addEventListener("resize", () => { if (!panel.hidden) show(true); });
    form.addEventListener("drawn", ({ detail: { labs, more = 0 } }) => {
      const on = panel.querySelectorAll("[type=checkbox]:checked").length + more;
      n.textContent = on;
      n.hidden = clear.disabled = !on;
      open.classList.toggle("on", on > 0);
      open.setAttribute("aria-label", `${open.querySelector("span").textContent}${on ? `, ${on} on` : ""}`);
      shut.textContent = `Show ${labs === 1 ? "1 lab" : `${labs} labs`}`;
    });
  }
}
