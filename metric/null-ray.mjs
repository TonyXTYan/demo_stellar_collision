// Coordinates [t,x,y,z], covariant momentum p_mu; signature (-,+,+,+), c=G=1.
// sample(x) -> {inverse: 16 row-major entries, gradient: 64 entries,
// flat as gradient[(coordinate*4+row)*4+col]} or null outside the valid domain.
// The provider owns chart, units, AMR interpolation and boundary/mask quality.
function derivative(state, sample) {
  const fields = sample(state.subarray(0,4));
  if (!fields) return null;
  const { inverse, gradient } = fields;
  const d = new Float64Array(8);
  for (let mu=0; mu<4; mu++) for (let j=0; j<4; j++) {
    const pj = state[4+j];
    d[mu] += inverse[4*mu+j]*pj;
    for (let k=0; k<4; k++) d[4+mu] -= .5*gradient[16*mu+4*j+k]*pj*state[4+k];
  }
  return d.every(Number.isFinite) ? d : null;
}
export function hamiltonian(state, sample) {
  const m = sample(state.subarray(0,4))?.inverse;
  if (!m) return NaN;
  let h=0;
  for (let j=0;j<4;j++) for(let k=0;k<4;k++) h+=.5*m[4*j+k]*state[4+j]*state[4+k];
  return h;
}
export function rayStep(state, ds, sample) {
  if (!(state instanceof Float64Array) || state.length!==8 || !state.every(Number.isFinite)
      || !Number.isFinite(ds) || ds===0) throw new TypeError("finite 8-state and non-zero affine step required");
  const tmp=new Float64Array(8);
  const at=(d,f)=>{for(let i=0;i<8;i++) tmp[i]=state[i]+ds*f*d[i]; return derivative(tmp,sample);};
  const a=derivative(state,sample); if(!a) return null;
  const b=at(a,.5); if(!b) return null;
  const c=at(b,.5); if(!c) return null;
  const d=at(c,1); if(!d) return null;
  const next=Float64Array.from(state,(v,i)=>v+ds*(a[i]+2*b[i]+2*c[i]+d[i])/6);
  return next.every(Number.isFinite) && sample(next.subarray(0,4)) ? next : null;
}
