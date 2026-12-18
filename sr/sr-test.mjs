import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {makeSR} from './sr.mjs';
const require=createRequire(import.meta.url);
const bundle=process.env.SRKIT_BUNDLE;
let srkit;
if(bundle) {await import(resolve(bundle)); srkit=globalThis.SRKit??require(resolve(bundle));}
const s=makeSR();
assert.ok(s.stats.closestCoreDistance<0.5);
assert.ok(s.stats.maxSpeedOverC<1);
const opening=s.frame(s.previewTime??4,false);
const discs=opening.filter(p=>p.surface);
assert.equal(discs.length,2);
assert.deepEqual(new Set(discs.map(p=>p.surface)),new Set(["blue","amber"]));
assert.ok(discs.every(p=>p.a===1&&p.s>.10));
assert.deepEqual(opening.slice(-2),discs);
assert.ok(discs[0].depth<=discs[1].depth);
let residual=0, oracle=0, temporal=0;
for(let j=0;j<=40;j++) {
  const t=s.duration*j/40;
  const coordinate=s.frame(t,false), observed=s.frame(t,true);
  assert.ok(coordinate.length>300 && observed.length>300);
  assert.notDeepEqual(coordinate,observed);
  for(const p of [...coordinate,...observed]) {
    const margin=p.surface?p.s:0;
    assert.ok(Math.abs(p.x)<=1+margin && Math.abs(p.y)<=1+margin && p.a>=0 && p.a<=1 && p.s>0);
    assert.match(p.c,/^#[0-9a-f]{6}$/);
  }
  for(let i=0;i<=1201;i+=17) {
    const d=s.diagnostic(t,i), dist=Math.hypot(...d.sample.map((p,k)=>p-d.observer[k]));
    residual=Math.max(residual,Math.abs(d.te+dist/d.c-d.tArrival));
    temporal=Math.max(temporal,Math.abs(d.te-t));
    if(srkit) {
      const natural=p=>p.map(x=>x/d.c);
      const seg={kind:"lin",t0:d.t0,t1:d.t1,P0:natural(d.p0),V:natural(d.V)};
      const line=srkit.Worldline.from([seg]);
      try {oracle=Math.max(oracle,Math.abs(line.send(d.tArrival,natural(d.observer))-d.te));}
      finally {line.free();}
    }
  }
}
assert.ok(residual<1e-6, String(residual));
if(srkit) {
  assert.ok(oracle<1e-6,String(oracle));
  const kit=makeSR({srkit});
  for(let i=0;i<=24;i++) {
    const t=s.duration*i/24;
    assert.deepEqual(kit.frame(t,true),s.frame(t,true));
  }
}
console.log({residual,oracle:srkit?oracle:'SRKit unavailable',maximumRetiming:temporal,...s.stats});
const quant=(a,p)=>[...a].sort((a,b)=>a-b)[Math.floor(p*(a.length-1))];
function bench(fr, n) {
  const ar=[];
  for(let i=0;i<n;i++) {const t=performance.now();fr(i);ar.push(performance.now()-t);}
  return {n,medianMs:quant(ar,.5),p95Ms:quant(ar,.95)};
}
for(let i=0;i<80;i++) s.frame(s.duration*i/80,true);
console.log({jsInit:bench(()=>makeSR(),8),wasmInit:srkit?bench(()=>makeSR({srkit}),8):null,
  coordinate:bench(i=>s.frame(s.duration*Math.sin(i*45.6)**2,false),600),
  observer:bench(i=>s.frame(s.duration*Math.sin(i*45.6)**2,true),600)});
