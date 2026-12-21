// Checks of the replay decoder, light-travel time solver, kernel projection and photosphere estimate.
// SRKIT_BUNDLE=sr/vendor/srkit-0.3.0.js adds SRKit's exact light-cone oracle (Worldline.send).
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {makeReplay} from './replay.mjs';
import {COLUMN, column, kernel3, projectColumns, retarded, photosphere, VIEWS, UNITS, SOLAR} from './optics.mjs';

// 1. Projected kernel: normalised in 2-D, and equal to the line integral of the 3-D kernel.
let norm = 0;
for (let k = 0; k < 4000; k++) { const s = 2 * (k + .5) / 4000; norm += column(s) * 2 * Math.PI * s * 2 / 4000; }
assert.ok(Math.abs(norm - 1) < 2e-4, 'column kernel norm ' + norm);
let vol = 0;
for (let k = 0; k < 4000; k++) { const q = 2 * (k + .5) / 4000; vol += kernel3(q) * 4 * Math.PI * q * q * 2 / 4000; }
assert.ok(Math.abs(vol - 1) < 1e-6, '3-D kernel norm ' + vol);
assert.equal(COLUMN.at(-1), 0);

// 2. A synthetic replay of ballistic particles, encoded like tools/pack_replay.py.
function encode(frames, n, state) {
  const bytes = 64 + 16 * n, buf = new ArrayBuffer(frames.length * bytes);
  frames.forEach((t, f) => {
    const s = state(t), hdr = new Float32Array(buf, f * bytes, 16), body = new Uint16Array(buf, f * bytes + 64, 8 * n);
    const lo = [0, 1, 2].map(k => Math.min(...s[k])), hi = [0, 1, 2].map(k => Math.max(...s[k]) + 1e-6);
    const vmax = Math.max(...[3, 4, 5].flatMap(k => s[k].map(Math.abs)));
    const lh = s[6].map(Math.log), lu = s[7].map(Math.log);
    const r = [Math.min(...lh), Math.max(...lh) + 1e-6, Math.min(...lu), Math.max(...lu) + 1e-6];
    hdr.set([t, ...lo, ...hi, vmax, ...r]);
    const q = (v, a, b) => Math.round(Math.min(1, Math.max(0, (v - a) / (b - a))) * 65535);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) body[k * n + i] = q(s[k][i], lo[k], hi[k]);
      for (let k = 3; k < 6; k++) body[k * n + i] = q(s[k][i], -vmax, vmax);
      body[6 * n + i] = q(lh[i], r[0], r[1]); body[7 * n + i] = q(lu[i], r[2], r[3]);
    }
  });
  return {buf, bytes};
}
const N = 64, x0 = [], v0 = [];
let seed = 7; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - .5);
for (let i = 0; i < N; i++) { x0.push([rnd() * 4, rnd() * 4, rnd() * 4]); v0.push([rnd(), rnd(), rnd()]); }
const times = [0, .5, 1.3, 2, 3.5];
const ballistic = t => [0, 1, 2].map(k => x0.map((x, i) => x[k] + v0[i][k] * t)).concat([0, 1, 2].map(k => v0.map(v => v[k])), [x0.map(() => .1), x0.map((_, i) => 1 + i / N)]);
const {buf, bytes} = encode(times, N, ballistic);
const stat = new Uint8Array(2 * N);
const replay = makeReplay({version: 2, n: N, frames: times.length, times, frameBytes: bytes}, buf, stat);
let worst = 0;
for (const t of [0, .2, .77, 1.9, 3.4, 3.5]) {
  const s = replay.at(t);
  for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(s.x[i] - (x0[i][0] + v0[i][0] * t)), Math.abs(s.vy[i] - v0[i][1]));
}
assert.ok(worst < 2e-4, 'Hermite reproduces ballistic motion: ' + worst);

// 3. Light-travel time against the closed form for straight worldlines: t_e = (T + n.x0/c) / (1 - n.v/c).
for (const [name, view] of Object.entries(VIEWS)) for (const c of [3, 20]) {
  const out = retarded(replay, 1.4, view, c);
  let err = 0;
  for (let i = 0; i < N; i++) {
    const nx = view.n[0] * x0[i][0] + view.n[1] * x0[i][1] + view.n[2] * x0[i][2], nv = view.n[0] * v0[i][0] + view.n[1] * v0[i][1] + view.n[2] * v0[i][2];
    err = Math.max(err, Math.abs(out.te[i] - (1.4 + nx / c) / (1 - nv / c)));
  }
  assert.ok(err < 5e-4 && out.residual < 1e-9, `${name} c=${c}: ${err}`);
}

