# AGENTS.md

Stellar collision: a static web lab (GitHub Pages from `main`) of stellar encounters, with an offline SPH
solver whose output the page replays. British English in prose and comments. Visitors read "lab", not "demo". Settled decisions go to
`.ai/memory/results/` (dated, with a status line); superseded ones move to `.ai/memory/deprecated/`, never deleted.

**Moved.** Since 31 December 2026 the lab lives in TonyXTYan/GRKit, `labs/stellar/`. Change it there. This repository publishes only pages that lead on to
it: `tools/forward.mjs`, held by `tests/forward.test.mjs`. The rest is kept as it stood.

## Layout
- `hydro/sph.cpp` — Newtonian SPH (grad-h, Wendland C2, Balsara-switched viscosity, conductivity, octree gravity,
  KDK leapfrog). Modes: `star`, `collide`, `sod`, `sedov`. Header comment documents the method.
- `tools/pack_replay.py` — packs a run into the web replay format (version 2); `tools/remnant.py` — bound mass,
  spin and mixing from a full checkpoint. `hydro/RUNS.md` lists the exact commands behind the shipped data.
- `hydro/replay.mjs` (decode, Hermite playback), `hydro/optics.mjs` (column projection, light-travel time,
  photosphere estimate), `hydro/gl-columns.mjs` (WebGL2 projection), `hydro-view.mjs` (the gas panel).
- `index.html`, `style.css`, `app.mjs` (the lab), `merger/` (the merger page). Both have `<!-- shared:… -->` places that
  `tools/site.mjs` fills when `build.sh` runs, so look at `dist/`, not at the files as they stand.
- `tools/pages/` — the shared pages of the Physics Kits (bar, looks, type, row of kits), copied whole and pinned by
  `pin.json`. Never edit them here: change them in TonyXTYan.github.io (branch `labs-shared`), then take a new commit with
  `node tools/pages/take.mjs CHECKOUT COMMIT`. This repo is no kit, so `take.mjs --check` stops at `kit.json`; the site test
  checks the pinned files instead.
- `gr/` Schwarzschild control (redshift checked against GRKit), `sr/` tracer toy (SRKit oracle), `metric/`.

## Commands
```sh
g++ -O3 -fopenmp -std=c++17 hydro/sph.cpp -o sph
python3 -I tests/hydro_checks.py ./sph /tmp/checks --quick   # Sod, Sedov, Lane-Emden (full: drop --quick)
python3 -I tests/check_replays.py hydro
SRKIT_BUNDLE=sr/vendor/srkit-0.3.0.js node hydro/optics.test.mjs
node hydro/replay.test.mjs && node gr/gr.test.mjs && node tests/viewer-smoke.mjs
SRKIT_BUNDLE=sr/vendor/srkit-0.3.0.js node sr/sr-test.mjs && node sr/sr-controls-test.mjs && node metric/null-ray.test.mjs
node --test tests/site.test.mjs                             # shared pages, ids, addresses, credits, contrast
sh build.sh && python3 -m http.server -d dist 8000
```
CI (`.github/workflows/tests.yml`) runs all of these; Pages (`pages.yml`) deploys `main` only.
