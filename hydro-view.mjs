// Replay-only viewer. Projection uses equal-mass particles and a fixed,
// normalized 2-D Gaussian display kernel. This is not radiative transfer.
const SIDE=224;
const FIELDS=['x','y','z','rho','u'];
const HIGH_DENSITY=[[7,15,28],[25,46,86],[49,115,155],[117,218,204],[235,250,227]];
const HEAT=[[9,14,33],[41,23,88],[117,43,125],[231,91,91],[255,213,141],[255,250,219]];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

function palette(stops) {
  const rgb=new Uint8Array(256*3);
  for(let i=0;i<256;i++){
    const z=i*(stops.length-1)/255,j=Math.min(stops.length-2,Math.floor(z)),f=z-j;
    for(let c=0;c<3;c++)rgb[i*3+c]=Math.round(stops[j][c]+f*(stops[j+1][c]-stops[j][c]));
  }
  return rgb;
}
const densityPalette=palette(HIGH_DENSITY), heatPalette=palette(HEAT);

async function get(url, kind) {
  const response=await fetch(url);
  if(!response.ok)throw Error('Hydro replay unavailable: '+response.status);
  return response[kind]();
}

function metadata(meta) {
  const {version,n,frames,dt,duration}=meta;
  if(version!==1 || !Number.isSafeInteger(n) || n<2 || n%2 || !Number.isSafeInteger(frames) || frames<2 ||
     !Number.isFinite(dt) || dt<=0 || !Number.isFinite(duration) || duration<=0 ||
     !Array.isArray(meta.fields) || meta.fields.length!==FIELDS.length || FIELDS.some((name,i)=>name!==meta.fields[i]) ||
     n*frames*FIELDS.length*4>128*1024*1024)throw Error('Invalid hydro replay metadata');
  if(Math.abs(duration-dt*(frames-1))>Math.max(1e-6,dt*.001))throw Error('Hydro replay times are inconsistent');
  return meta;
}

function littleFloats(buffer,length) {
  if(buffer.byteLength!==length*4)throw Error('Hydro replay size does not match its metadata');
  const result=new Float32Array(buffer);
  if(new Uint8Array(new Uint16Array([1]).buffer)[0]!==1){
    const data=new DataView(buffer);
    for(let i=0;i<length;i++)result[i]=data.getFloat32(i*4,true);
  }
  return result;
}

function canvasOf(size) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  return {canvas,ctx,pixels:ctx.createImageData(size,size)};
}

