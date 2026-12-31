// Reuse the deployed renderer, including the exact same reference ray maps and
// live shaders. Never accept a script location from the address bar.
const $ = id => document.getElementById(id);
const flight = new URL('../../demo_GRKit_first_person/', location.href);
const modes = ['merger', 'merger-free', 'merger-hold', 'merger-orbit', 'merger-flyby'];
const requested = new URL(location.href).searchParams.get('scene');

async function loadRenderer() {
  const response = await fetch(new URL('merger-runtime.json', flight), {cache: 'no-cache'});
  if (!response.ok) throw new Error('The shared GRKit renderer is missing. Check the deployment and reload.');
  const {version, script, integrity} = await response.json();
  if (version !== 1 || !/^merger-[0-9a-f]{12}\.js$/.test(script) || !/^sha384-[A-Za-z0-9+/]{64}$/.test(integrity))
    throw new Error('Unsupported renderer version. Refresh this page to update the controls.');
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL(script, flight);
    s.integrity = integrity;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the ray maps. Refresh to retry.'));
    document.head.append(s);
  });
  if (globalThis.GRKitMerger?.version !== version) throw new Error('This version of the renderer could not start.');
}

function settings(open) {
  if (open && document.body.classList.contains('clean')) clean(false); // the bar's button works while the controls are hidden
  $('inspector').hidden = !open;
  $('settings').setAttribute('aria-expanded', String(open));
}
function clean(on) {
  document.body.classList.toggle('clean', on);
  document.documentElement.dataset.panel = on ? 'hidden' : '';
  $('restore').hidden = !on;
  if (on) settings(false);
}

// What the bar over the page asks of it: the address of the scene as it stands, a way to hide the controls, and the keys that the renderer hears itself.
// S flies backwards here, so the button that hides the controls names their own key.
let shown;
function joinBar() {
  const asked = new URL(location.href), t = Number(asked.searchParams.get('t')), slider = $('time');
  if (shown && asked.searchParams.has('t')) {
    if (t >= Number(slider.min) && t <= Number(slider.max)) {
      shown.paused = true;
      slider.value = t;
      slider.dispatchEvent(new Event('input'));
    }
    asked.searchParams.delete('t'); // it holds for the opening alone
    history.replaceState(null, '', asked);
  }
  const url = () => {
    const now = new URL(location.href);
    if (shown) now.searchParams.set('t', shown.t.toFixed(1));
    return now.href;
  };
  const side = document.querySelector('.labbar .side');
  new MutationObserver(() => {
    if (!side.title.endsWith('(S)')) return;
    side.title = side.title.replace('(S)', '(Shift H)');
    side.setAttribute('aria-label', side.title);
  }).observe(side, {attributeFilter: ['title']});
  dispatchEvent(new CustomEvent('lab-ready', {detail: {url, side: () => clean($('restore').hidden), keys: ['s', 'f']}}));
}

// The renderer opens the guide itself. Where it cannot start, the guide opens from here, so that its credits can always be read.
$('guide').querySelector('.dismiss').onclick = () => $('guide').close();
$('help').addEventListener('click', () => { if (!$('fail').hidden && !$('guide').open) $('guide').showModal(); });

function mount(send) {
  for (const button of document.querySelectorAll('[data-action]')) {
    button.onclick = () => { button.blur(); send(button.dataset.action); };
  }
  for (const button of document.querySelectorAll('.dismiss')) {
    button.onclick = () => {
      const dialog = button.closest('dialog');
      if (dialog) dialog.close();
      else settings(false);
    };
  }
  $('inspect').onclick = () => $('diag').showModal();
  $('restore').onclick = () => clean(false);
  return {root: document, panel: () => settings($('inspector').hidden)};
}

