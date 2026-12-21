#!/usr/bin/env python3
"""Pack one hydro/sph.cpp run into the compact web replay (format version 2).

    python3 -I tools/pack_replay.py RUN_DIR OUT_DIR --key KEY --title TITLE [--tol 0.08] [--max-gap 0.6]

Frame choice. The solver writes the shipped particles every 0.04 time units. Keeping all of them would be too
large for a web page, so frames are chosen greedily: from a kept frame, take the farthest later frame such that
cubic Hermite interpolation (positions and velocities at both ends) reproduces every skipped frame with the
99th-percentile position error below TOL x (display smoothing length). This keeps frames dense where the motion
is non-ballistic (contact, shocks) and sparse elsewhere.

Quantisation, per frame, little-endian:
  header  float32[16]: t, xmin, ymin, zmin, xmax, ymax, zmax, vmax, lnh_min, lnh_max, lnu_min, lnu_max, 0...
  body    uint16[8][n]: x, y, z (linear in the frame box), vx, vy, vz (linear in [-vmax, vmax]),
                        ln h, ln u (linear in their ranges). h is the solver's own smoothing length.
Frames are grouped into gzip chunks of about 4 MB raw. The JSON lists them and the per-particle static data
(origin star, initial enclosed-mass fraction) is in static.bin.gz as uint8 pairs.
"""
import argparse
import csv
import gzip
import json
import math
import os

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("run")
ap.add_argument("out")
ap.add_argument("--key", required=True)
ap.add_argument("--title", required=True)
ap.add_argument("--summary", default="")
ap.add_argument("--tol", type=float, default=0.08)
ap.add_argument("--max-gap", type=float, default=0.6)
ap.add_argument("--chunk-mb", type=float, default=4)
a = ap.parse_args()

run = json.load(open(os.path.join(a.run, "run.json")))
n = run["ship"]
times = np.array([float(r["t"]) for r in csv.DictReader(open(os.path.join(a.run, "times.csv")))])
raw = np.memmap(os.path.join(a.run, "snapshots.bin"), dtype="<f4", mode="r")
F = raw.size // (9 * n)
assert F == len(times), (F, len(times))
snap = raw.reshape(F, n, 9)
static = np.fromfile(os.path.join(a.run, "ship.bin"), dtype="<f4").reshape(n, 2)
k = run["N"] / n  # mass per shipped particle, in solver particles
hscale = k ** (1 / 3)


def hermite(t, i, j):
    x0, v0, x1, v1 = snap[i, :, 0:3].astype(np.float64), snap[i, :, 3:6].astype(np.float64), snap[j, :, 0:3].astype(np.float64), snap[j, :, 3:6].astype(np.float64)
    d = times[j] - times[i]
    s = (t - times[i]) / d
    h00, h10, h01, h11 = 2 * s**3 - 3 * s**2 + 1, s**3 - 2 * s**2 + s, -2 * s**3 + 3 * s**2, s**3 - s**2
    return h00 * x0 + h10 * d * v0 + h01 * x1 + h11 * d * v1


def ok(i, j):
    if times[j] - times[i] > a.max_gap + 1e-9:
        return False
    for m in range(i + 1, j):
        err = np.linalg.norm(hermite(times[m], i, j) - snap[m, :, 0:3], axis=1) / (snap[m, :, 6] * hscale)
        if np.quantile(err, 0.99) > a.tol:
            return False
    return True


keep = [0]
while keep[-1] < F - 1:
    i, j = keep[-1], keep[-1] + 1
    while j + 1 < F and ok(i, j + 1):
        j += 1
    keep.append(j)
print(f"{len(keep)} of {F} frames kept")

os.makedirs(a.out, exist_ok=True)
frames_raw = []
for f in keep:
    s = snap[f].astype(np.float64)
    x, v, h, u = s[:, 0:3], s[:, 3:6], s[:, 6], s[:, 7]
    lo, hi = x.min(axis=0), x.max(axis=0)
    hi = np.maximum(hi, lo + 1e-6)
    vmax = max(np.abs(v).max(), 1e-9)
    lh, lu = np.log(h), np.log(np.maximum(u, 1e-30))
    lh0, lh1, lu0, lu1 = lh.min(), max(lh.max(), lh.min() + 1e-6), lu.min(), max(lu.max(), lu.min() + 1e-6)
    hdr = np.zeros(16, dtype="<f4")
    hdr[:12] = [times[f], *lo, *hi, vmax, lh0, lh1, lu0, lu1]
    q = lambda val, a0, a1: np.clip(np.rint((val - a0) / (a1 - a0) * 65535), 0, 65535).astype("<u2")
    body = np.stack([q(x[:, 0], lo[0], hi[0]), q(x[:, 1], lo[1], hi[1]), q(x[:, 2], lo[2], hi[2]),
                     q(v[:, 0], -vmax, vmax), q(v[:, 1], -vmax, vmax), q(v[:, 2], -vmax, vmax),
                     q(lh, lh0, lh1), q(lu, lu0, lu1)])
    frames_raw.append(hdr.tobytes() + body.tobytes())
