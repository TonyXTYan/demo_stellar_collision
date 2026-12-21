// Version-2 hydro replay: loading, decoding and cubic Hermite interpolation of SPH particle worldlines.
// Pure module (no DOM), so Node tests can use it with a custom byte loader.
export const FIELDS = ['x','y','z','vx','vy','vz','lnh','lnu'];
const HEADER = 16; // float32 header words per frame

async function gunzip(buffer) {
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** fetchBytes(name) -> ArrayBuffer of the (gzip) file; fetchJSON(name) -> parsed replay.json. */
export async function loadReplay({fetchBytes, fetchJSON, onProgress = () => {}}) {
  const meta = await fetchJSON('replay.json');
  validate(meta);
  const {n, frames, frameBytes} = meta;
  const bytes = new Uint8Array(frames * frameBytes);
  let offset = 0, done = 0;
  for (const chunk of meta.chunks) {
    const part = await gunzip(await fetchBytes(chunk.file));
    if (part.byteLength !== chunk.frames * frameBytes || offset + part.byteLength > bytes.byteLength) throw Error('Replay chunk size mismatch: ' + chunk.file);
    bytes.set(part, offset); offset += part.byteLength;
    onProgress(++done / meta.chunks.length);
  }
  if (offset !== bytes.byteLength) throw Error('Replay incomplete');
  const stat = await gunzip(await fetchBytes('static.bin.gz'));
  if (stat.byteLength !== 2 * n) throw Error('Replay static data size mismatch');
  return makeReplay(meta, bytes.buffer, stat);
}

function validate(meta) {
  const ok = meta && meta.version === 2 && Number.isSafeInteger(meta.n) && meta.n > 0 && Number.isSafeInteger(meta.frames) && meta.frames >= 2 &&
    Array.isArray(meta.times) && meta.times.length === meta.frames && meta.times.every((t, i) => Number.isFinite(t) && (i === 0 || t > meta.times[i - 1])) &&
    meta.frameBytes === 4 * HEADER + 2 * FIELDS.length * meta.n && Array.isArray(meta.chunks) && meta.chunks.length > 0 &&
    meta.chunks.every(c => typeof c.file === 'string' && /^frames-[0-9]{2}\.bin\.gz$/.test(c.file) && Number.isSafeInteger(c.frames)) &&
    meta.chunks.reduce((s, c) => s + c.frames, 0) === meta.frames && meta.n * meta.frames * 16 <= 256 * 2 ** 20;
  if (!ok) throw Error('Invalid hydro replay metadata');
}

export function makeReplay(meta, buffer, stat) {
  const {n, frames, frameBytes, times} = meta;
  const head = [], body = [];
  for (let f = 0; f < frames; f++) {
    const h = new Float32Array(buffer, f * frameBytes, HEADER);
    if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) throw Error('Big-endian hosts are not supported');
    head.push(h);
    body.push(new Uint16Array(buffer, f * frameBytes + 4 * HEADER, FIELDS.length * n));
  }
  const origin = new Uint8Array(n), tag = new Float32Array(n);
  for (let i = 0; i < n; i++) { origin[i] = stat[2 * i]; tag[i] = stat[2 * i + 1] / 255; }
  const Q = 1 / 65535;
  // Decoded frame cache (two most recent).
  const cache = new Map();
  function decode(f) {
    if (cache.has(f)) return cache.get(f);
    const h = head[f], b = body[f], out = new Float32Array(8 * n);
    const lo = [h[1], h[2], h[3]], span = [h[4] - h[1], h[5] - h[2], h[6] - h[3]], vmax = h[7];
    for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) out[k * n + i] = lo[k] + b[k * n + i] * Q * span[k];
    for (let k = 3; k < 6; k++) for (let i = 0; i < n; i++) out[k * n + i] = -vmax + b[k * n + i] * Q * 2 * vmax;
    for (let i = 0; i < n; i++) {
      out[6 * n + i] = Math.exp(h[8] + b[6 * n + i] * Q * (h[9] - h[8]));
      out[7 * n + i] = Math.exp(h[10] + b[7 * n + i] * Q * (h[11] - h[10]));
    }
    cache.set(f, out);
    if (cache.size > 4) cache.delete(cache.keys().next().value);
    return out;
  }
  function interval(t) {
    if (t <= times[0]) return 0;
    if (t >= times[frames - 1]) return frames - 2;
    let lo = 0, hi = frames - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
    return lo;
  }
  // Raw (un-cached) decode of one particle at frame f into o[0..7]; used by per-particle retarded solves.
  function particle(f, i, o) {
    const h = head[f], b = body[f];
    o[0] = h[1] + b[i] * Q * (h[4] - h[1]); o[1] = h[2] + b[n + i] * Q * (h[5] - h[2]); o[2] = h[3] + b[2 * n + i] * Q * (h[6] - h[3]);
    const v = h[7];
    o[3] = -v + b[3 * n + i] * Q * 2 * v; o[4] = -v + b[4 * n + i] * Q * 2 * v; o[5] = -v + b[5 * n + i] * Q * 2 * v;
    o[6] = h[8] + b[6 * n + i] * Q * (h[9] - h[8]); o[7] = h[10] + b[7 * n + i] * Q * (h[11] - h[10]);
  }
  const A = new Float64Array(8), B = new Float64Array(8);
  /** Position, velocity, h, u of particle i at time t (Hermite in x, linear in ln h, ln u; ballistic outside). */
  function sample(i, t, out) {
    let f = interval(t);
    particle(f, i, A); particle(f + 1, i, B);
    const t0 = times[f], d = times[f + 1] - t0;
    if (t < times[0] || t > times[frames - 1]) {
      const src = t < times[0] ? A : B, tt = t < times[0] ? times[0] : times[frames - 1], dt = t - tt;
      out[0] = src[0] + src[3] * dt; out[1] = src[1] + src[4] * dt; out[2] = src[2] + src[5] * dt;
      out[3] = src[3]; out[4] = src[4]; out[5] = src[5]; out[6] = Math.exp(src[6]); out[7] = Math.exp(src[7]);
      return out;
    }
    const s = (t - t0) / d, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const g00 = (6 * s2 - 6 * s) / d, g10 = 3 * s2 - 4 * s + 1, g01 = (-6 * s2 + 6 * s) / d, g11 = 3 * s2 - 2 * s;
    for (let k = 0; k < 3; k++) {
      out[k] = h00 * A[k] + h10 * d * A[k + 3] + h01 * B[k] + h11 * d * B[k + 3];
      out[k + 3] = g00 * A[k] + g10 * A[k + 3] + g01 * B[k] + g11 * B[k + 3];
    }
    out[6] = Math.exp(A[6] + s * (B[6] - A[6])); out[7] = Math.exp(A[7] + s * (B[7] - A[7]));
    return out;
  }
  /** All particles at common time t: {x,y,z,vx,vy,vz,h,u} as Float32Array views of one buffer. */
  const state = new Float32Array(8 * n);
  const view = Object.fromEntries(['x','y','z','vx','vy','vz','h','u'].map((k, j) => [k, state.subarray(j * n, (j + 1) * n)]));
  function at(t) {
    const tc = Math.max(times[0], Math.min(times[frames - 1], t));
    const f = interval(tc), a = decode(f), b = decode(f + 1), t0 = times[f], d = times[f + 1] - t0;
    const s = (tc - t0) / d, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = (s3 - 2 * s2 + s) * d, h01 = -2 * s3 + 3 * s2, h11 = (s3 - s2) * d;
    const g00 = (6 * s2 - 6 * s) / d, g10 = 3 * s2 - 4 * s + 1, g01 = (-6 * s2 + 6 * s) / d, g11 = 3 * s2 - 2 * s;
    for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) {
      const p0 = a[k * n + i], v0 = a[(k + 3) * n + i], p1 = b[k * n + i], v1 = b[(k + 3) * n + i];
      state[k * n + i] = h00 * p0 + h10 * v0 + h01 * p1 + h11 * v1;
      state[(k + 3) * n + i] = g00 * p0 + g10 * v0 + g01 * p1 + g11 * v1;
    }
    for (let i = 0; i < n; i++) {
      state[6 * n + i] = Math.exp(Math.log(a[6 * n + i]) * (1 - s) + Math.log(b[6 * n + i]) * s);
      state[7 * n + i] = Math.exp(Math.log(a[7 * n + i]) * (1 - s) + Math.log(b[7 * n + i]) * s);
    }
    return {t: tc, frame: f + s, ...view};
  }
  let vmaxAll = 0;
  for (const h of head) vmaxAll = Math.max(vmaxAll, h[7]);
  return {meta, n, frames, times, duration: times[frames - 1], origin, tag, at, sample, interval, maxSpeed: vmaxAll * Math.sqrt(3), frameHeader: f => head[f]};
}
