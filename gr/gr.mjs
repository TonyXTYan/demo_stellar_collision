// Schwarzschild null geodesics with a finite, static observer; G=c=M=1.
// Independently implemented browser solver using the same image-order convention
// as GRKit's grkit-schwarzschild::Schwarzschild::image. No GRKit JS runtime assumed.
const R = 45, SCALE = 3.52, BC = 3*Math.sqrt(3);
const f = r => 1-2/r;
const bTurn = r => r/Math.sqrt(f(r));
const scale = Math.sqrt(f(R))/R;
const projection = b => SCALE * Math.tan(Math.asin(b*scale));

// Generate Gauss-Legendre nodes and weights on [0,1].
function rule(n) {
  const xs = [], ws = [];
  for (let i=0;i<n;i++) {
    let z = Math.cos(Math.PI*(i+.75)/(n+.5)), dp = 0;
    for (let k=0;k<12;k++) {
      let p = 1, q = 0;
      for (let j=1;j<=n;j++) [p,q] = [((2*j-1)*z*p-(j-1)*q)/j,p];
      dp = n*(z*p-q)/(z*z-1);
      const step = p/dp;
      z -= step;
      if (Math.abs(step)<1e-15) break;
    }
    xs.push((1+z)/2); ws.push(1/((1-z*z)*dp*dp));
  }
  return {xs,ws};
}
const quadrature = rule(64);
function integral(b, r0, far, {xs,ws}) {
  const maxQ = Math.sqrt(1-r0/far), k=(b/bTurn(r0))**2, m=2/r0;
  let phi=0, delay=0;
  for(let i=0;i<xs.length;i++) {
    const q=maxQ*xs[i], u=1-q*q;
    // 1-b²f(r)/r², evaluated without cancellation at the grazing endpoint.
    const delta=1-k+k*q*q*((1+u)-m*(1+u+u*u))/(1-m);
    const d=2*q*maxQ*ws[i]/Math.sqrt(delta);
    phi+=d*b/r0;
    delay+=d*r0/(u*u*(1-m*u));
  }
  return [phi,delay];
}
const radial = (near,far) => far-near+2*Math.log((far-2)/(near-2));

export function makeRayTable(emitRadius, {count=416, nodes=64}={}) {
  if (!(emitRadius>6 && emitRadius<R) || !Number.isInteger(count) || count<2 || !Number.isInteger(nodes) || nodes<2)
    throw new RangeError('invalid Schwarzschild orbit radius or table resolution');
  const quad=nodes===64?quadrature:rule(nodes), data=[], bound=bTurn(emitRadius);
  let min=Infinity,max=-Infinity;
  function push(phi,delay,b) {
    data.push({phi,delay,b}); min=Math.min(min,delay); max=Math.max(max,delay);
  }
  push(0,radial(emitRadius,R),0);
  for(let i=1;i<=count;i++) {
    const s = i/count;
    // Cosine samples the rapidly varying inverse near a grazing ray.
    const b=bound*Math.sin(s*Math.PI/2);
    const [phi,delay]=integral(b,emitRadius,R,quad);
    push(phi,delay,b);
  }
  for(let i=1;i<=count && data.at(-1).phi<7;i++) {
    const rP=3+(emitRadius-3)*Math.exp(-10*(i/count)**2), b=bTurn(rP);
    const [a,t]=integral(b,rP,emitRadius,quad), [aa,tt]=integral(b,rP,R,quad);
    push(a+aa,t+tt,b);
  }
  return {
    min,max,limit:data.at(-1).phi,
    sample(phi) {
      if (!(phi>=0 && phi<=data.at(-1).phi)) return null;
      let lo=0,hi=data.length-1;
      while(hi-lo>1){const m=(lo+hi)>>1;if(data[m].phi<phi)lo=m;else hi=m;}
      const a=data[lo],b=data[hi], u=(phi-a.phi)/(b.phi-a.phi);
      return {b:a.b+(b.b-a.b)*u,delay:a.delay+(b.delay-a.delay)*u};
    }
  };
}

function phasePosition(r, tilt, phase) {
  return [r*Math.cos(phase),r*Math.sin(phase)*Math.cos(tilt),r*Math.sin(phase)*Math.sin(tilt)];
}
const shadow = projection(BC);
const stateAt = (ring, tracer, t) => phasePosition(ring.r,ring.tilt,tracer.phase+t*ring.omega);
const angleFor = (obs,order) => order?2*Math.PI-obs:obs;

// tObs is shifted by a fixed calibration flight time; the flight-time solve is causal.
export function retardedImage(ring,tracer,tObs,order,reference) {
  let lo=tObs+reference-ring.table.max,hi=tObs+reference-ring.table.min;
  function at(t) {
    const v=stateAt(ring,tracer,t);
    const theta=Math.atan2(Math.hypot(v[0],v[1]),v[2]);
    return {v,ray:ring.table.sample(angleFor(theta,order))};
  }
  for(let i=0;i<21;i++) {
    const mid=(lo+hi)/2;
    if(mid+at(mid).ray.delay<tObs+reference)lo=mid;else hi=mid;
  }
  const tEmit=(lo+hi)/2;
  return {...at(tEmit),tEmit};
}

