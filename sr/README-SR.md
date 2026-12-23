# Ordinary stars: lightweight tidal encounter and SR light cones

This scene does not depend on, modify, or borrow a First Person game scene. The default is a deterministic, optically transparent pressureless tracer toy. The two spherical core potentials are softened Plummer profiles and react gravitationally to each other. Their 1,200 massless 3D tracer particles initially orbit their respective cores, then respond freely to both cores. The cores' internal profiles do not deform, but the tracer envelopes do; no pressure, tracer self-gravity, shocks, opacity, physical emission model, or true post-contact merger is solved. Gas dynamics should be the next independent validation layer if a real ordinary-star collision, rather than a tidal flyby, is wanted.

Kinematics of light use flat spacetime, a stationary off-plane observer, and an intentionally low **illustrative** light speed. There is no weak-field or strong-field lensing in this track. Both panes use the same camera projection and clock; zero delay is measured from the model origin. At an observer tick \(t\), the retarded pane plots worldline events satisfying \(t + D/c = t_e + |\mathbf x(t_e)-\mathbf o|/c\). A monotone typed array of arrival times locates the only segment reaching the observer at that tick. The accepted root is a stable quadratic solution exact within each piecewise-linear worldline segment, up to floating-point precision and the integration timestep. Retarded positions can be later than the simulation-time pane for foreground tracers: reference delay subtraction is not advanced propagation.

The data model is O(tracers × steps) to precompute and O(tracers × log steps) per retarded view; no per-particle pair loop or live integration on the frame path. No frame, canvas, GPU or refresh-rate claim follows from a kernel microbenchmark.

```js
import {makeSR} from "./sr.mjs";
const scene = makeSR();  // fast analytic arrival cache for this stationary receiver
const dotCommands = scene.frame(4.0, true);
```

Optionally load the checked-in public [SRKit](https://github.com/TonyXTYan/SRKit) 0.3.0 browser bundle (or an equivalent build) first and call `makeSR({srkit: globalThis.SRKit})`. The alternate backend builds the same cache with SRKit's WASM `Worldline.coneBatch`; full animated playback still uses the shared fast interpolation/root path. Test using `SRKIT_BUNDLE=vendor/srkit-0.3.0.js node sr-test.mjs`. Without the environment variable the same test skips the external oracle.

## Public SRKit provenance

`vendor/srkit-0.3.0.js` is the unmodified output of `python3 -I tools/build_js.py` in the [public ee0e45f source](https://github.com/TonyXTYan/SRKit/tree/ee0e45f532a4306135fd2500846cc6cc626955c5) (SRKit `claude/dev`, 23 December 2026, still version 0.3.0). It replaces the 880158e build, whose light-time root search could return a wrong time when it ran out of steps. `vendor/SRKIT-LICENSE.txt` is the upstream MIT license. Bundle SHA-256: `e7c01c38b9fe951dd3cccb9ac280b79a21629f965b41b82c1c4e312319343879`; decoded WASM SHA-256: `aeeb2323031edc4a23df86cfcf9bdd6140156a0b383b65ab8ac14c0a9ef4b804`. The demo needs no runtime network calls for either backend.

## Cloud check

Node 24.24, 1,200 tracers, 576 integration steps, 11.1 MB typed cache. Eight repeated constructions: analytic JS median 64.9 ms, public SRKit WASM cache median 119.7 ms. 600 warmed view samples, random seek: simultaneous median 0.040 ms, p95 0.082 ms; retarded median 0.211 ms, p95 0.363 ms. These exclude Canvas and browser refresh. Pairwise 25 rendered point lists with SRKit arrival cache vs JS were bit-for-bit equal. 2,911 sampled segment intersections agreed with the independent SRKit `Worldline.send` to 1.8×10⁻¹⁵ in toy time units; largest null-equation residual 1.8×10⁻¹⁵. This checks the mathematics of the optical fixture, not stellar dynamics or empirical correspondence.
