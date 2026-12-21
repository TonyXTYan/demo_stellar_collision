# Runs behind the shipped replays

All on one 4-core cloud machine, `g++ -O3 -march=native -fopenmp -std=c++17 hydro/sph.cpp -o sph`, 2026-12-21.
Units: G = 1; star A of the head-on and off-axis runs and the n = 3 star have M = R = 1.

```sh
# Relaxed stars (10 t_dyn of damped relaxation at fixed per-particle entropy, then a 2-3 t_dyn undamped hold)
./sph star n=1.5 N=40000 out=s15_40k.bin hold=2                                    # head-on, both stars
./sph star n=1.5 N=20000 out=s15_20k.bin hold=3                                    # off-axis, both stars
./sph star n=3 mass=1 radius=1 N=20000 eps=0.011 out=s3_20k.bin hold=3             # unequal: star A
./sph star n=1.5 mass=0.6 radius=0.6 N=12000 eps=0.011 out=s15m06_12k.bin hold=3   # unequal: star B
# Encounters (B relative to A on a Kepler orbit; rp = 0 with vrel = head-on)
./sph collide a=s15_40k.bin b=s15_40k.bin out=headon r0=3.2 vrel=0.6 tend=12.8 cadence=0.04 ship=16384
./sph collide a=s15_20k.bin b=s15_20k.bin out=offaxis rp=0.5 r0=4 tend=40 cadence=0.04 ship=16384
./sph collide a=s3_20k.bin b=s15m06_12k.bin out=unequal rp=0.4 r0=4 tend=40 cadence=0.04 ship=16384
#   stopped by hand at t = 20 after the merger; snapshots, diagnostics and run.json trimmed to t <= 20,
#   remnant numbers from full-2000.bin
# Convergence of the head-on case (4 000 and 10 000 particles per star)
./sph star n=1.5 N=10000 out=s15_10k.bin && ./sph star n=1.5 N=4000 out=s15_4k.bin
./sph collide a=s15_10k.bin b=s15_10k.bin out=headon10k r0=3.2 vrel=0.6 tend=12.8 cadence=0.16 ship=4096
./sph collide a=s15_4k.bin b=s15_4k.bin out=headon4k r0=3.2 vrel=0.6 tend=12.8 cadence=0.16 ship=4096
# Web replays and remnant diagnostics
python3 -I tools/pack_replay.py headon hydro/data/headon --key headon --title "Head-on" --tol 0.1 --max-gap 1 --summary "..."
python3 -I tools/remnant.py headon/full-final.bin headon/run.json
```
