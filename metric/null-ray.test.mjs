import { test } from "node:test";
import assert from "node:assert/strict";
import { rayStep, hamiltonian } from "./null-ray.mjs";
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b} at ${tol}`);
function linearScale([t]) {
  // FLRW toy metric ds^2=-dt^2+(1+t)^2(dx^2+dy^2+dz^2).
  if(t<=-.5 || t>2) return null;
  const grad=new Float64Array(64), inv=new Float64Array(16), a=1+t;
  inv[0]=-1;
  for(const q of [5,10,15]) {inv[q]=1/a**2;grad[q]=-2/a**3;}
  return {inverse:inv,gradient:grad};
}
test("FLRW past ray: coordinate curve, null constraint and nonconserved photon energy",()=>{
  let s=new Float64Array([1,0,0,0,-.5,1,0,0]);
  near(hamiltonian(s,linearScale),0);
  for(let n=0;n<150;n++) {
    s=rayStep(s,-.01,linearScale);
    near(s[1],Math.log((1+s[0])/2));
    near(-s[4],1/(1+s[0]));
    near(hamiltonian(s,linearScale),0);
    near(s[5],1);
  }
  // Analytic affine relation: (1+t)^2=4+2*lambda.
  near(s[0],0);
  near(s[1],-Math.log(2));
});
test("out-of-domain steps stop, rather than extrapolate a missing snapshot",()=>{
  const s=new Float64Array([0,0,0,0,-1,1,0,0]);
  assert.equal(rayStep(s,-1,linearScale),null);
  assert.equal(s[0],0);
});
