---
date: 2026-12-31
status: settled
---
The lab and the merger page wear the shared pages of the Physics Kits, taken whole from TonyXTYan.github.io (`labs-shared`, commit in `tools/pages/pin.json`).

- `tools/site.mjs` puts the bar, the looks and the row of kits into both pages at build time. The sources hold only the places for them.
- The pictures stay dark in every style. Their colour scales start at black where there is no gas, and the merger's sky is black: a light background would change what they say. The scales, the light curve and everything round them follow the page.
- The merger's bar goes back to the lab, and the lab's bar goes to the Physics Kits. The repo is no kit, so it is not in the row of kits itself.
- A link holds the settings that differ from the usual ones. `?srkit=1` and the merger's `?scene=` work as before.
- S and F are the renderer's own keys on the merger page, so the button there that hides the controls names Shift H.
- Not changed: the solver, the replays, the optics, the Schwarzschild control, the tracer toy and their oracles.
