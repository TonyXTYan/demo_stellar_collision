const id = name => document.getElementById(name);
const progress=id('progress'), seek=id('time'), play=id('play');
const clock=id('clock'), sliceLabel=id('slice-label'), coneLabel=id('cone-label');
const status=id('status'), instrument=document.querySelector('.instrument');
const tabs=Array.from(document.querySelectorAll('[data-model]'));
const useSRKit = new URLSearchParams(location.search).get('srkit') === '1';
const settings=id('settings'), fields=id('parameter-fields'), settingsStatus=id('settings-status');
const apply=id('apply'), reset=id('reset');
const hydroControls=id('hydro-controls'), contrast=id('hydro-contrast'), sources=id('hydro-sources');
const contrastValue=id('hydro-contrast-value'), densityLegend=id('density-legend'), hydroFrame=id('hydro-frame');
const panes={
  hydro:[
    ['A / GAS COLUMN','Projected mass density','Smoothed line-of-sight sum of the gas, viewed perpendicular to the encounter plane.'],
    ['B / INTERNAL ENERGY','Specific internal energy','Mass-weighted energy of the gas at the same time. Not emitted light.'],
  ],
  optics:[
    ['A / COORDINATE SLICE','Where matter is','Positions sampled at one simulation time. Not a camera image.'],
    ['B / PAST LIGHT CONE','What light arrives','Positions traced back to emission. Different paths start at different times.'],
  ],
};
const models={
  hydro:{title:'Gas collision',module:()=>import('./hydro-view.mjs'),
    limits:'A Newtonian fluid calculation with pressure and self-gravity. Playback reads saved particle snapshots, not a browser solver. There is no photon tracing, fusion, or prediction of emitted light.'},
  sr:{title:'Tracer toy', module:()=>import('./sr/sr.mjs'),
    limits:'Pressureless Newtonian tidal tracers, not a fluid simulation. The observer view applies finite light-travel time; it does not simulate stellar gas pressure, shock heating or opacity.'},
  gr:{title:'Compact remnant', module:()=>import('./gr/gr.mjs'),
    limits:'An isolated Schwarzschild remnant control, not a dynamical merger. Emitter orbits and bent light paths illustrate strong-field propagation in a stationary spacetime.'},
};
const sceneCache=new Map(), moduleCache=new Map();
const views=[id('slice'),id('cone')].map(canvas=>({canvas,ctx:canvas.getContext('2d'),bg:document.createElement('canvas')}));
async function loadModule(key){
  if(!moduleCache.has(key))moduleCache.set(key,(async()=>{
    const module=await models[key].module();
    if(key==='sr'&&useSRKit){
      await import('./sr/vendor/srkit-0.3.0.js');
      if(!globalThis.SRKit?.Worldline)throw Error('SRKit WASM API unavailable');
    }
    return module;
  })().catch(error=>{moduleCache.delete(key);throw error;}));
  return moduleCache.get(key);
}
function schemaFor(module,key){
  const raw=key==='sr'?(module.SR_PARAMETERS??module.srParameters):key==='gr'?module.grParameters:null;
  if(!raw)return [];
  return Array.isArray(raw)?raw:Object.entries(raw).map(([key,v])=>({key,...v}));
}
function defaultsFor(schema){return Object.fromEntries(schema.map(p=>[p.key,p.default??p.value]));}
async function makeScene(module,key,values={}){
  let next=key==='hydro'?await module.makeHydro():key==='sr'?await module.makeSR(useSRKit?{...values,srkit:globalThis.SRKit}:values):await module.makeGR(values);
  if(!next||!(Number.isFinite(next.duration)&&next.duration>0)||typeof (key==='hydro'?next.paint:next.frame)!=='function')throw Error('Invalid model interface');
  if(key==='sr'&&useSRKit)next={...next,label:'Ordinary stars · SRKit WASM arrival cache'};
  return next;
}
let seed=4509;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const stars=Array.from({length:160},()=>[random(),random(),random()]);
let selected,state,time=0,playing=false,raf=0,prev=0,generation=0;
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{if(e.matches)run(false);});

