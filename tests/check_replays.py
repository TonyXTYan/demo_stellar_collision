#!/usr/bin/env python3
"""Check every shipped hydro replay: manifest, sizes, finite fields, monotone times, conservation record.

    python3 -I tests/check_replays.py hydro
"""
import gzip
import json
import math
import os
import struct
import sys

root = sys.argv[1]
manifest = json.load(open(os.path.join(root, "scenarios.json")))
assert manifest["default"] in [s["key"] for s in manifest["scenarios"]]
total = 0
report = {}
for sc in manifest["scenarios"]:
    d = os.path.join(root, sc["dir"])
    meta = json.load(open(os.path.join(d, "replay.json")))
    n, frames, fb = meta["n"], meta["frames"], meta["frameBytes"]
    assert meta["version"] == 2 and fb == 64 + 16 * n and len(meta["times"]) == frames
    assert all(b > a for a, b in zip(meta["times"], meta["times"][1:])) and meta["times"][0] == 0
    raw = b"".join(gzip.decompress(open(os.path.join(d, c["file"]), "rb").read()) for c in meta["chunks"])
    assert len(raw) == frames * fb, (len(raw), frames * fb)
    for f in range(frames):
        hdr = struct.unpack_from("<16f", raw, f * fb)
        assert all(math.isfinite(x) for x in hdr[:12])
        assert abs(hdr[0] - meta["times"][f]) < 1e-5 and hdr[7] > 0 and hdr[9] > hdr[8] and hdr[11] > hdr[10]
        assert all(hdr[4 + k] > hdr[1 + k] for k in range(3))
    st = gzip.decompress(open(os.path.join(d, "static.bin.gz"), "rb").read())
    assert len(st) == 2 * n and set(st[0::2]) <= {0, 1}
    nA = sum(1 for b in st[0::2] if b == 0)
    assert nA == meta["nA"]
    c = meta["conservation"]
    assert c["max_relative_energy_error"] < 2e-3, c
    size = sum(os.path.getsize(os.path.join(d, ch["file"])) for ch in meta["chunks"])
    total += size
    report[sc["key"]] = {"frames": frames, "shown": n, "solver_particles": meta["solverParticles"], "MB": round(size / 2**20, 2),
                         "energy_error": c["max_relative_energy_error"]}
assert total < 120 * 2**20, total
print(json.dumps({"total_MB": round(total / 2**20, 2), **report}, indent=1))
