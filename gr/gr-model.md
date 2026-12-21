# Strong-field control

The demo shows three rings of test emitters on stable circular Schwarzschild geodesics around a non-spinning black hole. The view on the left is a schematic orthographic readout of areal coordinates. The observed view uses the primary and first opposite-side image, for a static observer at r=45 GM/c². Centre black shapes denote the schematic horizon at r=2 GM/c² and the observed critical shadow, respectively. With **Redshift and beaming** on (the default), each image is coloured as a blackbody at g × 6500 K and its brightness scales as g⁴, where g = ν_obs/ν_emit combines gravitational redshift and the Doppler shift of the orbit (below). No absorption, luminosity normalisation, unresolved images or time-dependent gravity is modelled. Point sizes and the secondary-image fade are illustrative. The exact spacetime is stationary; this is not a collision, and the emitters do not source gravity.

## Ray calculation

In units G=c=M=1, conserve b=L/E and integrate along each radial segment:
- dφ/dr = b/(r² √D), with D=1−b²(1−2/r)/r².
- dt/dr = 1/((1−2/r) √D).
- For a turning ray, b=r_p/√(1−2/r_p). Add both radial segments, and invert angular sweep for the required endpoints. The direct ray takes separation θ; the first opposite-side ray takes 2π−θ.
- A local static observer sees sin(α)=b√(1−2/r_o)/r_o. The displayed plane uses a scaled tan(α).
- Solve t_emit + Δt(t_emit)=t_arrive separately per image. A constant radial calibration flight time is removed from the arrival slider; it is *not* removed from the difference between orders. Times are Schwarzschild coordinate times in GM/c³, not observer proper times.

The browser uses a small precomputed quadrature/interpolation table for each orbit. Implementation is independent JS, but uses the same conventions as GRKit's Rust `grkit-schwarzschild::Schwarzschild::image`. It does not import or claim validation against a GRKit binary. `node gr.test.mjs` checks numerical flight times and impact parameters against 33 independent SciPy adaptive quadrature/root-solve references, tests radial travel time, and checks that the same arrival event has different emission times for its two images. To reproduce the fixture, `python3 gr-oracle.py > gr-oracle.json`.

## Redshift and beaming

For a static observer at r_o and an emitter on a circular geodesic at r with Ω = r^{-3/2} about its orbit normal,
g = u^t_obs / (u^t_emit (1 − Ω λ)), with u^t_obs = 1/√(1 − 2/r_o), u^t_emit = 1/√(1 − 3/r) and λ = L_z/E the photon's
angular momentum about the orbit normal. The photon moves in the plane of the hole, emitter and observer, so
λ = ± b (n̂_photon · n̂_orbit), positive for the direct image when the emitter moves towards the observer and with the
opposite sign for the image that goes round the other side. Bolometric surface brightness scales as g⁴ because
I_ν/ν³ is invariant along the ray.

`gr.test.mjs` checks g against GRKit's `grkit-render::shift::g_stationary` with `keplerian(0, r)` and
`Stationary::static_at(r = 45)` (GRKit claude/dev 4638e9c, generator `g_oracle.rs`, output `g-oracle.json`): 105
pairs agree to 6 × 10⁻¹⁶ relative. The sign of λ is checked on an edge-on orbit by hand.

## Merger integration seam

The demo's UI consumes a provider with makeGR() returning `frame(t, observed)`; that provider can be replaced without changing controls. A merger provider must identify the simulation/run, coordinate chart and units, and supply 3+1 slices (lapse, shift, spatial metric, plus grid topology and times) with a time interpolator. Specify the observer worldline/tetrad and emitting fluid variables separately. Integrate past-directed null geodesics across those time slices and accumulate emissivity/opacity only if the dataset supports that transfer. Use metric provenance rather than offering synthetic interpolations or superposed single-body solutions as exact GR. First validate the general marcher on this analytic Schwarzschild control. No numerical merger dataset ships here.
