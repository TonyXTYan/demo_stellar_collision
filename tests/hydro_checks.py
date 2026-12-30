#!/usr/bin/env python3
"""Verification problems for hydro/sph.cpp, checked against analytic solutions (standard library only).

    python3 -I tests/hydro_checks.py SPH_BINARY WORKDIR [--quick]

1. Sod shock tube, gamma 1.4, t = 0.2: SPH density, velocity and pressure against the exact Riemann solution
   (Toro 2009, ch. 4), L1 errors over x in [-0.25, 0.45] (away from the periodic images of the problem).
2. Sedov-Taylor blast, gamma 5/3, E = 1, rho = 1: shock radius against R = xi0 (E t^2 / rho)^(1/5), xi0 = 1.15167.
3. Relaxed n = 1.5 polytrope against the Lane-Emden density profile, then held without damping:
   90 %-mass radius, central density and total energy drifts.
Exit status is non-zero if any check fails. A JSON summary is printed and written to WORKDIR/checks.json.
"""
import csv
import json
import math
import os
import subprocess
import sys


def run(args, cwd):
    out = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if out.returncode:
        raise SystemExit("command failed: %s\n%s" % (" ".join(args), out.stderr))
    return out.stdout


# ------------------------------------------------------------ exact Riemann solver (Toro 2009, ch. 4)
def riemann(rl, ul, pl, rr, ur, pr, g):
    cl, cr = math.sqrt(g * pl / rl), math.sqrt(g * pr / rr)

    def f(p, rk, pk, ck):
        if p > pk:
            a, b = 2 / ((g + 1) * rk), (g - 1) / (g + 1) * pk
            return (p - pk) * math.sqrt(a / (p + b))
        return 2 * ck / (g - 1) * ((p / pk) ** ((g - 1) / (2 * g)) - 1)

    lo, hi = 1e-8, 10 * max(pl, pr)
    for _ in range(200):  # bisection: robust, adequate precision for a test oracle
        mid = 0.5 * (lo + hi)
        if f(mid, rl, pl, cl) + f(mid, rr, pr, cr) + ur - ul > 0:
            hi = mid
        else:
            lo = mid
    ps = 0.5 * (lo + hi)
    us = 0.5 * (ul + ur) + 0.5 * (f(ps, rr, pr, cr) - f(ps, rl, pl, cl))

    def sample(s):  # s = x/t
        if s <= us:  # left of contact
            if ps > pl:
                sl = ul - cl * math.sqrt((g + 1) / (2 * g) * ps / pl + (g - 1) / (2 * g))
                if s <= sl:
                    return rl, ul, pl
                return rl * ((ps / pl + (g - 1) / (g + 1)) / ((g - 1) / (g + 1) * ps / pl + 1)), us, ps
            csl = cl * (ps / pl) ** ((g - 1) / (2 * g))
            if s <= ul - cl:
                return rl, ul, pl
            if s >= us - csl:
                return rl * (ps / pl) ** (1 / g), us, ps
            u = 2 / (g + 1) * (cl + (g - 1) / 2 * ul + s)
            c = 2 / (g + 1) * (cl + (g - 1) / 2 * (ul - s))
            return rl * (c / cl) ** (2 / (g - 1)), u, pl * (c / cl) ** (2 * g / (g - 1))
        if ps > pr:
            sr = ur + cr * math.sqrt((g + 1) / (2 * g) * ps / pr + (g - 1) / (2 * g))
            if s >= sr:
                return rr, ur, pr
            return rr * ((ps / pr + (g - 1) / (g + 1)) / ((g - 1) / (g + 1) * ps / pr + 1)), us, ps
        csr = cr * (ps / pr) ** ((g - 1) / (2 * g))
        if s >= ur + cr:
            return rr, ur, pr
        if s <= us + csr:
            return rr * (ps / pr) ** (1 / g), us, ps
        u = 2 / (g + 1) * (-cr + (g - 1) / 2 * ur + s)
        c = 2 / (g + 1) * (cr - (g - 1) / 2 * (ur - s))
        return rr * (c / cr) ** (2 / (g - 1)), u, pr * (c / cr) ** (2 * g / (g - 1))

    return sample, ps, us


def sod(binary, work, quick):
    path = os.path.join(work, "sod.csv")
    run([binary, "sod", "out=" + path, "d=" + str(1 / (48 if quick else 64))], work)
    t, g = 0.2, 1.4
    sample, ps, us = riemann(1, 0, 1, 0.125, 0, 0.1, g)
    bins = 35
    lo, hi = -0.25, 0.45
    acc = [[0, 0, 0, 0] for _ in range(bins)]
    with open(path, newline="") as data:
        for row in csv.DictReader(data):
            x = float(row["x"])
            if lo <= x < hi:
                b = acc[int((x - lo) / (hi - lo) * bins)]
                b[0] += 1; b[1] += float(row["rho"]); b[2] += float(row["vx"]); b[3] += float(row["P"])
    # The quick run's discrete sampling occupies about 22 of the 35 bins.
    # Require at least 60 % everywhere within the sampled window, with no
    # untested stretch longer than two bins, including at either edge.
    occupied = sum(b[0] > 0 for b in acc)
    gap = longest_gap = 0
    for b in acc:
        gap = 0 if b[0] else gap + 1
        longest_gap = max(longest_gap, gap)
    coverage = {"occupied_bins": occupied, "total_bins": bins,
                "longest_empty_run": longest_gap, "samples_in_window": sum(b[0] for b in acc)}
    if occupied < math.ceil(0.6 * bins) or longest_gap > 2:
        return {"coverage": coverage, "L1_over_jump": None, "exact_p_star": ps, "exact_u_star": us,
                "reason": "insufficient spatial-bin coverage", "pass": False}
    err = [0, 0, 0]
    for k, b in enumerate(acc):
        if not b[0]:
            continue
        x = lo + (k + 0.5) * (hi - lo) / bins
        ex = sample(x / t)
        for q in range(3):
            err[q] += abs(b[q + 1] / b[0] - ex[q]) * (hi - lo) / bins
    # Normalise sampled-bin L1 errors by the jump in each quantity over the window.
    rel = {"rho": err[0] / (1 - 0.125), "vx": err[1] / us, "P": err[2] / (1 - 0.1)}
    return {"coverage": coverage, "L1_over_jump": rel, "exact_p_star": ps, "exact_u_star": us,
            "pass": rel["rho"] < 0.03 and rel["vx"] < 0.05 and rel["P"] < 0.03}


