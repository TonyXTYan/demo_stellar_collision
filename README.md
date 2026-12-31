# Stellar collision

> **This lab has moved to [GRKit](https://github.com/TonyXTYan/GRKit/tree/main/labs/stellar)** (31 December 2026). Work on it goes on there. The old addresses lead to the new ones and keep their settings. What follows is as it stood before the move.

**[Open the lab](https://tonyxtyan.github.io/GRKit/lab/stellar/)**

Explore three stellar encounters, a compact remnant, a tracer model and a black hole merger.

## Run
```sh
sh build.sh && python3 -m http.server -d dist 8000
```
Open http://localhost:8000. Tests and the solver build are in `AGENTS.md`. The three original panels run independently.

The bar, the colours, the two styles (Modern and Academic) and the row of kits are the shared pages of the [Physics Kits](https://tonyxtyan.github.io/PhysicsKits/), kept in `tools/pages/`. The pictures keep a dark background in every style, because their colour scales start at black where there is no gas.

**Copy a link** in the bar gives an address with the settings that differ from the usual ones, such as `?scenario=offaxis&right=photosphere&t=0.4`. `?look=academic` opens a page in the Academic style, and `?srkit=1` is described under the tracer toy.

### Binary merger rendering sandbox

[Open the renderer](https://tonyxtyan.github.io/demo_stellar_collision/merger/) or [fly in GRKit](https://tonyxtyan.github.io/demo_GRKit_first_person/?scene=merger). The merger page provides a cockpit-free rendering view. Scrub the timeline or select Inspiral, Merger or Remnant. Use **I** for field of view, exposure, sampling, frequency shift and a clean PNG export. **Shift H** hides the controls. **H** opens the guide.

Reference playback uses WebGL 2 or WebGPU with precomputed ray maps. Live observers require WebGPU. The visualisation uses an approximate two-hole metric fitted to SXS:BBH:0305 and blends to a Kerr remnant. The phase label estimates the travel time from the centre. The Milky Way panorama is by Axel Mellinger, University of Potsdam, via Stellarium.

The run is [SXS:BBH:0305](https://doi.org/10.5281/zenodo.13182440) (doi 10.5281/zenodo.13182440), by the **SXS Collaboration**, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The data are **modified**: GRKit resampled the run's masses, spins and horizon tracks, and the ray maps this page plays are computed from them. Keep this credit on exported stills and recordings.

The sandbox shares the published GRKit rendering engine. Its own source and controls live in `merger/`. It loads a versioned manifest from the sibling `/demo_GRKit_first_person/merger-runtime.json`, validates the file name and checks the script using SHA-384 subresource integrity. It never loads the cockpit. If the shared renderer is absent, the original panels still work and the sandbox offers the flight link.

For an integrated local check, serve both Pages builds under their project names. From this repository, with access to a neighbouring GRKit first-person checkout, run

```sh
site=$(mktemp -d)
sh build.sh
cp -R dist "$site/demo_stellar_collision"
(cd ../demo_GRKit_first_person && tools/build-site.sh "$site/demo_GRKit_first_person")
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$site"
```

Open http://127.0.0.1:8000/demo_stellar_collision/merger/. In another shell with Chromium and Playwright available, run `node tests/merger-view.cjs`.


### Ordinary stars: gas collisions
The default panel replays **three Newtonian SPH calculations** run offline with `hydro/sph.cpp` (adaptive
smoothing lengths with grad-h terms, octree gravity, Balsara-switched shock viscosity, leapfrog time steps):

- **Head-on:** two identical n = 1.5 polytropes, 40 000 particles each, colliding along their line of centres.
- **Grazing, equal:** the same stars (20 000 particles each) on a parabolic orbit with periastron 0.5 R.
- **n = 3 meets n = 1.5:** a Sun-like n = 3 star (20 000 particles) and a 0.6 M, 0.6 R n = 1.5 star (12 000) on a
  parabolic orbit with periastron 0.4 R.

The browser draws 16 384 of the particles, each with its kernel integrated along the line of sight (WebGL2 at
screen resolution, CPU fallback), and interpolates between saved frames with cubic Hermite splines in position
and velocity. Frames are denser where the motion is not ballistic. The right panel shows gas temperature, a
grey photosphere estimate, which star the gas came from, or its original depth (mixing). **Light-travel time**
applies the finite-c view to every gas particle: each is drawn where it was when the light now arriving left it,
solved per particle on its Hermite worldline and checked against SRKit's `Worldline.send`. The physical light
speed is 686 √(GM/R) for the Sun, so the slider goes down to an illustrative value just above the fastest gas.
The light curve below the panels is the isotropic-equivalent luminosity of the photosphere estimate. Method,
checks and limits are in `hydro/README.md`; the exact runs are in `hydro/RUNS.md`.

### Tracer toy: fast SR optics
Opaque photospheres provide a visible stellar surface; their displayed radii and textures are illustrative, not computed hydrodynamic densities. Behind the surfaces are faint trails from a pressureless Newtonian tidal-tracer model, with a fixed observer and the flat light-cone condition on piecewise linear worldlines. This is not a fluid merger: no pressure, shocks, opacities or physical stellar time scale. The optical speed is deliberately scaled down so the timing shift is legible. The default browser build is standalone. Add `?srkit=1` to use the pinned public MIT SRKit WASM bundle for the arrival cache. The default is faster for this fixed-observer case. The SRKit path and direct JS path produced identical sampled scenes; both use the same retarded drawing kernel. Third-party license, source and exact hashes are documented under `sr/`.

The gas panel now applies the same light-travel-time idea to the SPH particles; this tab stays as the simplest illustration of it.

### Compact objects: strong-field control
A stationary Schwarzschild exterior with orbiting test emitters. The optical panel includes two image orders, gravitational flight time, and (by default) the frequency ratio g of each image as blackbody colour with g⁴ brightness; g agrees with GRKit's redshift code to 6 × 10⁻¹⁶ (`gr/gr-model.md`). The emitting rings are illustrative, not hydrodynamics; this is a validation/control scene, not a binary merger. Standalone numerical implementation; no GRKit runtime is bundled.

`metric/null-ray.mjs` is a separate offline adapter: the Hamiltonian is `H = g^{μν}(t,x) p_μ p_ν / 2` and the sampler must provide the inverse metric and its four first derivatives in one known chart. Unlike the remnant, the adapter advances time along the ray and doesn't assume conserved coordinate energy. Its analytic time-dependent FLRW test checks trajectory, redshift and preservation of the null constraint. It is a fixed-step verification kernel, not a production AMR ray tracer; it does not load numerical-relativity data or model emission, absorption or scattering.

The [Einstein Toolkit GW150914 example](https://www.einsteintoolkit.org/gallery/bbh/index.html) distinguishes a lightweight diagnostic/subset release from the full multi-terabyte spacetime output. The [SXS BBH 3995 release](https://data.caltech.edu/records/3y7j6-01w96) lists horizons and waveforms; those can show a coordinate history or strain but cannot substitute for a 4D metric along the rays. For neutron stars, also require time-matched fluid emissivity/opacity or a clearly labelled illumination model. The next GR milestone is one short replay backed by contiguous metric snapshots with documented interpolation, not live GR hydrodynamics or superposed Schwarzschild metrics.
