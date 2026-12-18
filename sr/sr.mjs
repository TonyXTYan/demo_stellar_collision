/**
 * Lightweight teaching model, not a fluid solver. G=1 in toy dynamics.
 * Two softened cores mutually accelerate; independent luminous tracers
 * evolve in their combined potential. No pressure or tracer self-gravity.
 * Observation is flat spacetime; c is deliberately slowed for legibility.
 */
const H = 1 / 40, NSTEP = 576, START = -2.6;
const OY = -4, OZ = 5, D = Math.sqrt(OY ** 2 + OZ ** 2);
const MASS = 0.73, SOFT2 = 0.32 ** 2, SIZE = 3.55;
const palette = [
  ["#6759ef","#7884ff","#83b3ff","#9fdfff","#d1f5ff"],
  ["#be4264","#e07073","#f3a278","#ffc99e","#fff0c8"],
];
const mix = (a,b,f) => a+(b-a)*f;
function seeded(seed) {
  return () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}
export const SR_PARAMETERS = Object.freeze([
  {key:"impact", label:"Initial transverse offset", min:0, max:2.4, step:0.01, value:1.26},
  {key:"speed", label:"Initial approach speed", min:0.8, max:1.42, step:0.01, value:0.96},
  {key:"massRatio", label:"Amber / blue mass ratio", min:0.55, max:1, step:0.01, value:1},
  {key:"lightSpeed", label:"Illustrative light speed", min:3, max:7, step:0.1, value:3},
].map(Object.freeze));
export function makeSR(options = {}) {
  const {tracers = 1200, srkit = null} = options;
  const parameters = Object.freeze(Object.fromEntries(SR_PARAMETERS.map(({key,min,max,value})=>{
    const input = options[key] === undefined ? value : options[key];
    if(!Number.isFinite(input) || input<min || input>max) throw new RangeError(key+" outside its supported range");
    return [key,input];
  })));
  const {impact,speed,massRatio,lightSpeed:C}=parameters;
  const masses=[2*MASS/(1+massRatio),2*MASS*massRatio/(1+massRatio)];
  if (!Number.isInteger(tracers) || tracers < 2 || tracers > 4000 || tracers % 2) {
    throw new RangeError("tracers must be even, 2–4000");
  }
  const n = tracers + 2, grid = new Float32Array((NSTEP+1)*n*3);
  const arrival = new Float32Array((NSTEP+1)*n);
  const x = new Float64Array(n), y = x.slice(), z = x.slice();
  const u = x.slice(), v = x.slice(), w = x.slice();
  const rng = seeded(0xfae35809);
  const styles = new Array(n), half = tracers/2;
  for (let k=0;k<2;k++) {
    const sign = k ? -1 : 1;
    const offset = 2*masses[1-k]/(2*MASS)*sign;
    x[k] = -3.18*offset; y[k] = impact/2*offset; z[k] = 0.13*offset;
    u[k] = speed/2*offset; v[k] = -0.018*offset; w[k] = 0.015*offset;
    // Illustrative opaque surfaces, independent of the softened gravity scale.
    styles[k] = {s:0.58*Math.cbrt(masses[k]/MASS)/SIZE,c:palette[k][4],a:1,surface:k?"amber":"blue"};
    for (let j=0;j<half;j++) {
      const i=2+k*half+j;
      const rr=.06+.82*rng()**1.65, phi=2*Math.PI*rng(), nz=2*rng()-1, nn=Math.sqrt(1-nz*nz);
      const cp=Math.cos(phi), sp=Math.sin(phi), th=2*Math.PI*rng();
      const ux=nn*cp, uy=nn*sp;
      // Uniform orbital planes and phases, initially in circular Plummer orbits.
      const vc=Math.sqrt(masses[k]*rr*rr / ((rr*rr+SOFT2)**1.5));
      const ct=Math.cos(th), st=Math.sin(th);
      x[i]=x[k]+rr*ux; y[i]=y[k]+rr*uy; z[i]=z[k]+rr*nz;
      u[i]=u[k]+vc*(-sp*ct+nz*cp*st);
      v[i]=v[k]+vc*(cp*ct+nz*sp*st); w[i]=w[k]-vc*nn*st;
      const hot=Math.min(4, Math.floor((1-rr)/0.19));
      styles[i]={s:(0.0024+0.005*rng()**4)*(1.18-0.24*rr),c:palette[k][hot],a:0.10+0.29*rng()*(1-0.52*rr)};
    }
  }
  function kick(h) {
    for (let i=0;i<n;i++) {
      let ax=0, ay=0, az=0;
      for (let k=0;k<2;k++) if(i!==k) {
        const dx=x[k]-x[i], dy=y[k]-y[i], dz=z[k]-z[i];
        const r2=dx*dx+dy*dy+dz*dz+SOFT2;
        const f = masses[k]/(r2*Math.sqrt(r2));
        ax+=dx*f; ay+=dy*f; az+=dz*f;
      }
      u[i]+=h*ax; v[i]+=h*ay; w[i]+=h*az;
    }
  }
  let maxSpeed=0, closestCoreDistance=Infinity, minArrivalGap=Infinity;
  const observerWL=srkit?.Worldline.from([{kind:"rest",t0:-10,t1:40,P:[0,OY/C,OZ/C]}]);
  const events=observerWL ? new Float64Array(4*n) : null;
  try {
  for (let j=0;j<=NSTEP;j++) {
    const t=START+j*H;
    for (let i=0;i<n;i++) {
      const ij=j*n+i, l=3*ij;
      grid[l]=x[i];grid[l+1]=y[i];grid[l+2]=z[i];
      // Delay relative to the centre of the scene, not absolute optical travel time.
      if(events) {
        const b=4*i;
        events[b]=t; events[b+1]=grid[l]/C; events[b+2]=grid[l+1]/C; events[b+3]=grid[l+2]/C;
      } else {
        arrival[ij]=t+(Math.sqrt(grid[l]**2+(grid[l+1]-OY)**2+(grid[l+2]-OZ)**2)-D)/C;
      }
      if(j>0) {
        const h=3*n;
        maxSpeed=Math.max(maxSpeed,Math.hypot(grid[l]-grid[l-h],grid[l+1]-grid[l-h+1],grid[l+2]-grid[l-h+2])/H);
      }
    }
    if(events) {
      const times=observerWL.coneBatch(events);
      for(let i=0;i<n;i++) arrival[j*n+i]=times[i]-D/C;
    }
    if(j>0) {
      for(let i=0;i<n;i++) minArrivalGap=Math.min(minArrivalGap,arrival[j*n+i]-arrival[(j-1)*n+i]);
    }
    closestCoreDistance=Math.min(closestCoreDistance,Math.hypot(x[0]-x[1],y[0]-y[1],z[0]-z[1]));
    if(j===NSTEP) break;
    kick(H/2);
    for(let i=0;i<n;i++) { x[i]+=H*u[i];y[i]+=H*v[i];z[i]+=H*w[i]; }
    kick(H/2);
  }
  } finally { observerWL?.free(); }
  if (!(maxSpeed<C && minArrivalGap>0)) throw new Error("Tracers must remain subluminal in the optical toy units");
  const duration=9.4;
  if([...arrival.subarray(0,n)].some(t=>t>=0) || [...arrival.subarray(NSTEP*n)].some(t=>t<=duration)) {
    throw new Error("Trajectory history does not bracket the playback");
  }
  // Solve the light-cone intersection exactly on the linearly interpolated
  // trajectory segment. Float32 arrival grid is only the segment lookup.
  function emit(t,i) {
    let lo=0, hi=NSTEP;
    while(hi-lo>1) {
      const mid=(hi+lo)>>>1;
      if(arrival[mid*n+i]<=t)lo=mid;else hi=mid;
    }
    const l=3*(lo*n+i), r=l+3*n, t0=START+lo*H;
    const qx=grid[l]/C, qy=(grid[l+1]-OY)/C, qz=(grid[l+2]-OZ)/C;
    const vx=(grid[r]-grid[l])/(H*C), vy=(grid[r+1]-grid[l+1])/(H*C), vz=(grid[r+2]-grid[l+2])/(H*C);
    const T=t+D/C-t0, R=Math.sqrt(qx*qx+qy*qy+qz*qz);
    const a=1-vx*vx-vy*vy-vz*vz, b=T+qx*vx+qy*vy+qz*vz, d=(T-R)*(T+R);
    const s=d/(b+Math.sqrt(Math.max(0,b*b-a*d)));
    return [l,Math.max(0,Math.min(1,s/H)),t0+s];
  }
  function project(px,py,pz,style) {
    const depth=(OY*py+OZ*pz)/D;
    const f=(D/(D-depth))/SIZE;
    const sx=px*f, sy=(OZ*py-OY*pz)*f/D;
    const margin=style.surface?style.s*f*SIZE:0;
    if (!(depth<D) || Math.abs(sx)>1+margin || Math.abs(sy)>1+margin) return null;
    return {x:sx,y:sy,s:style.s*f*SIZE,c:style.c,a:style.a,
      ...(style.surface?{surface:style.surface,depth}:{})};
  }
  function frame(t,observed=false) {
    t=Math.max(0,Math.min(duration,t));
    const out=[], discs=[];
    const k=(t-START)/H, j=Math.floor(k), frac=k-j;
    // Draw opaque discs over the test particles and depth-sort the two discs.
    for(let ii=0;ii<n;ii++) {
      const i=(ii+2)%n;
      let l=3*(j*n+i), f=frac;
      if(observed) [l,f]=emit(t,i);
      const r=l+3*n, s=styles[i];
      const pt=project(mix(grid[l],grid[r],f),mix(grid[l+1],grid[r+1],f),mix(grid[l+2],grid[r+2],f),s);
      if(pt) (pt.surface?discs:out).push(pt);
    }
    discs.sort((a,b)=>a.depth-b.depth);
    return out.concat(discs);
  }
  /** Adapter for comparison with SRKit's exact segment and cone oracle. */
  function diagnostic(t,i) {
    if(!(t>=0 && t<=duration) || !Number.isInteger(i) || i<0 || i>=n) throw new RangeError("sample");
    const [l,f,te]=emit(t,i), r=l+3*n, j=Math.floor(l/(3*n));
    const p0=Array.from(grid.subarray(l,l+3));
    const V=p0.map((p,k)=>(grid[r+k]-p)/H);
    const sample=p0.map((p,k)=>mix(p,grid[r+k],f));
    return {te,tArrival:t+D/C,t0:START+j*H,t1:START+(j+1)*H,p0,V,sample,observer:[0,OY,OZ],c:C};
  }
  return {
    label:"Ordinary stars · SR optics",
    description:"Bright discs are illustrative stellar surfaces; the faint trails are pressureless tidal tracers. The observer view samples their past light cone at a reduced light speed. No shocks, gas pressure, or merger remnant.",
    duration,frame,diagnostic,parameters,
    stats:Object.freeze({arrivalBackend:srkit?'SRKit WASM coneBatch':'JS static-observer analytic',tracers,steps:NSTEP,cacheBytes:grid.byteLength+arrival.byteLength,maxSpeedOverC:maxSpeed/C,closestCoreDistance,minArrivalGap}),
  };
}