// 4. SRKit oracle: the same Hermite worldline as fine linear segments, SRKit Worldline.send for the emission time.
const require = createRequire(import.meta.url);
let oracle = 'SRKit unavailable';
if (process.env.SRKIT_BUNDLE) {
  await import(resolve(process.env.SRKIT_BUNDLE));
  const SRKit = globalThis.SRKit ?? require(resolve(process.env.SRKIT_BUNDLE));
  // Curved worldlines: circular motion has non-zero acceleration, so Hermite interpolation is exercised.
  const w = 1.1, rad = 1.3, circ = t => [0, 1, 2].map(k => x0.map((x, i) => k === 0 ? rad * Math.cos(w * t + i) : k === 1 ? rad * Math.sin(w * t + i) : x[2]))
    .concat([0, 1, 2].map(k => x0.map((x, i) => k === 0 ? -rad * w * Math.sin(w * t + i) : k === 1 ? rad * w * Math.cos(w * t + i) : 0)), [x0.map(() => .1), x0.map(() => 1)]);
  const ts = Array.from({length: 41}, (_, k) => k * .1), enc = encode(ts, N, circ);
  const r2 = makeReplay({version: 2, n: N, frames: ts.length, times: ts, frameBytes: enc.bytes}, enc.buf, stat);
  const c = 4, T = 2.0, view = VIEWS.edge, out = retarded(r2, T, view, c), s = new Float64Array(8);
  let worstO = 0;
  for (let i = 0; i < N; i += 7) {
    const segs = [], M = 800;
    for (let k = 0; k < M; k++) {
      const ta = 4 * k / M, tb = 4 * (k + 1) / M, a = r2.sample(i, ta, new Float64Array(8)).slice(0, 3), b = r2.sample(i, tb, s).slice(0, 3);
      segs.push({kind: 'lin', t0: ta, t1: tb, P0: a.map(x => x / c), V: b.map((x, k2) => (x - a[k2]) / (tb - ta) / c)});
    }
    const line = SRKit.Worldline.from(segs);
    // Observer at distance D along n; arrival time T + D/c in SRKit's natural units (lengths / c).
    const D = 1e4, obs = view.n.map(x => x * D / c);
    try { worstO = Math.max(worstO, Math.abs(line.send(T + D / c, obs) - out.te[i])); } finally { line.free(); }
  }
  // Finite D: the plane-wave arrival used here differs by O(|x|^2 / (2 D c)) ~ 1e-4.
  assert.ok(worstO < 1e-3, 'SRKit oracle ' + worstO);
  oracle = worstO;
}

// 5. Projection conserves mass inside the field of view.
const p = replay.at(1);
const proj = projectColumns(p, VIEWS.face, {side: 256, extent: 6, mass: 0.01, hscale: 1});
let total = 0;
for (let k = 0; k < proj.side ** 2; k++) total += proj.grid[4 * k] * proj.pixel ** 2;
assert.ok(Math.abs(total - N * 0.01) / (N * 0.01) < 0.01, 'projected mass ' + total);

// 6. Photosphere: a dense, isothermal ball of radius ~1 seen from any side radiates ~4 pi R_eff^2 sigma T_eff^4.
const ball = {x: [], y: [], z: [], h: [], u: []};
const a = .1, M = 1;
for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) for (let k = -12; k <= 12; k++) {
  if ((i * i + j * j + k * k) * a * a > 1) continue;
  ball.x.push(i * a); ball.y.push(j * a); ball.z.push(k * a);
}
const nb = ball.x.length, m = M / nb, rho = M / (4 / 3 * Math.PI), h = 1.4 * Math.cbrt(m / rho);
for (let i = 0; i < nb; i++) { ball.h.push(h); ball.u.push(0.05); }
const ph = photosphere(ball, VIEWS.face, {side: 160, extent: 1.6, mass: m, solverMass: m, eta: 1.4});
const T = 0.05 * UNITS.temperature, tau = SOLAR.kappa * rho * UNITS.density * h * SOLAR.R, Teff = T * (4 / 3 / (tau + 2 / 3)) ** .25;
const Rgeo = 1 + 2 * h;  // the opaque disc ends at the kernel support, 2h beyond the outermost centres
const Lexp = 4 * Math.PI * (Rgeo * SOLAR.R) ** 2 * SOLAR.sigma * Teff ** 4 / SOLAR.Lsun;
assert.ok(Math.abs(ph.luminosity / Lexp - 1) < 0.15, `photosphere L ${ph.luminosity} vs ${Lexp}`);
console.log({columnNorm: norm, hermiteBallistic: worst, srkitOracle: oracle, projectedMass: total, photosphereRatio: ph.luminosity / Lexp, TeffBall: Teff, c: UNITS.c});
