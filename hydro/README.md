# Gas collisions: SPH runs and replay

The gas panel replays three encounters computed offline by `sph.cpp`, a Newtonian smoothed-particle
hydrodynamics (SPH) code written for this demo. Nothing is simulated in the browser: it interpolates saved
particle worldlines, projects them and, if asked, applies light-travel time and a photosphere estimate.
`RUNS.md` lists the exact commands.

## Method (`sph.cpp`)

| Part | Choice | Why |
|---|---|---|
| Kernel | Wendland C2, support 2h | Stable against pairing at ~90 neighbours (Dehnen & Aly 2012) |
| Smoothing length | h = 1.4 (m/ρ)^{1/3}, solved together with ρ by Newton iteration | Resolution follows the gas; about 92 neighbours everywhere |
| Hydro force | grad-h (Ω) terms (Price 2012) | Derived from the discrete Lagrangian, so energy and momentum are conserved by the hydro part |
| Shocks | Monaghan (1997) signal-velocity viscosity, α = 1, Balsara (1995) switch | The switch turns viscosity off in pure shear, so spun-up gas is not braked artificially |
| Contacts | Price (2008) conductivity with v_sig = \|v_ij · r̂_ij\| | Smooths thermal-energy jumps but vanishes in hydrostatic equilibrium |
| Gravity | Barnes–Hut octree, monopole + quadrupole, θ = 0.5, fixed Plummer softening (half the central h of the star) | O(N log N) instead of the old O(N²) pair sum |
| Time step | Kick–drift–kick leapfrog, global dt = min(0.3 h/v_sig, 0.25 √(h/\|a\|)) | Courant-limited everywhere, including in shocks |
| Stars | Lattice stretched to the Lane–Emden m(r), relaxed 10 t_dyn with damping at fixed per-particle entropy A(m) = P/ρ^γ | Fixing A(m) keeps an n = 3 star stable; relaxing with P = Kρ^{4/3} is neutrally stable and drifts (it did, by a factor 2 in central density) |

Units: G = 1; star A has M = R = 1 and t_dyn = √(R³/GM) (26.5 min for the Sun). The gas is ideal and monatomic
(γ = 5/3), with no nuclear burning, radiative cooling, magnetic fields or relativistic gravity. Ejecta counts use
kinetic plus gravitational energy only.

## Verification

`tests/hydro_checks.py` runs in CI at reduced size. Full-size results (`python3 -I tests/hydro_checks.py ./sph out`):

| Problem | Reference | Result |
|---|---|---|
| Sod shock tube, γ = 1.4, t = 0.2, 3-D periodic lattice, Δx = 1/64 | Exact Riemann solution (Toro 2009) | L1 error / jump: ρ 1.6 %, v 4.2 %, P 2.0 % |
| Sedov–Taylor blast, γ = 5/3, E = 1, 48³ particles, t = 0.05 | R = 1.15167 (E t²/ρ)^{1/5} = 0.347 | density peak at 0.338 (−2.9 %); peak ρ 2.35 against the strong-shock 4 (SPH spreads the shell) |
| n = 1.5 polytrope, 8 000 particles | Lane–Emden ρ(r) | within 6.3 % inside 0.7 R; 3 t_dyn hold: r₉₀ drift 0.19 %, energy drift 1×10⁻⁵ |

Central-density error of the relaxed stars against Lane–Emden falls with resolution: 10 % (3 000), 6.3 %
(8 000), 4 % (20 000), 2.8 % (40 000 particles), as expected from kernel smoothing and softening at the centre.
The n = 3 star (20 000) is within 5 % inside 0.3 R; its outer 3 % of the mass has only a few hundred particles
and is too dense there by a factor of 2 or more. Undamped 2–3 t_dyn holds of all four production stars change
r₉₀ and the peak density by less than 0.4 %.

## Shipped encounters

