// Gas-collision viewer: SPH replays (format 2) with Hermite playback, kernel column projection (WebGL2, CPU
// fallback), optional light-travel time and a grey photosphere estimate with its light curve.
import {loadReplay} from './hydro/replay.mjs';
import {VIEWS, UNITS, projectColumns, photosphere, retarded} from './hydro/optics.mjs';
import {makeGLColumns} from './hydro/gl-columns.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function palette(stops) {
  const rgba = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const z = i * (stops.length - 1) / 255, j = Math.min(stops.length - 2, Math.floor(z)), f = z - j;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(stops[j][c] + f * (stops[j + 1][c] - stops[j][c]));
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}
// Blackbody sRGB (Tanner Helland's fit), for the T_eff map.
function blackbody(T) {
  const t = clamp(T, 1000, 40000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [r, g, b].map(x => clamp(Math.round(x), 0, 255));
}
const TEFF_RANGE = [3.0, 5.0];
const LUTS = {
  density: palette([[7, 15, 28], [25, 46, 86], [49, 115, 155], [117, 218, 204], [235, 250, 227]]),
  heat: palette([[9, 14, 33], [41, 23, 88], [117, 43, 125], [231, 91, 91], [255, 213, 141], [255, 250, 219]]),
  origin: palette([[245, 140, 60], [240, 220, 200], [90, 170, 245]]),
  depth: palette([[253, 231, 37], [94, 201, 98], [33, 145, 140], [59, 82, 139], [68, 1, 84]]),
  teff: palette(Array.from({length: 12}, (_, k) => blackbody(10 ** (TEFF_RANGE[0] + (TEFF_RANGE[1] - TEFF_RANGE[0]) * k / 11)))),
};
export const RIGHT = {
  energy: {label: 'Gas temperature', note: 'Mass-weighted along the line of sight, for a Sun-like star A (μ = 0.62). Not emitted light.'},
  photosphere: {label: 'Photosphere temperature', note: 'Grey Eddington estimate from the outermost resolved gas; electron-scattering opacity, no cooling.'},
  origin: {label: 'Which star the gas came from', note: 'Column-weighted fraction from star B (blue) against star A (orange).'},
  depth: {label: 'Original depth of the gas', note: 'Column-weighted initial mass coordinate m(r)/M: yellow was the core, purple the surface.'},
};

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw Error('Hydro data unavailable: ' + r.status); return r.json(); }
async function getBytes(url) { const r = await fetch(url); if (!r.ok) throw Error('Hydro data unavailable: ' + r.status); return r.arrayBuffer(); }
const pow10 = e => '10' + e.toFixed(0).replace('-', '⁻').replace(/[0-9]/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);

// What a link can hold, besides the encounter: the choices, and the range of each slider.
const CHOICES = {view: ['face', 'edge'], right: Object.keys(RIGHT)}, SLIDERS = {zoom: [0.5, 4], contrast: [0.5, 2.5], cExp: [0, 1]};
const USUAL = {view: 'face', right: 'energy', contrast: 1, zoom: 1, flow: false, light: false, cExp: 0.3};