function panel(ui, state, scene, actions) {
  shown = state;
  const available = !document.querySelector('[data-engine="live"]').disabled;
  $('live').hidden = !available;
  $('cam').onchange = () => actions.select($('cam').value === 'rails' ? 'merger' : 'merger-' + $('cam').value);
  $('track').onchange = () => { state.track = $('track').checked; };
  $('angle').oninput = () => { state.fov = Number($('angle').value); };
  for (const button of document.querySelectorAll('[data-engine]')) {
    button.onclick = () => {
      if (button.dataset.engine !== state.mode) actions.select(button.dataset.engine === 'live' ? 'merger-free' : 'merger');
    };
  }
  const cues = [...document.querySelectorAll('[data-cue]')];
  for (const button of cues) {
    button.onclick = () => {
      const offset = Math.hypot(...state.pos);
      const time = {start: 2050, merge: scene.tc + offset + scene.blend / 2, end: scene.tc + offset + scene.blend + 50};
      state.paused = true;
      $('time').value = time[button.dataset.cue];
      $('time').dispatchEvent(new Event('input'));
    };
  }
  // A tap restores the tools without sacrificing drag-to-look in clean view.
  let start;
  actions.canvas.addEventListener('pointerdown', e => {start = [e.clientX, e.clientY];});
  actions.canvas.addEventListener('pointerup', e => {
    if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 6) clean(false);
    start = null;
  });
  // Read after drawing, before WebGL discards its presentation buffer.
  // Only the sky canvas is sampled. An interaction never turns on continuous
  // readback or requires preserveDrawingBuffer for ordinary playback.
  const save = $('save');
  let requestedFrame = false, encodingFrame = false;
  save.onclick = () => {
    requestedFrame = true;
    save.disabled = true;
    $('capture').value = 'Preparing image…';
  };
  function capture() {
    requestedFrame = false;
    encodingFrame = true;
    const canvas = actions.canvas;
    const size = canvas.width + ' × ' + canvas.height;
    const filename = 'merger-' + state.t.toFixed(1) + 'M.png';
    canvas.toBlob(blob => {
      encodingFrame = false;
      save.disabled = false;
      if (!blob) {
        $('capture').value = 'Image unavailable. Try a smaller display scale.';
        return;
      }
      const link = document.createElement('a');
      link.download = filename;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      $('capture').value = size + ' px · ' + filename;
    }, 'image/png');
  }
  let previous;
  return {
    resetClock() { state.tau = 0; },
    keydown(event) {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return false;
      if (event.shiftKey && event.code === 'KeyH') {
        if (!event.repeat) clean($('restore').hidden);
        event.preventDefault();
        return true;
      }
      if (event.code === 'Escape') { settings(false); clean(false); return true; }
      if (event.code === 'KeyI' || event.code === 'KeyH') clean(false);
      if (event.code === 'KeyN') return true;
      return event.target.matches?.('select,button,input') &&
        ['Space','Enter','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.code);
    },
    present(fps, timestamp, traced, ready) {
      if (ready && requestedFrame) capture();
      save.disabled = !ready || requestedFrame || encodingFrame;
      const rails = state.mode === 'rails';
      const observer = rails ? 'rails' : state.cam;
      const phase = MergerScene.regime(scene, state.t - Math.hypot(...state.pos));
      $('tLabel').value = state.t.toFixed(1) + ' M';
      const key = [phase, observer, state.track, state.shift, state.paused, state.rate, state.fov, traced, ready, fps.toFixed(0)].join();
      if (previous === key) return;
      previous = key;
      $('cam').value = observer;
      $('track').disabled = rails;
      $('track').checked = state.track;
      $('shift').checked = state.shift;
      $('angle').value = state.fov;
      $('angleText').value = Math.round(state.fov) + '°';
      $('rate').textContent = state.rate + ' M/s';
      $('glyph').setAttribute('d', state.paused ? 'M6 4l13 8-13 8z' : 'M7 5v14M17 5v14');
      $('pause').setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
      $('fps').textContent = Math.round(fps) + ' FPS';
      $('era').textContent = ['Inspiral', 'Merger', 'Remnant'][phase];
      $('status').textContent = !ready ? 'Tracing sky' : state.paused ? 'Paused' : rails ? 'Reference' : 'Live';
      cues.forEach((b, i) => b.classList.toggle('active', i === phase));
      for (const button of document.querySelectorAll('[data-engine]'))
        button.setAttribute('aria-pressed', String(button.dataset.engine === state.mode));
      const sceneId = rails ? 'merger' : 'merger-' + state.cam;
      $('pilot').href = new URL('?scene=' + sceneId, flight).href;
      const url = new URL(location.href);
      if (url.searchParams.get('scene') !== sceneId) {
        url.searchParams.set('scene', sceneId);
        history.replaceState(null, '', url);
      }
    },
  };
}

try {
  await loadRenderer();
  await GRKitMerger.mount({
    initial: modes.includes(requested) ? requested : 'merger',
    isBinary: id => modes.includes(id),
    select: () => location.assign(flight.href),
    mount, panel,
  });
  joinBar();
} catch (error) {
  $('status').textContent = 'Unavailable';
  $('fail').hidden = false;
  $('error').textContent = error.message;
}