| Encounter | Particles | Orbit | Steps, energy error | Outcome (bound gas: kinetic + potential < 0) |
|---|---|---|---|---|
| Head-on | 2 × 40 000, n = 1.5 | 3.2 R apart, closing at 0.6 √(GM/R), to t = 12.8 | 3 287, 1.3 × 10⁻⁴ | one non-rotating remnant; 3.1 % unbound, mostly along the collision axis; inner 10 % of the mass half from each star, drawn from their own cores (mean initial m(r)/M 0.09, as for no mixing) |
| Grazing, equal | 2 × 20 000, n = 1.5 | parabolic, periastron 0.5 R, to t = 40 | 6 216, 6.8 × 10⁻⁵ | first pass at t ≈ 3 leaves them bound and swollen; merge at t ≈ 13; 2.3 % unbound; outer equator rotates at ~0.8 of the Keplerian rate; inner 10 % half from each star but with mean initial m(r)/M 0.29 (core and mantle shuffled) |
| n = 3 meets n = 1.5 | 20 000 (M = R = 1, n = 3) + 12 000 (0.6 M, 0.6 R, n = 1.5) | parabolic, periastron 0.4 R, stopped at t = 20 (planned 40) once merged | 7 641, 1.3 × 10⁻⁴ | small star torn up on its second approach (t ≈ 6–8); 1.1 % unbound, almost all from the n = 3 star; inner 10 % entirely the n = 3 core (low-entropy gas stays at the centre); outer equator ~0.8 Keplerian |

Linear-momentum error (tree gravity is not exactly antisymmetric) stays below 3 × 10⁻⁴ in all runs; the
initial momentum is zero. Remnant numbers come from `tools/remnant.py` on the final full checkpoint.

Head-on convergence (same set-up at three resolutions; diagnostics at t = 12.8):

| Particles per star | 4 000 | 10 000 | 40 000 |
|---|---|---|---|
| Unbound fraction | 2.1 % | 2.7 % | 3.1 % |
| Remnant r₉₀ | 1.82 | 1.79 | 1.89 |
| Remnant central density (top 1 %) | 1.60 | 1.72 | 1.87 |

The ejecta mass rises with resolution and is not converged: the thin outer layers that are thrown off are
resolved by only a few hundred particles. r₉₀ changes because the remnant is still pulsating and t = 12.8
catches it at different phases. Treat ejecta masses as good to a factor of about 1.5, the qualitative outcome
(merger, ejecta direction, where each star's gas ends up) as robust.

## Replay format (version 2)

`tools/pack_replay.py` keeps a frame only where cubic Hermite interpolation between kept frames would misplace
the 99th-percentile particle by more than 0.1 smoothing length (or after 1 t_dyn), so frames are dense during
contact and sparse during ballistic phases. Each frame stores x, v, ln h and ln u as 16-bit values in a per-frame
box. The browser draws a fixed random subsample of 16 384 particles; each carries the mass of N/16 384 solver
particles and is drawn with h scaled by (N/16 384)^{1/3}, which conserves the projected mass.

## Light-travel time

A distant observer along n̂ receives at arrival time T the light that left each particle at t_e with
t_e − n̂·x(t_e)/c = T. Because g(t) = t − n̂·x(t)/c − T is increasing whenever |v| < c, Newton's method on the
Hermite worldline converges to the unique root (residual ~10⁻¹⁵). `hydro/optics.test.mjs` checks the solver
against the closed form for straight worldlines and against SRKit's `Worldline.send` for curved ones (agreement
5 × 10⁻⁵, the size of the finite-distance term the oracle includes). The physical c is 686 √(GM/R) for the
Sun, which makes the effect invisible; the slider goes down to 1.25 × the fastest gas speed for illustration.

## Photosphere estimate and light curve

Each particle is treated as an optically thick parcel whose own outer column sets the depth of its centre,
τ_i = κ ρ_i h_i, and the grey Eddington relation T⁴ = ¾ T_eff⁴ (τ + ⅔) gives T_eff,i⁴ = (4/3) T_i⁴ / (τ_i + ⅔).
The image is the formal front-to-back sum F = Σ σT_eff,i⁴ e^{−τ_front}(1 − e^{−Δτ_i}), with κ = 0.34 cm²/g
(electron scattering only, so T_eff is an upper bound for real envelopes), μ = 0.62 and solar units for star A.
The light curve is 4 Σ F A over the image (isotropic equivalent). This is an estimate: the photosphere sits at
the outermost resolved gas, which ends at the kernel support (2h), and there is no cooling, so it is resolution
dependent and dominated by the hottest surface particles. A test checks it against 4πR²σT_eff⁴ for a uniform
ball (agreement 4 %).
