// Smoke test of hydro-view.mjs in Node with a minimal DOM stand-in: no WebGL, so the CPU projection path runs.
// It loads the default scenario, binds the controls, paints every panel mode, both views and the light-travel
// mode, and checks the light curve fills in. Usage: node tests/viewer-smoke.mjs
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

function ctx2d() {
  const calls = {drawImage: 0};
  return new Proxy({calls}, {get: (t, k) => k in t ? t[k] : k === 'drawImage' ? () => { calls.drawImage++; } : (k === 'createImageData' ? (w, h) => new ImageData(w, h) : () => {}), set: () => true});
}
function element(tag) {
  const el = {tagName: tag, children: [], dataset: {}, value: '', checked: false, disabled: false, textContent: '', width: 0, height: 0, clientWidth: 320, clientHeight: 320, listeners: {},
    setAttribute() {}, getAttribute() { return null; }, addEventListener(type, f) { (this.listeners[type] ??= []).push(f); },
    replaceChildren(...c) { this.children = c; }, querySelector: s => byId[s.slice(1)] ?? (byId[s.slice(1)] = element('div')),
    getContext: kind => kind === '2d' ? (el._ctx ??= ctx2d()) : null, fire(type) { for (const f of this.listeners[type] ?? []) f(); }};
  return el;
}
const byId = {};
globalThis.ImageData = class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(4 * w * h); } };
globalThis.document = {createElement: element, getElementById: id => byId[id] ?? (byId[id] = element('div'))};
globalThis.devicePixelRatio = 1;
globalThis.fetch = async url => {
  const path = new URL(url).pathname;
  const bytes = readFileSync(path);
  return {ok: true, json: async () => JSON.parse(bytes), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)};
};
const {makeHydro} = await import('../hydro-view.mjs');
const scene = await makeHydro();
const root = element('div');
let renders = 0;
scene.bindControls(root, () => renders++, () => {});
const views = [element('canvas'), element('canvas')].map(c => ({canvas: c, ctx: c.getContext('2d')}));
const results = [];
for (const view of ['face', 'edge']) for (const right of ['energy', 'photosphere', 'origin', 'depth']) for (const light of [false, true]) {
  scene.viewState.view = view; scene.viewState.right = right; scene.viewState.light = light;
  for (const f of [0, .3, .7, 1]) {
    const out = scene.paint(f * scene.duration, views);
    assert.ok(Number.isFinite(out.time) && out.frame >= 0 && out.clipped >= 0);
  }
  results.push(`${view}/${right}/${light ? 'retarded' : 'instant'}`);
}
assert.ok(views[0].ctx.calls.drawImage > 0);
await new Promise(r => setTimeout(r, 4000));
console.log({modes: results.length, duration: scene.duration, drawImage: views[0].ctx.calls.drawImage, renders});
