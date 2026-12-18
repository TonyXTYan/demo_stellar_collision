"""Compare diagnostics from isolated stars and collision runs; standard library only."""
import csv, json, math, struct, sys
from pathlib import Path

def table(d, name):
    with (d / (name + ".csv")).open() as f:
        return [{k: float(v) for k, v in row.items()} for row in csv.DictReader(f)]

def report(d):
    meta = json.loads((d / "replay.json").read_text())
    n, count = meta["n"], meta["frames"]
    r, i, g = [table(d, f) for f in ("diagnostics", "isolated", "structures")]
    def require(ok, label):
        if not ok: raise ValueError(str(d) + ": " + label)
    require(all(math.isfinite(v) for row in r+i+g for v in row.values()), "finite diagnostics")
    # For a regenerated run, check every uncompressed float as well.
    if (d / "frames.bin").is_file():
        data = (d / "frames.bin").read_bytes()
        require(len(data)==count*n*20, "binary size")
        require(all(all(map(math.isfinite,p)) and min(p[3:])>0 for p in struct.iter_unpack("<5f",data)), "physical fields")
    def drift(s,key): return max(abs(x[key]/s[0][key]-1) for x in s)
    first = next(x["t"] for x in g if x["dense_components"]==1)
    q = dict(particlesPerStar=n//2, solverStep=meta["solverStep"], isolatedDuration=i[-1]["t"],
             isolatedMaxR90DriftFraction=drift(i,"r90"), isolatedMaxPeakDensityDriftFraction=drift(i,"peak_density"),
             isolatedMaxEnergyDriftFraction=drift(i,"E"), maxEnergyDriftFraction=drift(r,"E"),
             finalEnergyDriftFraction=abs(r[-1]["E"]/r[0]["E"]-1),
             maxLinearMomentum=max(x["linear_momentum"] for x in r), maxAngularMomentum=max(x["angular_momentum"] for x in r),
             initialInternalEnergy=r[0]["U"],finalInternalEnergy=r[-1]["U"], integratedViscousHeating=r[-1]["viscous_heat"],
             initialTaggedCoreSeparation=r[0]["tagged_core_sep"],finalTaggedCoreSeparation=r[-1]["tagged_core_sep"],
             firstSingleDenseComponentSample=first,lastSingleDenseComponentSample=g[-1]["t"],
             finalLargestBoundFraction=g[-1]["bound_largest"]/n, finalBoundFromEach=[int(g[-1][k]) for k in ("from_a","from_b")],
             finalR90=r[-1]["r90"],finalPeakDensity=r[-1]["peak_density"])
    require(len(r)==count and abs(r[-1]["t"]-meta["duration"])<1e-8,"frame times")
    require(max(q["isolatedMaxR90DriftFraction"],q["isolatedMaxPeakDensityDriftFraction"])<.02,"isolated stability")
    require(q["maxEnergyDriftFraction"]<.001 and q["maxLinearMomentum"]<1e-10 and q["maxAngularMomentum"]<1e-5,"conservation")
    require(q["integratedViscousHeating"]>.1 and all(b["viscous_heat"]>=a["viscous_heat"]-1e-10 for a,b in zip(r,r[1:])),"dissipative heating")
    require(g[0]["dense_components"]==2 and all(x["dense_components"]==1 for x in g if x["t"]>=3.2),"single late dense group")
    require(min(q["finalBoundFromEach"])>=.4*n,"bound mass from both stars")
    return q

if __name__=="__main__":
    print(json.dumps([report(Path(p)) for p in (sys.argv[1:] or [Path(__file__).resolve().parent])],indent=2))
