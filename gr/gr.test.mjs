import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { makeGR, makeRayTable, retardedImage } from './gr.mjs';

const ref = JSON.parse(readFileSync(new URL('./gr-oracle.json',import.meta.url)));
const tables=new Map();
let bErr=0,tErr=0;
for(const {radius,phi,b,delay} of ref) {
  if(!tables.has(radius))tables.set(radius,makeRayTable(radius));
  const actual=tables.get(radius).sample(phi);
  bErr=Math.max(bErr, Math.abs(actual.b-b));
  tErr=Math.max(tErr, Math.abs(actual.delay-delay));
}
assert(bErr<.001, 'b error: '+bErr);
assert(tErr<.001, 'time error: '+tErr);
for(const [r,table] of tables) {
  const radial=45-r+2*Math.log(43/(r-2));
  assert.equal(table.sample(0).b,0);
  assert.equal(table.sample(0).delay,radial);
  assert.ok(table.limit>2*Math.PI);
  for(const t of [-100,0,47,110,300]) {
    const ring={r,tilt:1.2,omega:r**-1.5,table};
    for(const phase of [0.1,.7,2,4]) {
      const direct=retardedImage(ring,{phase},t,0,radial);
      const secondary=retardedImage(ring,{phase},t,1,radial);
      for(const {ray,tEmit} of [direct,secondary])assert.ok(Math.abs(tEmit+ray.delay-t-radial)<1e-4);
      assert.ok(secondary.tEmit<direct.tEmit);
    }
  }
}
const demo=makeGR();
for(let t=0;t<=demo.duration;t+=7) {
  const scene=demo.frame(t,false),image=demo.frame(t,true);
  assert.equal(scene.length,126);
  assert.equal(image.length,251);
  for(const {x,y,s,a} of scene.concat(image)){
    assert.ok(Number.isFinite(x)&&Math.abs(x)<1);
    assert.ok(Number.isFinite(y)&&Math.abs(y)<1);
    assert.ok(s>0&&s<1&&a>=0&&a<=1);
  }
}
console.log('GR PASS; 33 independent null-geodesic reference pairs, max errors', {bErr,tErr});
for(const inclination of [25,85]) for(const innerRadius of [6.2,7.5]) {
  const both=makeGR({inclination,innerRadius}), primary=makeGR({inclination,innerRadius,secondary:false});
  for(const t of [0,41,114]) {
    const b=both.frame(t,true),p=primary.frame(t,true);
    assert.equal(p.length,126);
    assert.deepEqual(p,[b[0],...b.slice(126)]);
    assert.ok(b.every(({x,y})=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x)<1&&Math.abs(y)<1));
    assert.notDeepEqual(demo.frame(t,false),both.frame(t,false));
  }
}
assert.deepEqual(makeGR({inclination:-50,innerRadius:100}).frame(17,true),
  makeGR({inclination:25,innerRadius:7.5}).frame(17,true));
assert.deepEqual(makeGR({inclination:NaN,secondary:'false'}).frame(17,true),demo.frame(17,true));
