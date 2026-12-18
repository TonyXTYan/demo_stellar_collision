"""Validate the stored fluid replay and report a non-binding density diagnostic."""
import array
import itertools
import json
import math
import pathlib
import statistics
import sys

root = pathlib.Path(sys.argv[1] if len(sys.argv)>1 else "hydro")
meta = json.loads((root / "replay.json").read_text())
n, frames = meta["n"], meta["frames"]
assert meta["version"] == 1 and meta["fields"] == ["x", "y", "z", "rho", "u"]
assert n >= 64 and n % 2 == 0 and frames >= 20
assert math.isfinite(meta["dt"]) and meta["dt"] > 0
assert abs(meta["duration"] - (frames - 1)*meta["dt"]) <= 2e-4*meta["duration"]
a = array.array("f")
chunk_paths=meta.get("chunks", ["frames.bin"])
assert all(pathlib.Path(name).name==name and name.startswith("frames") for name in chunk_paths)
a.frombytes(b"".join((root / name).read_bytes() for name in chunk_paths))
if sys.byteorder != "little":
    a.byteswap()
assert len(a) == frames * n * 5
assert all(math.isfinite(v) for v in a)
assert all(v > 0 for v in a[3::5]) and all(v > 0 for v in a[4::5])

def frame(j):
    b=j*n*5
    return list(zip(*(a[b+k:b+n*5:5] for k in range(5))))

initial = frame(0)
rho_ref = statistics.median(p[3] for p in initial)
u_ref = statistics.mean(p[4] for p in initial)
link = 3.0 / (n/2)**(1/3)
NEIGHBORS = tuple(itertools.product([-1,0,1], repeat=3))

def summary(k):
    pp=frame(k)
    cells={}
    roots={}
    def find(i):
        while roots[i]!=i:
            roots[i]=roots[roots[i]]
            i=roots[i]
        return i
    for i,(x,y,z,rho,u) in enumerate(pp):
        if rho<0.25*rho_ref:
            continue
        coord=(x,y,z)
        key=tuple(math.floor(v/link) for v in coord)
        roots[i]=i
        for off in NEIGHBORS:
            cell=tuple(v+d for v,d in zip(key,off))
            for j in cells.get(cell,[]):
                if math.dist(coord,pp[j][:3])<link:
                    roots[find(j)]=find(i)
        cells.setdefault(key,[]).append(i)
    groups={}
    for i in roots:
        pair=groups.setdefault(find(i),[0,0])
        pair[int(i>=n//2)]+=1
    parts=sorted(groups.values(), key=sum, reverse=True)[:3]
    return {"t":round(k*meta["dt"],4),
            "components_by_original_star":parts,
            "mean_u_relative":round(statistics.mean(p[4] for p in pp)/u_ref,4)}

log=[summary(round((frames-1)*f)) for f in (0,.2,.4,.6,.8,1)]
assert len(log[0]["components_by_original_star"])>=2
assert max(max(c) for c in log[0]["components_by_original_star"])>n/8
print(json.dumps({"particles":n,"frames":frames,
                  "threshold_rho":.25*rho_ref,"link_length":link,
                  "method":"Dense connected components; not a gravitational binding test.",
                  "frames_sampled":log},indent=2))