// Frequency ratio g = nu_obs/nu_emit for a static observer at r_o = R and a circular-geodesic emitter at r with
// angular velocity Omega = r^(-3/2) about its orbit normal (a = 0 case of GRKit's shift::g_stationary):
// g = u^t_obs / (u^t_emit (1 - Omega lambda)), u^t_obs = 1/sqrt(1-2/R), u^t_emit = 1/sqrt(1-3/r), lambda = L_z/E.
export function redshift(r, lambda) {
  return Math.sqrt(1 - 3 / r) / (Math.sqrt(1 - 2 / R) * (1 - lambda * r ** -1.5));
}
// lambda for an image: impact parameter b times the component of the photon's angular momentum direction along
// the orbit normal. The photon lies in the plane of the hole, emitter and observer (+z); the direct image
// sweeps from the emitter towards the observer, the opposite-side image the other way round.
export function photonLambda(v, normal, b, order) {
  const r = Math.hypot(v[0], v[1], v[2]), cx = v[1] / r, cy = -v[0] / r, s = Math.hypot(cx, cy);  // (v/r) x z
  if (s < 1e-12) return 0;
  return (order ? -1 : 1) * b * (cx * normal[0] + cy * normal[1]) / s;
}
// Approximate sRGB of a blackbody (Tanner Helland's fit to CIE data, 1000 K to 40 000 K); display only.
export function blackbodyColor(T) {
  const t = Math.max(1000, Math.min(40000, T)) / 100, c = x => Math.round(Math.max(0, Math.min(255, x)));
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return '#' + [r, g, b].map(x => c(x).toString(16).padStart(2, '0')).join('');
}

export const grParameters = Object.freeze([
  Object.freeze({key:'inclination',label:'Orbit inclination',min:25,max:85,step:1,default:69,unit:'°'}),
  Object.freeze({key:'innerRadius',label:'Inner orbital radius',min:6.2,max:7.5,step:0.1,default:6.8,unit:'GM/c²'}),
  Object.freeze({key:'secondary',label:'Show secondary image',type:'checkbox',default:true}),
  Object.freeze({key:'shift',label:'Redshift and beaming',type:'checkbox',default:true,help:'Colour: blackbody at g × 6500 K. Brightness ∝ g⁴ (bolometric surface brightness).'}),
]);
function setting(params,entry) {
  const v=params?.[entry.key];
  if(entry.type==='checkbox') return typeof v==='boolean'?v:entry.default;
  return Number.isFinite(v)?Math.max(entry.min,Math.min(entry.max,v)):entry.default;
}
export function makeGR(params={}) {
  const [inclination,innerRadius,secondary,shift]=grParameters.map(entry=>setting(params,entry));
  const tiltShift=(inclination-69)*Math.PI/180;
  const rings=[
    {r:innerRadius,tilt:1.18,n:34,c:'#ffd194'},
    {r:8.6,tilt:1.20,n:42,c:'#f77d52'},
    {r:10.1,tilt:1.22,n:49,c:'#b34165'},
  ].map((ring,j)=>({...ring,tilt:ring.tilt+tiltShift,omega:ring.r**-1.5,table:makeRayTable(ring.r),
    normal:[0,-Math.sin(ring.tilt+tiltShift),Math.cos(ring.tilt+tiltShift)],g0:redshift(ring.r,0),
    tracers:Array.from({length:ring.n},(_,i)=>({phase:2*Math.PI*i/ring.n+.11*j+.012*Math.sin(i*7),w:.47+.44*Math.sin(i*1.53+j)**2}))}));
  const reference=radial(8,R);
  const dot=(x,y,s,c,a)=>({x,y,s,c,a});
  return {
    label:'GR • Black-hole remnant',
    description:`Stationary Schwarzschild control, not a merger. Test emitters orbit; the observed view traces the ${secondary?'primary and secondary images':'primary image'} with path-dependent arrival time.${shift?' Each image is coloured by its frequency ratio g (gravitational and Doppler shift together) and its brightness scales as g⁴.':' Colours and sizes are illustrative.'}`,
    duration:114,
    timeUnit:'GM/c³',
    sceneLabel:'Orbiting emitters at one coordinate time',
    observedLabel:secondary?'Two lensed images at one arrival time':'Primary image at one arrival time',
    frame(t,observed) {
      if (!Number.isFinite(t)) throw new RangeError('invalid frame time');
      const base=[dot(0,0,observed?shadow:SCALE*2/R,'#08090f',1)];
      // True areal horizon radius for the schematic; critical angular radius for the observed shadow.
      const faint=[], bright=[];
      for(const ring of rings) for(const tracer of ring.tracers) {
        if(!observed) {
          const v=stateAt(ring,tracer,t);
          bright.push(dot(v[0]*SCALE/R,v[1]*SCALE/R,.011,ring.c,tracer.w));
          continue;
        }
        for(let order=0;order<=(secondary?1:0);order++) {
          const {v,ray}=retardedImage(ring,tracer,t,order,reference);
          const rho=Math.hypot(v[0],v[1]), d=(order?-1:1)*projection(ray.b)/rho;
          if(shift){
            const g=redshift(ring.r,photonLambda(v,ring.normal,ray.b,order)), boost=(g/ring.g0)**4;
            (order?faint:bright).push(dot(v[0]*d,v[1]*d,order?.008:.014,blackbodyColor(6500*g),Math.min(1,tracer.w*(order?.32:.62)*boost)));
          } else (order?faint:bright).push(dot(v[0]*d,v[1]*d,order?.008:.014,order?'#eead7f':ring.c,tracer.w*(order?.32:1)));
        }
      }
      return base.concat(faint,bright);
    }
  };
}
