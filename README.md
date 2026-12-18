# Stellar Collision Lab

A standalone experiment. None of its files modifies First Person, SRKit or GRKit.

## Run
```sh
python3 -m http.server 8000
node --test sr/sr-test.mjs gr/*.test.mjs metric/*.test.mjs
node bench.mjs
```
Open http://localhost:8000. The benchmark measures CPU work for the model, not browser FPS. The web demo starts paused. Its two panels use the same display time and spatial scale, but show different events: a coordinate snapshot on the left, received light on the right. A constant reference flight time is subtracted so the timelines line up. Open the model controls to set the encounter offset, approach speed, mass ratio or illustrative light speed for ordinary stars; for the Schwarzschild control, set orbit inclination, inner orbital radius, or switch the secondary image on or off. Apply rebuilds both panels at the current point in the sequence. Reset restores that model's original settings.

### Ordinary stars: gas collision
The default scene is a reproducible **head-on, equal-mass Newtonian fluid calculation**, not two animated spheres. The gas evolves with self-gravity, pressure and dissipation that converts converging flow into internal energy. The browser replays 81 saved snapshots showing projected mass density and mass-weighted specific internal energy at the same simulation time. Neither pane is a prediction of visible light. Tune the display contrast or tint gas by its original star; the physical input is fixed for this saved run.

`c++ -O3 -std=c++17 hydro/solver.cpp -o /tmp/stellar-sph && /tmp/stellar-sph /tmp/stellar-sph-output` regenerates the baseline. See `hydro/` for inputs implied by the solver and diagnostics. `python3 tests/check-hydro-replay.py` independently checks the shipped bytes and density connectivity; that spatial check is not a gravitational binding test. This is a low-resolution ideal-gas demonstration, not a reproduction of an off-axis stellar evolution calculation.

### Tracers: fast SR optics
Opaque photospheres provide a visible stellar surface; their displayed radii and textures are illustrative, not computed hydrodynamic densities. Behind the surfaces are faint trails from a pressureless Newtonian tidal-tracer model, with a fixed observer and the flat light-cone condition on piecewise linear worldlines. This is not a fluid merger: no pressure, shocks, opacities or physical stellar time scale. The optical speed is deliberately scaled down so the timing shift is legible. The default browser build is standalone. Add `?srkit=1` to use the pinned public MIT SRKit WASM bundle for the arrival cache. The default is faster for this fixed-observer case. The SRKit path and direct JS path produced identical sampled scenes; both use the same retarded drawing kernel. Third-party license, source and exact hashes are documented under `sr/`.

For a physically motivated ordinary-star next step, supply a single off-axis hydrodynamic run (SPH or an Eulerian solver). Cache particle worldlines and emission proxies, validate mass/momentum conservation and convergence, and replace pressureless tracers without changing the observer interface. [Example stellar-collision hydrodynamics](https://arxiv.org/abs/0904.0997).

### Compact objects: strong-field control
A stationary Schwarzschild exterior with orbiting test emitters. The optical panel includes two image orders and gravitational flight time in this fixed geometry. The emitting rings are illustrative, not hydrodynamics; this is a validation/control scene, not a binary merger. Standalone numerical implementation; no GRKit runtime is bundled.

`metric/null-ray.mjs` is a separate offline adapter: the Hamiltonian is `H = g^{μν}(t,x) p_μ p_ν / 2` and the sampler must provide the inverse metric and its four first derivatives in one known chart. Unlike the remnant, the adapter advances time along the ray and doesn't assume conserved coordinate energy. Its analytic time-dependent FLRW test checks trajectory, redshift and preservation of the null constraint. It is a fixed-step verification kernel, not a production AMR ray tracer; it does not load numerical-relativity data or model emission, absorption or scattering.

The [Einstein Toolkit GW150914 example](https://www.einsteintoolkit.org/gallery/bbh/index.html) distinguishes a lightweight diagnostic/subset release from the full multi-terabyte spacetime output. The [SXS BBH 3995 release](https://data.caltech.edu/records/3y7j6-01w96) lists horizons and waveforms; those can show a coordinate history or strain but cannot substitute for a 4D metric along the rays. For neutron stars, also require time-matched fluid emissivity/opacity or a clearly labelled illumination model. The next GR milestone is one short replay backed by contiguous metric snapshots with documented interpolation, not live GR hydrodynamics or superposed Schwarzschild metrics.
