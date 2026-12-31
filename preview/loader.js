// Only for looking at the pages before they are published. F8 goes to the next state.
const B = new URL('..', import.meta.url).href;
const LIVE = 'https://tonyxtyan.github.io/demo_GRKit_first_person/';
const states = ['lab.html?', 'lab.html?theme=light&t=0.4&right=origin&scenario=offaxis&flow=1', 'lab.html?look=academic&model=gr', 'lab.html?look=academic&t=0.3&right=photosphere&light=1&cExp=0', 'lab.html?srkit=1', 'merger.html?scene=merger', 'merger.html?look=academic&t=3000'];
globalThis.at = Number(new URL(import.meta.url).searchParams.get('n') ?? 0) - 1;
globalThis.next = async (n = globalThis.at + 1) => {
  globalThis.at = n % states.length;
  const [name, query] = states[globalThis.at].split('?');
  const text = await (await fetch(`${B}preview/${name}`)).text();
  const theme = /theme=(\w+)/.exec(query)?.[1] ?? 'dark';
  localStorage.setItem('qmkit-theme', theme);
  history.replaceState(null, '', `/html/tryit.asp?${query}`);
  const patch = `<base href="${B}${name === 'merger.html' ? 'merger/' : ''}"><script>{
    const real = fetch; globalThis.fetch = (u, o) => real(String(u).includes('demo_GRKit_first_person') ? '${LIVE}' + String(u).split('demo_GRKit_first_person/')[1] : u, o);
    const src = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
    Object.defineProperty(HTMLScriptElement.prototype, 'src', { ...src, set(v) { v = String(v); if (v.includes('demo_GRKit_first_person/')) { this.crossOrigin = 'anonymous'; v = '${LIVE}' + v.split('demo_GRKit_first_person/')[1]; } src.set.call(this, v); } });
    addEventListener('DOMContentLoaded', () => { document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;left:0;bottom:0;z-index:99;opacity:.02">' + ${JSON.stringify(states)}.map((s, i) => '<button onclick="next(' + i + ')" aria-label="state ' + i + '">' + i + '</button>').join('') + '</div>'); });
    addEventListener('error', (e) => { document.title = 'ERROR ' + e.message; });
    addEventListener('unhandledrejection', (e) => { document.title = 'REJECTED ' + e.reason; });
  }</script>`;
  const page = text.replace('<head>', () => '<head>' + patch).replace(/\.{1,2}\/shared\.css/, `${B}preview/shared.css`);
  const fresh = page.replace(/((?:app|studio)\.mjs\?v=\w+)/g, `$1&n=${Date.now()}`);
  document.open(); document.write(fresh); document.close();
};
next();
