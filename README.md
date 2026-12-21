# Stellar Collision Lab

A standalone experiment. None of its files modifies First Person, SRKit or GRKit.

## Run
```sh
sh build.sh && python3 -m http.server -d dist 8000
```
Open http://localhost:8000. Tests and the solver build are in `AGENTS.md`; CI runs them on every push.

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