/** `asked` has the settings of a link, as text and by the names of viewState. What is not one of them, or out of range, counts for nothing. */
export async function makeHydro(asked = {}) {
  const base = new URL('./hydro/', import.meta.url);
  const manifest = await getJSON(new URL('scenarios.json', base));
  const gl = makeGLColumns();
  const replays = new Map();
  const viewState = {scenario: manifest.scenarios.some(s => s.key === asked.scenario) ? asked.scenario : manifest.default, ...USUAL};
  for (const [key, all] of Object.entries(CHOICES)) if (all.includes(asked[key])) viewState[key] = asked[key];
  for (const [key, [lo, hi]] of Object.entries(SLIDERS)) if (asked[key] && +asked[key] >= lo && +asked[key] <= hi) viewState[key] = +asked[key];
  for (const key of ['flow', 'light']) viewState[key] = asked[key] === '1';
  let replay = null, onChange = () => {}, status = () => {}, curve = null, curveJob = 0, last = null, lastKey = '';
  const scratch = {};
  async function loadScenario(key) {
    const entry = manifest.scenarios.find(s => s.key === key);
    if (!entry) throw Error('Unknown scenario ' + key);
    if (!replays.has(key)) {
      const dir = new URL(entry.dir + '/', base);
      status('Loading ' + entry.title + '…');
      replays.set(key, loadReplay({fetchJSON: name => getJSON(new URL(name, dir)), fetchBytes: name => getBytes(new URL(name, dir)),
        onProgress: f => status('Loading ' + entry.title + ' · ' + Math.round(100 * f) + '%')}).catch(e => { replays.delete(key); throw e; }));
    }
    const r = await replays.get(key);
    replay = r; viewState.scenario = key; prepare(r); status('');
    return r;
  }
  function baseExtent(r) {
    const o = r.meta.orbit, R = Math.max(...r.meta.stars.map(s => s.R));
    return Math.max(2.2, 0.62 * o.initialSeparation + 1.3 * R);
  }
  // Fixed colour ranges per replay, from the CPU reference projection at a few times (stable colourbars).
  function prepare(r) {
    if (r.ranges) return;
    const m = r.meta, ext0 = baseExtent(r);
    let colMax = 0;
    const samples = [];
    for (const f of [0, .25, .5, .75, 1]) {
      const g = projectColumns(r.at(f * r.duration), VIEWS.face, {side: 96, extent: ext0, mass: m.particleMass, hscale: m.displaySmoothingScale});
      samples.push(g);
      for (let k = 0; k < g.side ** 2; k++) colMax = Math.max(colMax, g.grid[4 * k]);
    }
    let uMin = Infinity, uMax = 0;
    for (const g of samples) for (let k = 0; k < g.side ** 2; k++) {
      const c = g.grid[4 * k];
      if (c > colMax * 1e-3) { const u = g.grid[4 * k + 1] / c; uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); }
    }
    const top = Math.log10(colMax) + 0.1;
    r.ranges = {column: [top - 4, top], energy: [Math.log10(uMin) - 0.1, Math.log10(uMax) + 0.1]};
  }
  const cMin = () => Math.max(2, 1.25 * replay.maxSpeed);
  // Light speed slider: log scale from c_min (illustrative, just above the fastest gas) to the physical value.
  const lightSpeed = () => cMin() * (UNITS.c / cMin()) ** viewState.cExp;
  const phOpts = (r, extent, side) => ({side, extent, mass: r.meta.particleMass, solverMass: r.meta.solverParticleMass, eta: r.meta.eta, hscale: r.meta.displaySmoothingScale});
  // Light curve of the photosphere estimate at the replay's frame times and midpoints, in slices so the page stays
  // responsive. With light-travel time on, each sample uses retarded positions.
  function startCurve() {
    const job = ++curveJob, r = replay, view = VIEWS[viewState.view], light = viewState.light, c = lightSpeed();
    const ts = [];
    for (let i = 0; i < r.frames; i++) { ts.push(r.times[i]); if (i + 1 < r.frames) ts.push(0.5 * (r.times[i] + r.times[i + 1])); }
    curve = {ts, L: new Float64Array(ts.length).fill(NaN), done: 0};
    const tmp = {};
    const work = () => {
      if (job !== curveJob) return;
      const t0 = performance.now();
      while (curve.done < ts.length && performance.now() - t0 < 12) {
        const t = ts[curve.done], p = light ? retarded(r, t, view, c, tmp) : r.at(t);
        curve.L[curve.done++] = photosphere(p, view, phOpts(r, baseExtent(r) * 2.5, 72)).luminosity;
      }
      onChange();
      if (curve.done < ts.length) setTimeout(work, 0);
    };
    setTimeout(work, 30);
  }
  function particlesAt(t) {
    if (!viewState.light) return replay.at(t);
    return retarded(replay, t, VIEWS[viewState.view], lightSpeed(), scratch);
  }
  function rightOptions() {
    const R = replay.ranges, faint = R.column[0] + 1.2, lt = Math.log10(UNITS.temperature);
    switch (viewState.right) {
      case 'energy': return {mode: 1, chan: 1, range: [R.energy[0] + lt, R.energy[1] + lt], unitShift: lt, faint, lutName: 'heat'};
      case 'origin': return {mode: 2, chan: 2, range: [0, 1], faint, lutName: 'origin'};
      case 'depth': return {mode: 2, chan: 3, range: [0, 1], faint, lutName: 'depth'};
      default: return {mode: 3, range: TEFF_RANGE, faint, lutName: 'teff'};
    }
  }
  const cpuCanvas = [document.createElement('canvas'), document.createElement('canvas')];
  function cpuMap(grid, side, opts, teff) {
    const out = new ImageData(side, side), lut = LUTS[opts.lutName], [lo, hi] = opts.range, shift = opts.unitShift || 0;
    for (let k = 0; k < side * side; k++) {
      const col = grid[4 * k];
      let v = 0, mask = 1;
      if (opts.mode === 0) { v = clamp((Math.log10(Math.max(col, 1e-30)) - lo) / (hi - lo), 0, 1) ** (1 / opts.contrast); mask = col > 0 ? clamp(v * 8, 0, 1) : 0; }
      else if (opts.mode === 3) { const tv = teff[k]; v = clamp((tv - lo) / (hi - lo), 0, 1); mask = tv > 0 ? 1 : 0; }
      else {
        const ratio = col > 0 ? grid[4 * k + opts.chan] / col : 0;
        v = clamp(opts.mode === 1 ? (Math.log10(Math.max(ratio, 1e-30)) + shift - lo) / (hi - lo) : ratio, 0, 1);
        mask = clamp((Math.log10(Math.max(col, 1e-30)) - opts.faint) * 1.5, 0, 1);
      }
      const j = 4 * Math.round(v * 255), bg = [7, 15, 28];
      for (let c = 0; c < 3; c++) out.data[4 * k + c] = bg[c] + (lut[j + c] - bg[c]) * mask;
      out.data[4 * k + 3] = 255;
    }
    return out;
  }
  function paneTransfer(views, images) {
    const out = [];
    for (let i = 0; i < 2; i++) {
      const {canvas, ctx} = views[i], dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      const s = Math.min(w, h);
      ctx.fillStyle = '#070f1c'; ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(images[i], (w - s) / 2, (h - s) / 2, s, s);
      out.push({ctx, x: (w - s) / 2, y: (h - s) / 2, s});
    }
    return out;
  }
  function paint(time, views) {
    const r = replay, m = r.meta, view = VIEWS[viewState.view], extent = baseExtent(r) / viewState.zoom;
    const t = clamp(time, 0, r.duration), p = particlesAt(t);
    const key = [viewState.scenario, viewState.view, viewState.light, viewState.cExp].join('|');
    if (key !== lastKey) { lastKey = key; startCurve(); }
    const dpr = Math.min(devicePixelRatio || 1, 2), paneSide = Math.round(Math.min(views[0].canvas.clientWidth, views[0].canvas.clientHeight) * dpr);
    const R = rightOptions();
    let teff = null, ph = null;
    if (viewState.right === 'photosphere') {
      ph = photosphere(p, view, phOpts(r, extent, 224));
      teff = new Float32Array(ph.side * ph.side);
      for (let iy = 0; iy < ph.side; iy++) for (let ix = 0; ix < ph.side; ix++) {
        const T = ph.teff[iy * ph.side + ix];
        teff[(gl ? ph.side - 1 - iy : iy) * ph.side + ix] = T > 0 ? Math.log10(T) : 0;  // GL textures start at the bottom row
      }
    }
    const leftOpts = {mode: 0, range: r.ranges.column, contrast: viewState.contrast, lutName: 'density'};
    let panes;
    if (gl) {
      gl.accumulate(p, view, {extent, mass: m.particleMass, hscale: m.displaySmoothingScale, origin: r.origin, tag: r.tag, side: paneSide});
      if (teff) gl.external(teff, ph.side);
      const shots = [leftOpts, R].map((opts, i) => {
        gl.map({...opts, range: opts.mode === 1 ? [opts.range[0] - opts.unitShift, opts.range[1] - opts.unitShift] : opts.range, lutRGBA: LUTS[opts.lutName]});
        const c = cpuCanvas[i];
        if (c.width !== gl.canvas.width) c.width = c.height = gl.canvas.width;
        c.getContext('2d').drawImage(gl.canvas, 0, 0);
        return c;
      });
      panes = paneTransfer(views, shots);
    } else {
      const side = 220, g = projectColumns(p, view, {side, extent, mass: m.particleMass, hscale: m.displaySmoothingScale, origin: r.origin, tag: r.tag});
      let tv = teff;
      if (teff) {
        tv = new Float32Array(side * side);
        for (let iy = 0; iy < side; iy++) for (let ix = 0; ix < side; ix++) tv[iy * side + ix] = teff[Math.floor(iy * ph.side / side) * ph.side + Math.floor(ix * ph.side / side)];
      }
      panes = paneTransfer(views, [leftOpts, R].map((o, i) => { const c = cpuCanvas[i]; c.width = c.height = side; c.getContext('2d').putImageData(cpuMap(g.grid, side, o, tv), 0, 0); return c; }));
    }
    if (viewState.flow) drawFlow(panes[0], p, view, extent);
    let clipped = 0;
    for (let i = 0; i < r.n; i++) {
      const X = view.e1[0] * p.x[i] + view.e1[1] * p.y[i] + view.e1[2] * p.z[i], Y = view.e2[0] * p.x[i] + view.e2[1] * p.y[i] + view.e2[2] * p.z[i];
      if (Math.abs(X) > extent || Math.abs(Y) > extent) clipped++;
    }
    last = {t, ph};
    onChange();
    return {frame: r.interval(t), time: t, clipped};
  }
  // Mass-weighted projected velocity on a coarse grid, drawn as arrows (length = distance moved in 0.25 t_dyn).
  function drawFlow({ctx, x, y, s}, p, view, extent) {
    const G = 22, sum = new Float64Array(3 * G * G);
    for (let i = 0; i < p.x.length; i++) {
      const X = view.e1[0] * p.x[i] + view.e1[1] * p.y[i] + view.e1[2] * p.z[i], Y = view.e2[0] * p.x[i] + view.e2[1] * p.y[i] + view.e2[2] * p.z[i];
      const gx = Math.floor((X + extent) / (2 * extent) * G), gy = Math.floor((extent - Y) / (2 * extent) * G);
      if (gx < 0 || gy < 0 || gx >= G || gy >= G) continue;
      const k = 3 * (gy * G + gx);
      sum[k]++; sum[k + 1] += view.e1[0] * p.vx[i] + view.e1[1] * p.vy[i] + view.e1[2] * p.vz[i]; sum[k + 2] += view.e2[0] * p.vx[i] + view.e2[1] * p.vy[i] + view.e2[2] * p.vz[i];
    }
    const px = s / (2 * extent), unit = s / 500;
    ctx.save(); ctx.strokeStyle = ctx.fillStyle = 'rgba(230,240,255,.85)'; ctx.lineWidth = Math.max(1, unit);
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      const k = 3 * (gy * G + gx);
      if (sum[k] < 4) continue;
      const cx = x + (gx + .5) * s / G, cy = y + (gy + .5) * s / G, dx = sum[k + 1] / sum[k] * 0.25 * px, dy = -sum[k + 2] / sum[k] * 0.25 * px;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      ctx.beginPath(); ctx.moveTo(cx - dx / 2, cy - dy / 2); ctx.lineTo(cx + dx / 2, cy + dy / 2); ctx.stroke();
      const a = Math.atan2(dy, dx), hl = Math.min(6 * unit, len * .4);
      ctx.beginPath(); ctx.moveTo(cx + dx / 2, cy + dy / 2);
      ctx.lineTo(cx + dx / 2 - hl * Math.cos(a - .5), cy + dy / 2 - hl * Math.sin(a - .5)); ctx.lineTo(cx + dx / 2 - hl * Math.cos(a + .5), cy + dy / 2 - hl * Math.sin(a + .5)); ctx.fill();
    }
    ctx.restore();
  }
  function setupCanvas(canvas) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return null;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d'), style = globalThis.getComputedStyle?.(canvas);
    ctx.font = `${Math.round(12 * dpr)}px ${style?.fontFamily || 'sans-serif'}`;
    return {ctx, w, h, dpr, tone: name => style?.getPropertyValue(name).trim() || '#888888'};
  }
  // Colourbars with physical units (code units; solar units for a Sun-like star A).
  function drawBar(canvas, lutName, range, words, label, ticks) {
    words.textContent = label;
    const c = setupCanvas(canvas);
    if (!c) return;
    const {ctx, w, h, dpr, tone} = c, lut = LUTS[lutName], bh = Math.round(h * .36);
    for (let x = 0; x < w; x++) { const j = 4 * Math.round(x / (w - 1) * 255); ctx.fillStyle = `rgb(${lut[j]},${lut[j + 1]},${lut[j + 2]})`; ctx.fillRect(x, 0, 1, bh); }
    ctx.fillStyle = tone('--ink'); ctx.textBaseline = 'top';
    for (const [v, text] of ticks) {
      const x = clamp((v - range[0]) / (range[1] - range[0]), 0, 1) * (w - 1);
      ctx.fillRect(x, bh, 1, 4 * dpr);
      ctx.textAlign = x < 30 * dpr ? 'left' : x > w - 30 * dpr ? 'right' : 'center';
      ctx.fillText(text, x, bh + 6 * dpr);
    }
  }
  function bars(left, right, leftWords, rightWords) {
    const c = replay.ranges.column, lt = [];
    for (let e = Math.ceil(c[0]); e <= Math.floor(c[1]); e++) lt.push([e, pow10(e)]);
    drawBar(left, 'density', c, leftWords, `Column density in M/R² (1 = ${(UNITS.column / 1e11).toFixed(1)}×10¹¹ g/cm² for the Sun)`, lt);
    const R = rightOptions(), rt = [];
    if (R.mode === 1 || R.mode === 3) for (let e = Math.ceil(R.range[0]); e <= R.range[1]; e++) rt.push([e, pow10(e) + ' K']);
    else rt.push([0, R.lutName === 'origin' ? 'star A' : 'core'], [.5, '½'], [1, R.lutName === 'origin' ? 'star B' : 'surface']);
    drawBar(right, R.lutName, R.range, rightWords, R.mode === 1 ? 'Mass-weighted gas temperature' : R.mode === 3 ? 'Effective temperature (estimate)' : R.lutName === 'origin' ? 'Fraction of the column from star B' : 'Initial m(r)/M of the column', rt);
  }
  function drawCurve(canvas, time, words) {
    if (curve) words.textContent = 'Isotropic-equivalent luminosity of the photosphere estimate, set by the hottest resolved surface gas' + (viewState.light ? ', light-travel time on' : '') +
      (curve.done < curve.ts.length ? ' · computing ' + Math.round(100 * curve.done / curve.ts.length) + '%' : '');
    const c = setupCanvas(canvas);
    if (!c || !curve) return;
    const {ctx, w, h, dpr, tone} = c, pad = 52 * dpr, L = Array.from(curve.L.subarray(0, curve.done)).filter(x => x > 0);
    ctx.fillStyle = tone('--soft'); ctx.textBaseline = 'top';
    if (L.length < 2) return;
    const lo = Math.floor(Math.log10(Math.min(...L)) * 2) / 2, hi = Math.ceil(Math.log10(Math.max(...L)) * 2) / 2 + 0.01;
    const X = t => pad + (w - 1.4 * pad) * t / replay.duration, Y = l => h - 22 * dpr - (h - 30 * dpr) * (Math.log10(l) - lo) / (hi - lo);
    ctx.strokeStyle = tone('--line'); ctx.lineWidth = 1;
    const step = Math.max(1, Math.ceil((hi - lo) / Math.max(1, (h / dpr - 24) / 20)));
    for (let e = Math.ceil(lo); e <= hi; e++) {
      ctx.beginPath(); ctx.moveTo(pad, Y(10 ** e)); ctx.lineTo(w - pad * .4, Y(10 ** e)); ctx.stroke();
      if ((e - Math.ceil(lo)) % step === 0) ctx.fillText(pow10(e) + ' L☉', 2 * dpr, Y(10 ** e) - 6 * dpr);
    }
    ctx.fillText('0', pad, h - 15 * dpr); ctx.textAlign = 'right'; ctx.fillText(replay.duration.toFixed(1) + ' t_dyn', w - pad * .4, h - 15 * dpr); ctx.textAlign = 'left';
    ctx.strokeStyle = tone('--curve'); ctx.lineWidth = 1.5 * dpr; ctx.beginPath();
    let pen = false;
    for (let k = 0; k < curve.done; k++) { const l = curve.L[k]; if (!(l > 0)) continue; const x = X(curve.ts[k]), y = Y(l); if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y); pen = true; }
    ctx.stroke();
    ctx.strokeStyle = tone('--ink'); ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(X(time), 2 * dpr); ctx.lineTo(X(time), h - 20 * dpr); ctx.stroke();
  }
  // DOM wiring for the controls in index.html.
  function bindControls(root, rerender, onStatus) {
    status = onStatus;
    const q = s => root.querySelector(s);
    const scen = q('#hydro-scenarios'), viewSel = q('#hydro-view'), right = q('#hydro-right'), contrast = q('#hydro-contrast'), zoom = q('#hydro-zoom');
    const flow = q('#hydro-flow'), light = q('#hydro-light'), cIn = q('#hydro-c'), cOut = q('#hydro-c-value');
    const show = (name, text) => { const it = q('#stat-' + name); it.textContent = text; if (it.parentElement) it.parentElement.hidden = !text; };
    const sync = () => {
      for (const b of scen.children) b.setAttribute('aria-pressed', String(b.dataset.scenario === viewState.scenario));
      viewSel.value = viewState.view; right.value = viewState.right; contrast.value = viewState.contrast; zoom.value = viewState.zoom;
      flow.checked = viewState.flow; light.checked = viewState.light; cIn.value = viewState.cExp; cIn.disabled = !viewState.light;
      q('#hydro-contrast-value').value = viewState.contrast.toFixed(1) + '×'; q('#hydro-zoom-value').value = viewState.zoom.toFixed(1) + '×';
      const c = lightSpeed();
      cOut.value = (viewState.cExp >= .999 ? 'physical: ' : '') + 'c = ' + (c < 10 ? c.toFixed(1) : c.toFixed(0)) + ' √(GM/R)';
      const info = RIGHT[viewState.right];
      document.getElementById('cone-label').textContent = info.label; q('#hydro-right-note').textContent = info.note;
      document.getElementById('model-description').textContent = replay.meta.summary;
    };
    scen.replaceChildren(...manifest.scenarios.map(s => {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.scenario = s.key; b.textContent = s.title;
      b.addEventListener('click', async () => {
        if (s.key === viewState.scenario) return;
        try { await loadScenario(s.key); sync(); rerender(true); } catch (e) { console.error(e); onStatus('Scenario unavailable'); }
      });
      return b;
    }));
    for (const [el, key, conv] of [[viewSel, 'view', String], [right, 'right', String], [contrast, 'contrast', Number], [zoom, 'zoom', Number], [cIn, 'cExp', Number]])
      el.addEventListener('input', () => { viewState[key] = conv(el.value); sync(); rerender(); });
    flow.addEventListener('change', () => { viewState.flow = flow.checked; sync(); rerender(); });
    light.addEventListener('change', () => { viewState.light = light.checked; sync(); rerender(); });
    onChange = () => {
      bars(q('#bar-left'), q('#bar-right'), q('#bar-left-label'), q('#bar-right-label'));
      drawCurve(q('#hydro-curve'), last?.t ?? 0, q('#curve-label'));
      const m = replay.meta, c = m.conservation, t = last?.t ?? 0;
      show('particles', `${m.solverParticles.toLocaleString('en-GB')} (${m.n.toLocaleString('en-GB')} drawn)`);
      show('time', `${t.toFixed(2)} t_dyn, ${(t * UNITS.time / 60).toFixed(0)} min for Sun-like stars`);
      show('energy', `${(c.max_relative_energy_error * 100).toFixed(2)}%`);
      show('luminosity', last?.ph ? `${last.ph.luminosity.toPrecision(2)} L☉` : '');
      show('residual', viewState.light && Number.isFinite(scratch.residual) ? `${scratch.residual.toExponential(0)} t_dyn` : '');
    };
    sync();
    return sync;
  }
  await loadScenario(viewState.scenario);
  return {
    label: 'Gas collision · SPH hydrodynamics',
    get description() { return replay.meta.summary; },
    get duration() { return replay.duration; },
    get meta() { return {n: replay.n, frames: replay.frames}; },
    get playSeconds() { return Math.max(13, replay.duration * 0.8); },
    previewTime: 0, timeUnit: 't_dyn', viewState, bindControls, paint,
    /** What differs from how the lab opens, for a link to it. */
    changes: () => Object.fromEntries(Object.entries({scenario: manifest.default, ...USUAL}).flatMap(([key, usual]) => viewState[key] === usual ? [] : [[key, viewState[key]]])),
  };
}
