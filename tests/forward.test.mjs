// Every address that the site had leads to the same page in GRKit, with its settings. Run: node --test tests/forward.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { NEW, pages } from "../tools/forward.mjs";

const all = pages();
/** Where a browser ends up that opens `address`, with GitHub Pages' rule for a folder and for what is not there. */
function visit(address) {
  const url = new URL(address, "https://tonyxtyan.github.io");
  const path = url.pathname.replace("/demo_stellar_collision/", "").replace(/(^|\/)$/, "$1index.html");
  const page = Object.hasOwn(all, path) ? all[path] : all["404.html"];
  let went = null;
  runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(page)[1], { location: { pathname: url.pathname, search: url.search, hash: url.hash, replace: (to) => { went = to; } } });
  return went;
}

test("each address goes on with its settings", () => {
  for (const settings of ["", "?scenario=offaxis&right=photosphere&t=0.4", "?srkit=1", "?look=academic&model=gr&inclination=80#demo", "?a=%22%3E%3Cscript%3E&b=1+2"]) {
    assert.equal(visit(`/demo_stellar_collision/${settings}`), NEW + settings);
    assert.equal(visit(`/demo_stellar_collision/index.html${settings}`), NEW + settings);
  }
  for (const settings of ["", "?scene=merger-orbit&t=3300.0", "?renderer=webgl#x"]) {
    for (const path of ["merger/", "merger/index.html", "merger/old"]) assert.equal(visit(`/demo_stellar_collision/${path}${settings}`), `${NEW}merger/${settings}`);
  }
  assert.equal(visit("/demo_stellar_collision/no/such/page?t=1"), `${NEW}?t=1`);
});

test("without a script there is a way on, and a search engine learns the new address", () => {
  for (const [name, to] of [["index.html", NEW], ["merger/index.html", `${NEW}merger/`]]) {
    for (const part of [`<link rel="canonical" href="${to}">`, `<noscript><meta http-equiv="refresh" content="0; url=${to}"></noscript>`, `<a id="to" href="${to}">`]) assert.ok(all[name].includes(part), `${name}: ${part}`);
  }
});
