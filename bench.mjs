import { performance } from "node:perf_hooks";

const cases = [
  ["ordinary tidal encounter", "./sr/sr.mjs", "makeSR"],
  ["Schwarzschild control", "./gr/gr.mjs", "makeGR"],
];
const env = { node: process.version, platform: process.platform, arch: process.arch };
console.log(JSON.stringify({ method: "CPU process; model startup and scene point generation only; no Canvas, GPU or display timings", env }));
for (const [track, path, factory] of cases) {
  const create = (await import(path))[factory];
  const start = performance.now();
  const sim = await create();
  const initialize = performance.now() - start;
  if (!(sim.duration > 0 && Number.isFinite(sim.duration))) throw Error(track + " invalid duration");
  const probe = (t, observed) => {
    const points = sim.frame(t, observed);
    if (!Array.isArray(points) || points.length === 0) throw Error(track + " invalid frame");
    for (const {x,y,s,a,c} of points) {
      if (![x,y,s,a].every(Number.isFinite) || !(s > 0) || a < 0 || a > 1 || typeof c !== "string")
        throw Error(track + " invalid point");
    }
    return points.length;
  };
  const before = [probe(0,false), probe(0,true)];
  const end = [probe(sim.duration,false), probe(sim.duration,true)];
  for (let k = 0; k <= 12; k++) {
    for (const observed of [false,true]) probe(k*sim.duration/12, observed);
  }
  const stats = {};
  for (const observed of [false, true]) {
    for (let i = 0; i < 75; i++) sim.frame((i + .5)*sim.duration/75, observed);
    const times = [], counts=[];
    for (let i = 0; i < 240; i++) {
      const t = (((i * 103) % 240)+.5)*sim.duration/240;
      const tick = performance.now();
      const frame = sim.frame(t, observed);
      times.push(performance.now() - tick);
      counts.push(frame.length);
    }
    times.sort((a,b)=>a-b);
    stats[observed?"observed":"coordinate"] = {
      medianMs: times[119], p95Ms: times[227],
      minPoints: Math.min(...counts), maxPoints: Math.max(...counts),
    };
  }
  console.log(JSON.stringify({ track, setupMs: initialize, before, end, ...stats }));
}