export async function makeHydro() {
  const meta=metadata(await get(new URL('./hydro/replay.json',import.meta.url),'json'));
  const {n,frames,dt,duration}=meta;
  const length=n*frames*FIELDS.length;
  let payload;
  if(meta.chunks!==undefined){
    const parts=meta.chunks;
    if(!Array.isArray(parts)||!parts.length||parts.length>512||
      parts.some(name=>typeof name!=='string'||!/^frames[-.a-zA-Z0-9]+$/.test(name))||new Set(parts).size!==parts.length)throw Error('Invalid hydro replay chunk manifest');
    const combined=new Uint8Array(length*4);
    for(let i=0,offset=0;i<parts.length;){
      const group=parts.slice(i,i+5);
      const buffers=await Promise.all(group.map(name=>get(new URL('./hydro/'+name,import.meta.url),'arrayBuffer')));
      for(const bytes of buffers){
        if(offset+bytes.byteLength>combined.byteLength)throw Error('Hydro replay chunks too large');
        combined.set(new Uint8Array(bytes),offset);offset+=bytes.byteLength;
      }
      i+=group.length;
      if(i===parts.length&&offset!==combined.byteLength)throw Error('Hydro replay chunks incomplete');
    }
    payload=combined.buffer;
  }else payload=await get(new URL('./hydro/frames.bin',import.meta.url),'arrayBuffer');
  const data=littleFloats(payload,length);
  let startExtent=0,startEnergy=0;
  for(let p=0;p<data.length;p+=5){
    if(!Number.isFinite(data[p])||!Number.isFinite(data[p+1])||!Number.isFinite(data[p+2])||
       !Number.isFinite(data[p+3])||data[p+3]<=0||!Number.isFinite(data[p+4])||data[p+4]<0)throw Error('Hydro replay contains an invalid gas particle');
    if(p<5*n){startExtent=Math.max(startExtent,Math.abs(data[p]),Math.abs(data[p+1]));startEnergy+=data[p+4]/n;}
  }
  const extent=Math.max(1e-6,startExtent*1.19);
  const pixelScale=SIDE/(2*extent);
  // Pick one display footprint for all particles, all origins and all frames.
  // Smaller than a star by design; not a claim about adaptive SPH resolution.
  const sigma=clamp(Math.sqrt(SIDE*SIDE/n)*.365,1.42,3.5);
  const kernelR=Math.ceil(2.7*sigma);
  const kernel=new Float32Array((kernelR*2+1)**2);
  let norm=0;
  for(let dy=-kernelR,i=0;dy<=kernelR;dy++)for(let dx=-kernelR;dx<=kernelR;dx++,i++){
    const r2=dx*dx+dy*dy;
    if(r2>kernelR*kernelR)continue;
    norm+=kernel[i]=Math.exp(-r2/(2*sigma*sigma));
  }
  for(let i=0;i<kernel.length;i++)kernel[i]/=norm;
  const weight=new Float32Array(SIDE*SIDE), origin=new Float32Array(weight.length), energy=new Float32Array(weight.length);
  const left=canvasOf(SIDE),right=canvasOf(SIDE);
  let lastFrame=-1,lastContrast=-1,lastSource=null;
  let densityRef=1,energyRef=Math.max(startEnergy*2.1,1e-9), clipped=0;
  function accumulate(frame){
    weight.fill(0);origin.fill(0);energy.fill(0);clipped=0;
    const offset=frame*n*5;
    for(let i=0;i<n;i++){
      const q=offset+5*i,x=Math.round(SIDE/2+data[q]*pixelScale),y=Math.round(SIDE/2-data[q+1]*pixelScale),u=data[q+4];
      if(x<0||y<0||x>=SIDE||y>=SIDE)clipped++;
      if(x<-kernelR||x>=SIDE+kernelR||y<-kernelR||y>=SIDE+kernelR)continue;
      const side=i<n/2;
      for(let dy=-kernelR,k=0;dy<=kernelR;dy++){
        const py=y+dy;
        if(py<0||py>=SIDE){k+=2*kernelR+1;continue;}
        for(let dx=-kernelR;dx<=kernelR;dx++,k++){
          const px=x+dx,w=kernel[k]; if(px<0||px>=SIDE||!w)continue;
          const idx=py*SIDE+px;
          weight[idx]+=w; if(side)origin[idx]+=w;
          energy[idx]+=w*u;
        }
      }
    }
  }
  accumulate(0);
  densityRef=Math.max(1e-9,weight.reduce((max,w)=>Math.max(max,w),0)*.78);
  function colorize(contrast,sources){
    const lp=left.pixels.data,rp=right.pixels.data;
    for(let i=0;i<weight.length;i++){
      const j=i*4,w=weight[i];
      const density=clamp(Math.log1p(8*contrast*w/densityRef)/Math.log(9),0,1);
      const dep=3*Math.floor(density*255);
      const thermal=w>0?Math.log1p(3*energy[i]/w/energyRef)/Math.log(4):0;
      const hot=3*Math.floor(clamp(thermal,0,1)*255);
      const mask=clamp(density*1.2,0,1)**.8;
      if(sources&&w>0){
        const a=origin[i]/w;
        lp[j]=7+density*(47+190*a);
        lp[j+1]=15+density*(203-76*a);
        lp[j+2]=28+density*(217-169*a);
      }else{lp[j]=densityPalette[dep];lp[j+1]=densityPalette[dep+1];lp[j+2]=densityPalette[dep+2];}
      rp[j]=7+(heatPalette[hot]-7)*mask;rp[j+1]=15+(heatPalette[hot+1]-15)*mask;rp[j+2]=28+(heatPalette[hot+2]-28)*mask;
      lp[j+3]=rp[j+3]=255;
    }
    left.ctx.putImageData(left.pixels,0,0);right.ctx.putImageData(right.pixels,0,0);
  }
  const viewState={contrast:1,sources:false};
  return {
    label:'Gas collision · hydrodynamics',
    description:'The browser replays saved numerical gas snapshots. The left view sums equal-mass gas particles along the line of sight. The right shows their mass-weighted internal energy, masked where gas is faint. Neither pane predicts an optical image.',
    duration,previewTime:0,timeUnit:'t_dyn',meta,viewState,
    paint(time,views){
      const frame=Math.round(clamp(time/dt,0,frames-1)),{contrast,sources}=viewState;
      if(frame!==lastFrame)accumulate(frame);
      if(frame!==lastFrame||contrast!==lastContrast||sources!==lastSource)colorize(contrast,sources);
      lastFrame=frame;lastContrast=contrast;lastSource=sources;
      for(let i=0;i<2;i++){
        const {canvas,ctx}=views[i],dpr=Math.min(devicePixelRatio||1,2);
        const w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr));
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        const s=Math.min(w,h);
        ctx.fillStyle='#070f1c';ctx.fillRect(0,0,w,h);
        ctx.imageSmoothingEnabled=true;ctx.drawImage((i?right:left).canvas,(w-s)/2,(h-s)/2,s,s);
      }
      return {frame,time:frame*dt,clipped};
    }
  };
}