def sedov(binary, work, quick):
    path = os.path.join(work, "sedov.csv")
    t = 0.05
    run([binary, "sedov", "out=" + path, "nside=" + str(32 if quick else 48), "tend=" + str(t)], work)
    rows = [(float(r["r"]), float(r["rho"])) for r in csv.DictReader(open(path))]
    bins = 60
    acc = [[0, 0] for _ in range(bins)]
    for r, rho in rows:
        if r < 0.5:
            b = acc[int(r / 0.5 * bins)]
            b[0] += 1; b[1] += rho
    prof = [(0.5 * (k + 0.5) / bins, b[1] / b[0]) for k, b in enumerate(acc) if b[0]]
    rpk, rhopk = max(prof, key=lambda p: p[1])
    exact = 1.15167 * (1 * t * t / 1) ** 0.2
    return {"shock_radius_density_peak": rpk, "exact": exact, "relative": rpk / exact - 1,
            "peak_density": rhopk, "strong_shock_limit": 4.0,
            "pass": abs(rpk / exact - 1) < 0.08 and rhopk > 2.0}


def lane_emden(n, h=1e-4):
    x = 1e-3; y = 1 - x * x / 6; w = x ** 3 / 3
    xs, ys = [0.0], [1.0]
    def f(x, y, w):
        return -w / (x * x), x * x * max(y, 0) ** n
    while True:
        k1 = f(x, y, w); k2 = f(x + h / 2, y + h / 2 * k1[0], w + h / 2 * k1[1])
        k3 = f(x + h / 2, y + h / 2 * k2[0], w + h / 2 * k2[1]); k4 = f(x + h, y + h * k3[0], w + h * k3[1])
        y2 = y + h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]); w2 = w + h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
        if y2 <= 0:
            s = y / (y - y2)
            return xs, ys, x + s * h, w + s * (w2 - w)
        x += h; y = y2; w = w2; xs.append(x); ys.append(y)


def polytrope(binary, work, quick):
    N = 3000 if quick else 8000
    out = os.path.join(work, "star.bin")
    run([binary, "star", "n=1.5", "N=%d" % N, "out=" + out, "hold=3"], work)
    xs, ys, xi1, mu1 = lane_emden(1.5)
    a = 1 / xi1
    rhoc = 1 / (4 * math.pi * a ** 3 * mu1)
    import bisect

    def rho_le(r):
        xi = r / a
        if xi >= xi1:
            return 0.0
        k = bisect.bisect(xs, xi)
        th = ys[k - 1] + (ys[k] - ys[k - 1]) * (xi - xs[k - 1]) / (xs[k] - xs[k - 1]) if k < len(xs) else 0
        return rhoc * max(th, 0) ** 1.5

    rows = [(float(r["r"]), float(r["rho"])) for r in csv.DictReader(open(out + ".profile.csv"))]
    shells = []
    for lo in [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]:
        s = [(r, p) for r, p in rows if lo <= r < lo + 0.1]
        sph = sum(p for _, p in s) / len(s)
        le = sum(rho_le(r) for r, _ in s) / len(s)
        shells.append({"r": [lo, lo + 0.1], "relative": sph / le - 1})
    hold = [{k: float(v) for k, v in r.items()} for r in csv.DictReader(open(out + ".hold.csv"))]
    drift = lambda k: max(abs(h[k] / hold[0][k] - 1) for h in hold)
    worst = max(abs(s["relative"]) for s in shells)
    # Softened gravity and kernel smoothing lower the central density at finite N; the bound is resolution
    # dependent (8 % at 3000 particles, about 4 % at 20 000; see hydro/README.md).
    bound = 0.12 if quick else 0.08
    res = {"particles": N, "shells_relative_to_lane_emden": shells, "worst": worst,
           "hold_r90_drift": drift("r90"), "hold_peak_density_drift": drift("rho_max"), "hold_energy_drift": drift("E"),
           "virial_energy_exact": -3 / (5 - 1.5) / 2, "energy_sph": hold[0]["E"]}
    res["pass"] = worst < bound and res["hold_r90_drift"] < 0.01 and res["hold_peak_density_drift"] < 0.02 and res["hold_energy_drift"] < 1e-3
    return res


def main():
    binary, work = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    quick = "--quick" in sys.argv
    os.makedirs(work, exist_ok=True)
    report = {"sod": sod(binary, work, quick), "sedov": sedov(binary, work, quick), "polytrope": polytrope(binary, work, quick)}
    report["pass"] = all(v["pass"] for v in report.values() if isinstance(v, dict))
    text = json.dumps(report, indent=2)
    print(text)
    with open(os.path.join(work, "checks.json"), "w") as f:
        f.write(text + "\n")
    sys.exit(0 if report["pass"] else 1)


if __name__ == "__main__":
    main()
