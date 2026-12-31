const id = name => document.getElementById(name);
const progress=id('progress'), seek=id('time'), play=id('play');
const clock=id('clock'), sliceLabel=id('slice-label'), coneLabel=id('cone-label');
const status=id('status'), stage=id('stage');
const tabs=Array.from(document.querySelectorAll('[data-model]'));
const address=new URLSearchParams(location.search);
const useSRKit=address.get('srkit')==='1';
// A new version of this file asks for the same version of the others, which a browser may still have from before.
const version=new URL(import.meta.url).search;
const settings=id('settings'), fields=id('parameter-fields'), settingsStatus=id('settings-status');
const apply=id('apply'), reset=id('reset');
const hydroControls=id('hydro-controls'), hydroFrame=id('hydro-frame'), clipped=id('stat-clipped');
const panes={
  hydro:[
    ['Column density','All the gas along the line of sight.'],
    ['Gas temperature',''],
  ],
  optics:[
    ['Where matter is',''],
    ['What light arrives',''],
  ],
};
const models={
  hydro:{title:'Gas collision',module:()=>import('./hydro-view.mjs'+version),
    limits:'Newtonian smoothed-particle hydrodynamics with self-gravity, shocks and adaptive resolution, run offline and replayed with cubic Hermite interpolation. No nuclear burning, radiative cooling, magnetic fields or relativistic gravity. The photosphere panel and light curve are a grey estimate from the outermost resolved gas, not radiative transfer.'},
  sr:{title:'Tracer toy', module:()=>import('./sr/sr.mjs'+version),
    limits:'Pressureless Newtonian tidal tracers, not a fluid simulation. The observer view applies finite light-travel time; it does not simulate stellar gas pressure, shock heating or opacity.'},
  gr:{title:'Compact remnant', module:()=>import('./gr/gr.mjs'+version),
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
  let next=key==='hydro'?await module.makeHydro(values):key==='sr'?await module.makeSR(useSRKit?{...values,srkit:globalThis.SRKit}:values):await module.makeGR(values);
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
  if(prev)time+=Math.min(.05,(now-prev)/1000)*state.duration/(state.playSeconds||13);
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
      hydroFrame.textContent=(frame.frame+1)+' of '+state.meta.frames;
      clipped.textContent=!frame.clipped?'none':(percent<.1?'<0.1':percent.toFixed(1))+'%';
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
  for(const p of entry.schema){
    const label=document.createElement('label'),input=document.createElement('input'),read=document.createElement('output');
    input.id='param-'+p.key;input.name=p.key;label.htmlFor=input.id;label.textContent=p.label;read.setAttribute('for',input.id);
    if(p.type==='checkbox') {input.type='checkbox';input.checked=!!entry.values[p.key];}
    else{
      input.type='range';input.min=p.min;input.max=p.max;input.step=p.step??'any';input.value=entry.values[p.key];
      input.setAttribute('aria-describedby',input.id+'-value');read.id=input.id+'-value';
      read.setAttribute('aria-live','off');
    }
    const update=()=>{read.value=input.type==='checkbox'?(input.checked?'On':'Off'):input.value+(p.unit==='°'?'°':p.unit?' '+p.unit:'');};
    update();
    input.addEventListener('input',()=>{update();syncActions();settingsMessage('Apply to update both views.');});
    const box=document.createElement(p.type==='checkbox'?'label':'div'),hint=document.createElement('small');hint.textContent=p.help??'';
    if(p.type==='checkbox'){box.className='stay';box.append(input,p.label);fields.append(box);if(p.help)fields.append(hint);}
    else{box.className='slide';box.append(label,read,input);if(p.help)box.append(hint);fields.append(box);}
  }
  syncActions();
}
function setCaptions(key,scene){
  const [left,right]=key==='hydro'?panes.hydro:panes.optics;
  sliceLabel.textContent=scene?.sceneLabel||left[0];coneLabel.textContent=scene?.observedLabel||right[0];
  id('slice-note').textContent=left[1];id('cone-note').textContent=right[1];
  for(const it of document.querySelectorAll('.scale'))it.hidden=key!=='hydro';
  views[0].canvas.setAttribute('aria-label',left[0]);views[1].canvas.setAttribute('aria-label',right[0]);
}
const boundHydro=new WeakMap();
function syncHydroControls(){
  lightCurve.hidden=selected!=='hydro'; // before it is loaded too, so that the pictures keep their size
  hydroControls.hidden=lightCurve.hidden||!state;
  if(hydroControls.hidden)return;
  if(boundHydro.has(state)){boundHydro.get(state)();return;}
  const scene=state;
  boundHydro.set(scene,scene.bindControls(document,(reset)=>{
    if(state!==scene)return;
    if(reset){time=Math.min(time,state.duration);run(false);}
    render();
  },text=>{if(state===scene||!state)status.textContent=text;})||(()=>{}));
}
function showScene(key){
  id('model-description').textContent=state.description||'';
  setCaptions(key,state);syncHydroControls();
  status.textContent='';seek.disabled=play.disabled=false;
  return render();
}
// The address of the lab as it stands, for the button in the bar, and what such an address asks for when the page opens.
let opened=false;
function startAt(usual){
  const at=opened||!address.has('t')?NaN:Number(address.get('t'));opened=true;
  return at>=0&&at<=1?at:usual;
}
function asked(key,schema){
  if(opened)return {};
  if(key==='hydro')return Object.fromEntries(address);
  const wants={};
  for(const p of schema){
    if(!address.has(p.key))continue;
    const value=address.get(p.key),step=p.step??0;
    if(p.type==='checkbox')wants[p.key]=value!=='0';
    else if(value!==''&&Number.isFinite(+value)){
      const near=step?p.min+Math.round((value-p.min)/step)*step:+value;
      wants[p.key]=Number(Math.max(p.min,Math.min(p.max,near)).toFixed(6));
    }
  }
  return wants;
}
function link(){
  const out=new URLSearchParams(),entry=sceneCache.get(selected);
  if(useSRKit)out.set('srkit','1');
  if(selected!==(useSRKit?'sr':'hydro'))out.set('model',selected);
  if(entry&&state){
    const changes=selected==='hydro'?state.changes():Object.fromEntries(Object.entries(entry.values).filter(([name,value])=>value!==entry.defaults[name]));
    for(const [name,value] of Object.entries(changes))out.set(name,typeof value==='boolean'?String(+value):String(value));
    out.set('t',String(Number((time/state.duration).toFixed(3))));
  }
  return String(out);
}
let told=false;
function ready(){if(!told){told=true;dispatchEvent(new CustomEvent('lab-ready',{detail:{link}}));}}
async function select(key){
  const token=++generation,model=models[key],previous=sceneCache.get(selected);
  if(previous&&state)previous.fraction=time/state.duration;
  selected=key;run(false);state=null;seek.disabled=play.disabled=true;seek.value=0;progress.value='0%';clock.textContent='';
  setCaptions(key);syncHydroControls();
  settings.hidden=true;fields.disabled=false;settingsMessage('');
  for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.model===key));
  id('limits').textContent=model.limits;id('model-description').textContent='';
  status.textContent='Loading model…';stage.setAttribute('aria-busy','true');render();
  try{
    let entry=sceneCache.get(key);
    if(!entry){
      const module=await loadModule(key);if(token!==generation)return;
      const schema=schemaFor(module,key),defaults=defaultsFor(schema),values={...defaults,...asked(key,schema)},scene=await makeScene(module,key,values);
      if(token!==generation)return;
      const fraction=Number.isFinite(scene.previewTime)?Math.max(0,Math.min(1,scene.previewTime/scene.duration)):(key==='sr'?.46:0);
      entry={module,schema,defaults,values,scene,fraction:startAt(fraction)};sceneCache.set(key,entry);
    }
    if(token!==generation)return;
    state=entry.scene;time=entry.fraction*state.duration;
    showScene(key);showSettings(entry);
  }catch(error){
    if(token!==generation)return;status.textContent='Track unavailable · select another';console.error(error);
  }finally{if(token===generation){stage.setAttribute('aria-busy','false');ready();}}
}
async function applyValues(values){
  const key=selected,entry=sceneCache.get(key);
  if(!entry||fields.disabled)return;
  if(equal(values,entry.values)){showSettings(entry);settingsMessage('Defaults restored.');return;}
  const token=++generation,fraction=time/state.duration;
  run(false);seek.disabled=play.disabled=fields.disabled=true;syncActions();
  stage.setAttribute('aria-busy','true');settingsMessage('Building model…');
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
      stage.setAttribute('aria-busy','false');fields.disabled=false;seek.disabled=play.disabled=false;syncActions();
    }
  }
}
settings.addEventListener('submit',event=>{event.preventDefault();applyValues(stagedValues());});
reset.addEventListener('click',()=>{const entry=sceneCache.get(selected);if(entry)applyValues(entry.defaults);});
for(const tab of tabs)tab.addEventListener('click',()=>{if(tab.dataset.model!==selected||!state)select(tab.dataset.model);});
play.addEventListener('click',()=>run(!playing));
seek.addEventListener('input',()=>{run(false);if(state){time=Number(seek.value)*state.duration/1000;render();}});
new ResizeObserver(()=>render()).observe(stage);
// The scales and the light curve have the colours of the page, so they are drawn again when a visitor changes those.
for(const type of ['qmkit-theme','physics-kits-look'])addEventListener(type,()=>render());
// The light curve stands under the pictures where there is room for it, and under the settings elsewhere. With the settings hidden, all but a low window has the room.
const roomy=matchMedia('(min-width: 1000px) and (min-height: 640px)'),tall=matchMedia('(min-height: 560px)'),lightCurve=id('light-curve');
function placeCurve(){if(roomy.matches||tall.matches&&id('demo').classList.contains('bare'))document.querySelector('.transport').before(lightCurve);else id('under').append(lightCurve);render();}
for(const room of [roomy,tall])room.addEventListener('change',placeCurve);
new MutationObserver(placeCurve).observe(id('demo'),{attributeFilter:['class']});placeCurve();
select(Object.hasOwn(models,address.get('model'))?address.get('model'):useSRKit?'sr':'hydro');
