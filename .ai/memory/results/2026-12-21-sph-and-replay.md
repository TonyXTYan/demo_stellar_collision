---
date: 2026-12-21
status: settled
---
The demo's gas panel uses offline adaptive-h SPH (hydro/sph.cpp) packed into replay format 2 with Hermite playback.

- Solver: Wendland C2 with grad-h terms, Balsara-switched Monaghan viscosity, Price conductivity with
  v_sig = |v.r|, octree gravity (quadrupole, theta 0.5), fixed Plummer softening, KDK leapfrog, global Courant step.
- Polytropes are relaxed at fixed per-particle entropy A(m); relaxing an n = 3 star with P = K rho^(4/3) is
  neutrally stable and was rejected after it drifted.
- Web data: 16 384 drawn particles per encounter (mass and h rescaled), frames kept by a Hermite-error rule
  (0.1 h at the 99th percentile, 1 t_dyn maximum gap), 16-bit quantisation, gzip, loaded per scenario.
- Photosphere: grey Eddington estimate per particle, T_eff^4 = (4/3) T^4/(kappa rho h + 2/3), electron
  scattering opacity, no cooling. Labelled as an estimate everywhere it appears.
- Light-travel time: plane-wave arrival, Newton on the Hermite worldline, checked against SRKit Worldline.send.
