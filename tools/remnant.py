#!/usr/bin/env python3
"""Remnant diagnostics from a full sph.cpp checkpoint (all particles).

    python3 -I tools/remnant.py RUN_DIR/full-final.bin [RUN_DIR/run.json]

Bound gas: iterate e_i = |v_i - v_b|^2 / 2 + phi_i < 0 with v_b the velocity of the current bound set (internal
energy excluded, as is usual for ejecta counts). phi is the solver's softened tree potential, which includes the
unbound gas; the error from that is second order in the ejecta fraction. The remnant centre is the bound
particle with the lowest potential. Mixing: composition of the innermost 10 % of the bound mass by radius. If no bound particles remain,
there is no remnant; remnant-only fields are JSON null.
"""
import json
import sys

import numpy as np

path = sys.argv[1]
with open(path, "rb") as f:
    n = int(np.frombuffer(f.read(4), dtype="<i4")[0])
    if n <= 0:
        raise ValueError("checkpoint contains no particles")
    a = np.frombuffer(f.read(), dtype="<f8").reshape(n, 12)
x, v, u, h, rho, phi, tag, origin = a[:, 0:3], a[:, 3:6], a[:, 6], a[:, 7], a[:, 8], a[:, 9], a[:, 10], a[:, 11]
run = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
m = run.get("m", 1.0 / n)
bound = np.ones(n, bool)
for _ in range(50):
    if not bound.any():
        break
    vb = v[bound].mean(axis=0)
    e = 0.5 * ((v - vb) ** 2).sum(axis=1) + phi
    nb = e < 0
    if (nb == bound).all():
        break
    bound = nb
if not bound.any():
    # No remnant centre, radius, spin or composition can be defined.
    out = {
        "particles": n, "bound_mass": 0.0, "unbound_mass": float(m * n), "unbound_fraction": 1.0,
        "bound_from_A": 0.0, "bound_from_B": 0.0,
        "remnant_r90": None, "central_density": None,
        "spin_J": None, "spin_J_over_sqrtGM3R90": None,
        "equatorial_omega_over_kepler_0p7_to_1_r90": None,
        "inner10pc_from_B": None, "inner10pc_initial_mass_coordinate_A": None,
        "inner10pc_initial_mass_coordinate_B": None,
    }
    print(json.dumps(out, indent=1))
    sys.exit(0)
c = x[bound][np.argmin(phi[bound])]
xb, vbnd = x[bound] - x[bound].mean(axis=0), v[bound] - v[bound].mean(axis=0)
J = m * np.cross(xb, vbnd).sum(axis=0)
Mb = m * bound.sum()
r = np.linalg.norm(x[bound] - c, axis=1)
order = np.argsort(r)
inner = order[: max(1, len(order) // 10)]
ob, tb = origin[bound], tag[bound]
r90 = np.sort(r)[int(0.9 * len(r))]
# Rotation: angular velocity about J of the gas near the equator in the shell 0.7-1.0 r90, as a fraction of the
# Keplerian value sqrt(G M(<r) / r^3) there (1 = rotating at break-up).
jhat = J / max(np.linalg.norm(J), 1e-30)
rel = x[bound] - c
cyl = rel - np.outer(rel @ jhat, jhat)
R2 = (cyl ** 2).sum(axis=1)
vphi = (np.cross(jhat, cyl) * vbnd).sum(axis=1)
zc = rel @ jhat
Menc = m * np.searchsorted(np.sort(r), r)
sel = (r > 0.7 * r90) & (r < r90) & (np.abs(zc) < 0.3 * r)
omega = float(np.mean(vphi[sel] / np.sqrt(R2[sel]) / np.sqrt(Menc[sel] / r[sel] ** 3))) if sel.any() else 0.0
out = {
    "particles": n, "bound_mass": Mb, "unbound_mass": m * (~bound).sum(), "unbound_fraction": float((~bound).mean()),
    "bound_from_A": float(m * (bound & (origin < 0.5)).sum()), "bound_from_B": float(m * (bound & (origin > 0.5)).sum()),
    "remnant_r90": float(r90), "central_density": float(np.sort(rho[bound])[-max(1, bound.sum() // 100):].mean()),
    "spin_J": float(np.linalg.norm(J)), "spin_J_over_sqrtGM3R90": float(np.linalg.norm(J) / np.sqrt(Mb ** 3 * r90)),
    "equatorial_omega_over_kepler_0p7_to_1_r90": omega,
    "inner10pc_from_B": float(ob[inner].mean()),
    "inner10pc_initial_mass_coordinate_A": float(tb[inner][ob[inner] < 0.5].mean()) if (ob[inner] < 0.5).any() else None,
    "inner10pc_initial_mass_coordinate_B": float(tb[inner][ob[inner] > 0.5].mean()) if (ob[inner] > 0.5).any() else None,
}
print(json.dumps(out, indent=1))
