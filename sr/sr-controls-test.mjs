import assert from 'node:assert/strict';
import {makeSR,SR_PARAMETERS} from './sr.mjs';
const values=Object.fromEntries(SR_PARAMETERS.map(d=>[d.key,d.value]));
const base=makeSR();
const explicit=makeSR(values);
assert.deepEqual(base.frame(4,true),explicit.frame(4,true));
for (const spec of SR_PARAMETERS) {
  assert.throws(()=>makeSR({[spec.key]:spec.max+1}),RangeError);
  assert.throws(()=>makeSR({[spec.key]:NaN}),RangeError);
  assert.notDeepEqual(makeSR({[spec.key]:spec.value===spec.min?spec.max:spec.min}).frame(4,true), base.frame(4,true));
}
let vmax=0;
for(let bits=0;bits<16;bits++){
  const settings=Object.fromEntries(SR_PARAMETERS.map((d,j)=>[d.key,bits&(1<<j)?d.max:d.min]));
  const scene=makeSR(settings);
  vmax=Math.max(vmax,scene.stats.maxSpeedOverC);
  assert.ok(scene.stats.minArrivalGap>0);
  for(const t of [0,4,scene.duration]) {
    assert.ok(scene.frame(t,true).length>0);
    for(let i=0;i<1202;i+=45){
      const d=scene.diagnostic(t,i);
      assert.ok(Math.abs(d.te+Math.hypot(...d.sample.map((v,j)=>v-d.observer[j]))/d.c-d.tArrival)<1e-6);
    }
  }
}
console.log('16 setting corners, three playback times each; max |v|/c:',vmax);
