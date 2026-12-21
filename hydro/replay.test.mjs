// Decode every shipped replay through the browser code path (gzip + replay.mjs) and check that the Hermite
// playback passes through the stored frames, that velocities are consistent with positions, and that the
// display projection conserves mass.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadReplay} from './replay.mjs';
import {projectColumns, VIEWS} from './optics.mjs';

const root = new URL('./', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('scenarios.json', root)));
for (const sc of manifest.scenarios) {
  const dir = new URL(sc.dir + '/', root);
  const r = await loadReplay({fetchJSON: async name => JSON.parse(readFileSync(new URL(name, dir))), fetchBytes: async name => { const b = readFileSync(new URL(name, dir)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }});
  const m = r.meta;
  // Interpolation reproduces stored frames (up to 16-bit quantisation of the frame box).
  let err = 0, vel = 0;
  for (let f = 0; f < r.frames; f += Math.max(1, Math.floor(r.frames / 12))) {
    const h = r.frameHeader(f), q = Math.max(h[4] - h[1], h[5] - h[2], h[6] - h[3]) / 65535;
    const s = r.at(r.times[f]), o = new Float64Array(8);
    for (let i = 0; i < r.n; i += 97) { r.sample(i, r.times[f], o); err = Math.max(err, Math.abs(o[0] - s.x[i]) / q); }
    // Finite-difference velocity from the Hermite curve against the interpolated velocity, mid-interval.
    if (f + 1 < r.frames) {
      const t = 0.5 * (r.times[f] + r.times[f + 1]), e = 1e-4, a = new Float64Array(8), b = new Float64Array(8), c = new Float64Array(8);
      for (let i = 0; i < r.n; i += 211) { r.sample(i, t - e, a); r.sample(i, t + e, b); r.sample(i, t, c); vel = Math.max(vel, Math.abs((b[0] - a[0]) / (2 * e) - c[3])); }
    }
  }
  assert.ok(err < 1.01, sc.key + ' frame interpolation ' + err);
  assert.ok(vel < 1e-5, sc.key + ' velocity consistency ' + vel);
  const s0 = r.at(0), g = projectColumns(s0, VIEWS.face, {side: 200, extent: 6, mass: m.particleMass, hscale: m.displaySmoothingScale});
  let mass = 0;
  for (let k = 0; k < g.side ** 2; k++) mass += g.grid[4 * k] * g.pixel ** 2;
  const total = m.stars[0].M + m.stars[1].M;
  assert.ok(Math.abs(mass / total - 1) < 0.01, sc.key + ' projected mass ' + mass);
  console.log({scenario: sc.key, frames: r.frames, shown: r.n, interpolationQuanta: err, velocityConsistency: vel, projectedMass: mass, totalMass: total});
}
