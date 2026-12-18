# Head-on contact of two gas stars

This is a **qualitative, low-resolution Newtonian fluid experiment**, not an animation of overlapping solids. Each of two identical stars has 256 equal-mass mobile samples of compressible gas. No star centre exerts a force, no pair is stuck together, and there is no merge switch. The recording ends while the common envelope still pulsates; it does not establish its final astrophysical fate.

## Reproduce

From this folder with a C++17 compiler and Python 3:

    c++ -std=c++17 -O3 solver.cpp -o /tmp/stellar-sph
    /tmp/stellar-sph /tmp/stellar-base 256 .008
    /tmp/stellar-sph /tmp/stellar-halfstep 256 .004
    /tmp/stellar-sph /tmp/stellar-refined 384 .008
    python3 check.py /tmp/stellar-base /tmp/stellar-halfstep /tmp/stellar-refined

The baseline, including equilibrium preparation and isolation control, ran in 5.0 s on the build machine (9.6 s and 11.9 s for the other two, run concurrently). These are not browser timings. Each run writes all 81 snapshots, diagnostics and metadata. See **verification.json** for the three-run comparison. The raw binary is little-endian float32, frame then particle then (x,y,z,rho,u); first half progenitor A. The web build may split the binary into smaller files. Snapshots are 0.16 units apart, not the solver timestep.

## Equations and initial data

Set Newton's G, each initial mass and the nominal stellar radius to 1. A time unit is sqrt(R³/GM). Solve the Lane–Emden n=1.5 radial mass profile, sample angular directions by low-discrepancy sequence, and start with P=K ρ^(5/3). Relax one discretized star for ten units under that EOS with damping, reset its velocities, then run the single-star **control** undamped for four units. Place independent copies 3.2 nominal radii apart with equal/opposite speeds 0.30 along their line of centres. No spin or impact offset. Inverted coordinates enforce symmetry, not welding.

In the collision P=(γ−1)ρu, γ=5/3. Density is the mass-weighted sum of 3-D Wendland C2 kernels, W(q)=21/(16πh³)(1−q/2)^4(2q+1) for q=r/h<2. The symmetric pressure force uses Pᵢ/ρᵢ²+Pⱼ/ρⱼ² and matching pressure work. Monaghan-type artificial viscosity (α=1, β=2) acts only on approaching pairs and converts relative kinetic energy to heat. Gravity acts between every pair with Plummer softening 0.48h. Explicit midpoint advances positions, velocities and specific internal energies. Baseline h=0.195. **No collision-time relaxation drag, cooling, wind/ejecta prescriptions, or rigid boundaries.** Shocks are spread across several smoothing lengths. Background: [Price, SPH and dissipative terms](https://arxiv.org/abs/1012.1885); [Dehnen & Aly, Wendland kernels](https://arxiv.org/abs/1204.2471). This is not a reproduction of a particular published or observed collision.

## How we distinguish collision from pass-through

Every 0.8 time units, count connected dense groups (ρ ≥ 25% of instantaneous peak, neighbour links <1.5h, at least 3% of all particles). Independently take full-sample spatial components and prune each iteratively using specific thermal + centre-of-mass kinetic + self-gravitational potential energy. Report the largest surviving component and both progenitor counts. This is a finite-time, threshold-dependent binding test, not a prediction of asymptotic ejecta. The densest eighth of each initial star are permanently tagged: **tagged_core_sep** is the distance between these two sets' mass centroids. Cumulative viscous heating is irreversible work, not the change in internal energy: compression and expansion contribute reversible work too.

| Check | Baseline, 256/star | Half timestep | 384/star |
|---|---:|---:|---:|
| Max single-star 90%-mass radius drift over four units | 0.46% | 0.46% | 0.15% |
| Max single-star peak density drift | 0.18% | 0.18% | 0.38% |
| Max collision energy error / initial absolute energy | 0.0100% | 0.00235% | 0.0124% |
| Final largest bound group, A+B | 256+256 | 256+256 | 384+384 |
| Cumulative viscous heating, code energy units | 0.923 | 0.924 | 0.922 |
| Final 90%-mass radius | 0.946 | 0.956 | 0.934 |
| Final peak density | 1.414 | 1.417 | 1.545 |

There are two dense groups at 0, 0.8 and 1.6 and one at **every sampled time from 2.4 through 12.8** in all three runs. In the baseline the tagged-core separation falls from 3.195 to 0.129. Internal energy rises from 0.912 to 1.653. Maximum total linear/angular momentum magnitudes are 4.86×10⁻¹⁶ and 7.46×10⁻⁷ in code units (zero expected initially). The baseline and refinements agree on contact and common-remnant formation **at this resolution**. The approximately 9% change in final peak density at 384/star shows that interior structure is not converged.

## Limits

The gas is Newtonian and monatomic with no nuclear reactions, radiation transport, relativity, magnetic fields or realistic stellar compositions. The poorly resolved surface, fixed smoothing length, softened gravity, artificial viscosity and symmetric geometry make ejected mass, core mixing, absolute temperatures and luminosities unreliable for astrophysical prediction. Displayed density and specific internal energy are physical model fields, not photospheric brightness or synthetic observations. Neither neutron-star nor black-hole mergers are modeled.