frame_bytes = len(frames_raw[0])
per_chunk = max(1, int(a.chunk_mb * 2**20 // frame_bytes))
for old in os.listdir(a.out):
    if old.startswith("frames-") or old == "static.bin.gz":
        os.remove(os.path.join(a.out, old))
chunks = []
for c in range(0, len(frames_raw), per_chunk):
    name = f"frames-{c // per_chunk:02d}.bin.gz"
    with gzip.GzipFile(os.path.join(a.out, name), "wb", compresslevel=9, mtime=0) as g:
        g.write(b"".join(frames_raw[c:c + per_chunk]))
    chunks.append({"file": name, "frames": len(frames_raw[c:c + per_chunk])})
st = np.stack([np.clip(np.rint(static[:, 1]), 0, 1), np.clip(np.rint(static[:, 0] * 255), 0, 255)], axis=1).astype("u1")
with gzip.GzipFile(os.path.join(a.out, "static.bin.gz"), "wb", compresslevel=9, mtime=0) as g:
    g.write(st.tobytes())

# Diagnostics at the solver's cadence (conservation record for the page and tests).
diag = [{k2: float(v) for k2, v in r.items()} for r in csv.DictReader(open(os.path.join(a.run, "diagnostics.csv")))]
E0 = diag[0]["E"]
cons = {
    "max_relative_energy_error": max(abs(d["E"] - E0) for d in diag) / abs(E0),
    "max_linear_momentum": max(math.hypot(d["px"], d["py"], d["pz"]) for d in diag),
    "initial_angular_momentum": math.hypot(diag[0]["Lx"], diag[0]["Ly"], diag[0]["Lz"]),
    "max_angular_momentum_change": max(math.hypot(d["Lx"] - diag[0]["Lx"], d["Ly"] - diag[0]["Ly"], d["Lz"] - diag[0]["Lz"]) for d in diag),
    "steps": int(diag[-1]["steps"]),
}
series = {key: [round(d[key], 7) for d in diag[:: max(1, len(diag) // 400)]] for key in ("t", "E", "K", "U", "W", "heat", "rho_max")}
meta = {
    "version": 2, "key": a.key, "title": a.title, "summary": a.summary,
    "n": n, "nA": int((static[:, 1] < 0.5).sum()), "frames": len(keep), "times": [round(float(times[f]), 6) for f in keep],
    "duration": float(times[keep[-1]]), "frameBytes": frame_bytes, "chunks": chunks,
    "fields": ["x", "y", "z", "vx", "vy", "vz", "lnh", "lnu"],
    "particleMass": run["m"] * k, "solverParticleMass": run["m"], "solverParticles": run["N"], "solverParticlesA": run["NA"],
    "displaySmoothingScale": hscale, "eta": run["eta"], "gamma": run["gamma"], "softening": run["eps"],
    "stars": [{"n": run["nA"], "M": run["MA"], "R": run["RA"]}, {"n": run["nB"], "M": run["MB"], "R": run["RB"]}],
    "orbit": {"periastron": run["rp"], "initialSeparation": run["r0"], "closingSpeed": run["vrel"]},
    "units": "G = M = R = 1 for star A; time in sqrt(R^3/(G M))",
    "interpolation": {"method": "cubic Hermite in x with v at both ends; ln h and ln u linear", "tolerance_over_h_p99": a.tol, "maxGap": a.max_gap},
    "conservation": cons, "series": series,
}
with open(os.path.join(a.out, "replay.json"), "w") as f:
    json.dump(meta, f, separators=(",", ":"))
size = sum(os.path.getsize(os.path.join(a.out, c["file"])) for c in chunks)
print(json.dumps({"frames": len(keep), "chunks": len(chunks), "gzip_MB": round(size / 2**20, 2), "raw_MB": round(frame_bytes * len(keep) / 2**20, 2), **cons}))