function run(on){
  playing=!!(on&&state);play.textContent=playing?'Pause':'Play';play.setAttribute('aria-pressed',String(playing));
  cancelAnimationFrame(raf);prev=0;if(playing)raf=requestAnimationFrame(step);
}
function step(now){
  if(!playing)return;
  if(prev)time+=Math.min(.05,(now-prev)/1000)*state.duration/13;
  prev=now;if(time>=state.duration)time=0;
  if(render())raf=requestAnimationFrame(step);
}
function background(view,w,h){
  const {bg}=view;if(bg.width===w&&bg.height===h&&view.ready)return;
  bg.width=w;bg.height=h;view.ready=true;
  const g=bg.getContext('2d'),shading=g.createRadialGradient(w*.51,h*.48,0,w*.51,h*.48,Math.min(w,h)*.84);
  shading.addColorStop(0,'#111827');shading.addColorStop(.65,'#060b13');shading.addColorStop(1,'#03050b');
  g.fillStyle=shading;g.fillRect(0,0,w,h);g.fillStyle='#c2d9f5';
  for(const [x,y,v] of stars){g.globalAlpha=.08+.32*v*v;const r=.65+1.12*v;g.fillRect(x*w,y*h,r,r);}
  g.globalAlpha=1;g.strokeStyle='#9cc0e01b';g.beginPath();
  g.moveTo(w/2-6,h/2);g.lineTo(w/2+6,h/2);g.moveTo(w/2,h/2-6);g.lineTo(w/2,h/2+6);g.stroke();
}
// Cache two small procedural photospheres; playback only composites the sprites.
// Inner pixels are opaque with limb darkening. The faint outer glow is illustrative.
const stellarSprites=new Map();
function stellarSprite(kind){
  if(stellarSprites.has(kind))return stellarSprites.get(kind);
  const canvas=document.createElement('canvas');
  const n=160, r=55;
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d'), data=ctx.createImageData(n,n);
  const warm=kind==='amber';
  const rim=warm?[241,91,32]:[52,118,221];
  const bright=warm?[255,242,202]:[224,246,255];
  const haze=warm?[255,106,35]:[77,161,255];
  for(let iy=0;iy<n;iy++)for(let ix=0;ix<n;ix++){
    const x=(ix+.5-n/2)/r,y=(iy+.5-n/2)/r,rho=Math.hypot(x,y);
    const mask=Math.max(0,Math.min(1,(1-rho)*r+.5));
    const mu=Math.sqrt(Math.max(0,1-rho*rho));
    const cells=.05*Math.sin(66*x+11*Math.sin(18*y))*Math.cos(61*y-7*Math.sin(17*x))
      +.028*Math.sin(126*x+57*y)*Math.cos(101*y-82*x)
      +.032*Math.sin(13*x+4*Math.cos(10*y))*Math.cos(17*y-5*x);
    const hot=Math.max(.04,Math.min(1,.18+.82*mu+cells));
    const glow=.30*Math.exp(-12*Math.max(0,rho-1))*Math.max(0,Math.min(1,(1.44-rho)*5));
    const i=4*(iy*n+ix), a=mask+(1-mask)*glow;
    if(!a)continue;
    for(let c=0;c<3;c++){
      const disc=rim[c]+(bright[c]-rim[c])*hot;
      data.data[i+c]=(disc*mask+haze[c]*(1-mask)*glow)/a;
    }
    data.data[i+3]=255*a;
  }
  ctx.putImageData(data,0,0);
  const result={canvas,ratio:n/(2*r)};stellarSprites.set(kind,result);return result;
}
function draw(view,points){
  const {canvas,ctx}=view,scale=Math.min(devicePixelRatio||1,2);
  const w=Math.max(1,Math.round(canvas.clientWidth*scale)),h=Math.max(1,Math.round(canvas.clientHeight*scale));
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  background(view,w,h);ctx.drawImage(view.bg,0,0);
  const unit=Math.min(w,h)*.476;let color='';
  for(const {x,y,s,c,a,surface} of points){
    if(!(a>0)||!(s>0)||!Number.isFinite(x+y+s))continue;
    const px=w/2+x*unit,py=h/2-y*unit,radius=Math.max(.55,s*unit);
    if(px<-radius||py<-radius||px>w+radius||py>h+radius)continue;
    if(surface){
      const sprite=stellarSprite(surface), size=radius*sprite.ratio;
      ctx.globalAlpha=1;ctx.drawImage(sprite.canvas,px-size,py-size,2*size,2*size);continue;
    }
    if(c!==color)ctx.fillStyle=color=c;
    ctx.globalAlpha=Math.min(a,1);ctx.beginPath();ctx.arc(px,py,radius,0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=1;
}
function render(){
  try{
    if(!state){for(const v of views)draw(v,[]);return false;}
    let visibleTime=time;
    if(selected==='hydro'){
      const frame=state.paint(time,views);
      visibleTime=frame.time;
      const percent=(100*frame.clipped/state.meta.n);
      hydroFrame.textContent='Frame '+(frame.frame+1)+'/'+state.meta.frames+(frame.clipped?' · '+(percent<.1?'<0.1':percent.toFixed(1))+'% gas outside view':'');
    }else{
      draw(views[0],state.frame(time,false));draw(views[1],state.frame(time,true));
    }
    const p=time/state.duration;seek.value=Math.round(1000*p);progress.value=Math.round(100*p)+'%';clock.textContent=state.timeUnit?visibleTime.toFixed(selected==='hydro'?2:1)+' '+state.timeUnit:'';seek.setAttribute('aria-valuetext',progress.value+(clock.textContent?', '+clock.textContent:''));
    return true;
  }catch(error){console.error(error);status.textContent='Frame unavailable';run(false);return false;}
}
function settingsMessage(text,error=false){
  settingsStatus.textContent=text;
  settingsStatus.dataset.error=String(error);
}
function stagedValues(){
  return Object.fromEntries(Array.from(fields.querySelectorAll('input'),input=>
    [input.name,input.type==='checkbox'?input.checked:input.valueAsNumber]));
}
const equal=(left,right)=>Object.keys(left).length===Object.keys(right).length&&Object.keys(left).every(k=>left[k]===right[k]);
function syncActions(){
  const entry=sceneCache.get(selected);
  if(!entry||fields.disabled){apply.disabled=reset.disabled=true;return;}
  apply.disabled=equal(stagedValues(),entry.values);
  reset.disabled=equal(entry.defaults,entry.values)&&equal(stagedValues(),entry.defaults);
}
function showSettings(entry){
  fields.replaceChildren();
  settings.hidden=!entry.schema.length;
  if(settings.hidden)return;
  id('settings-title').textContent=models[selected].title+' parameters';
  for(const p of entry.schema){
    const box=document.createElement('div');box.className='parameter';
    const head=document.createElement('div');head.className='parameter-head';
    const label=document.createElement('label'),input=document.createElement('input'),read=document.createElement('output');
    input.id='param-'+p.key;input.name=p.key;label.htmlFor=input.id;label.textContent=p.label;read.setAttribute('for',input.id);
    if(p.type==='checkbox') {input.type='checkbox';input.checked=!!entry.values[p.key];}
    else{
      input.type='range';input.min=p.min;input.max=p.max;input.step=p.step??'any';input.value=entry.values[p.key];
      input.setAttribute('aria-describedby',input.id+'-value');read.id=input.id+'-value';
      read.setAttribute('aria-live','off');
    }
    const update=()=>{read.value=input.type==='checkbox'?(input.checked?'On':'Off'):input.value+(p.unit?' '+p.unit:'');};
    update();
    input.addEventListener('input',()=>{update();syncActions();settingsMessage('Apply to update both views.');});
    head.append(label,read);box.append(head,input);
    if(p.help){const hint=document.createElement('small');hint.textContent=p.help;box.append(hint);}
    fields.append(box);
  }
  syncActions();
}
function setCaptions(key,scene){
  const [left,right]=key==='hydro'?panes.hydro:panes.optics;
  id('slice-tag').textContent=left[0];id('cone-tag').textContent=right[0];
  sliceLabel.textContent=scene?.sceneLabel||left[1];coneLabel.textContent=scene?.observedLabel||right[1];
  id('slice-note').textContent=left[2];id('cone-note').textContent=right[2];
  views[0].canvas.setAttribute('aria-label',left[1]);views[1].canvas.setAttribute('aria-label',right[1]);
}
function syncHydroControls(){
  hydroControls.hidden=selected!=='hydro'||!state;
  if(hydroControls.hidden)return;
  contrast.value=state.viewState.contrast;sources.checked=state.viewState.sources;
  contrastValue.value=state.viewState.contrast.toFixed(1)+'×';
  densityLegend.classList.toggle('origins',state.viewState.sources);
  densityLegend.replaceChildren(document.createElement('i'),document.createTextNode(state.viewState.sources?'Orange: star A · Blue: star B':'Faint → dense'));
}
contrast.addEventListener('input',()=>{
  if(selected!=='hydro'||!state)return;
  state.viewState.contrast=contrast.valueAsNumber;contrastValue.value=state.viewState.contrast.toFixed(1)+'×';render();
});
sources.addEventListener('change',()=>{
  if(selected!=='hydro'||!state)return;
  state.viewState.sources=sources.checked;syncHydroControls();render();
});
function showScene(key){
  const model=models[key];
  id('model-label').textContent=state.label||model.title;id('model-description').textContent=state.description||'';
  setCaptions(key,state);syncHydroControls();
  status.textContent='Model ready';seek.disabled=play.disabled=false;
  return render();
}
async function select(key){
  const token=++generation,model=models[key],previous=sceneCache.get(selected);
  if(previous&&state)previous.fraction=time/state.duration;
  selected=key;run(false);state=null;seek.disabled=play.disabled=true;seek.value=0;progress.value='0%';clock.textContent='';
  setCaptions(key);syncHydroControls();
  settings.hidden=true;fields.disabled=false;settingsMessage('');
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.model===key));
  id('model-label').textContent=model.title;id('limits').textContent=model.limits;id('model-description').textContent='';
  status.textContent='Loading model…';instrument.setAttribute('aria-busy','true');render();
  try{
    let entry=sceneCache.get(key);
    if(!entry){
      const module=await loadModule(key);if(token!==generation)return;
      const schema=schemaFor(module,key),defaults=defaultsFor(schema),scene=await makeScene(module,key,defaults);
      if(token!==generation)return;
      const fraction=Number.isFinite(scene.previewTime)?Math.max(0,Math.min(1,scene.previewTime/scene.duration)):(key==='sr'?.46:0);
      entry={module,schema,defaults,values:defaults,scene,fraction};sceneCache.set(key,entry);
    }
    if(token!==generation)return;
    state=entry.scene;time=entry.fraction*state.duration;
    showScene(key);showSettings(entry);
  }catch(error){
    if(token!==generation)return;status.textContent='Track unavailable · select another';console.error(error);
  }finally{if(token===generation)instrument.setAttribute('aria-busy','false');}
}
async function applyValues(values){
  const key=selected,entry=sceneCache.get(key);
  if(!entry||fields.disabled)return;
  if(equal(values,entry.values)){showSettings(entry);settingsMessage('Defaults restored.');return;}
  const token=++generation,fraction=time/state.duration;
  run(false);seek.disabled=play.disabled=fields.disabled=true;syncActions();
  instrument.setAttribute('aria-busy','true');settingsMessage('Building model…');
  // Allow a paint before any synchronous model precomputation.
  await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  if(token!==generation)return;
  try{
    const scene=await makeScene(entry.module,key,values);
    if(token!==generation)return;
    state=scene;time=fraction*scene.duration;
    if(!showScene(key))throw Error('A frame could not be rendered');
    Object.assign(entry,{scene,values,fraction});
    showSettings(entry);settingsMessage(equal(values,entry.defaults)?'Defaults restored.':'Changes applied.');
  }catch(error){
    if(token!==generation)return;
    state=entry.scene;time=fraction*state.duration;showScene(key);
    settingsMessage('Couldn’t use those settings. Previous view kept.',true);
    console.warn(error);
  }finally{
    if(token===generation){
      instrument.setAttribute('aria-busy','false');fields.disabled=false;seek.disabled=play.disabled=false;syncActions();
    }
  }
}
settings.addEventListener('submit',event=>{event.preventDefault();applyValues(stagedValues());});
reset.addEventListener('click',()=>{const entry=sceneCache.get(selected);if(entry)applyValues(entry.defaults);});
for(const tab of tabs)tab.addEventListener('click',()=>{if(tab.dataset.model!==selected||!state)select(tab.dataset.model);});
play.addEventListener('click',()=>run(!playing));
seek.addEventListener('input',()=>{run(false);if(state){time=Number(seek.value)*state.duration/1000;render();}});
new ResizeObserver(()=>render()).observe(instrument);
select(useSRKit?'sr':'hydro');
