// The site, since the lab moved into GRKit on 31 December 2026: a page at every address that it had, which goes on to the same page there with its settings.
//
//     node tools/forward.mjs OUT

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const NEW = "https://tonyxtyan.github.io/GRKit/lab/stellar/";
const OLD = "/demo_stellar_collision/";

/** A page that goes on to `to`. location.replace() leaves no entry in the history, so Back leads to where the visitor came from. */
const page = (to, title, script) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · moved to GRKit</title>
<link rel="canonical" href="${to}">
<link rel="icon" href="data:,">
<script>${script}</script>
<noscript><meta http-equiv="refresh" content="0; url=${to}"></noscript>
<style>:root { color-scheme: light dark; } body { max-width: 60ch; margin: 15vh auto; padding: 0 20px; font: 17px/1.5 system-ui, sans-serif; }</style>
</head>
<body>
<h1>${title}</h1>
<p>This lab is part of GRKit now: <a id="to" href="${to}">${to.replace("https://", "")}</a></p>
</body>
</html>
`;
const on = (to) => `location.replace(${JSON.stringify(to)} + location.search + location.hash);`;

export const pages = () => ({
  "index.html": page(NEW, "Stellar collision", on(NEW)),
  "merger/index.html": page(`${NEW}merger/`, "Binary merger", on(`${NEW}merger/`)),
  // Any other address below the old one: the merger's if it was there, and the lab's otherwise.
  "404.html": page(NEW, "Stellar collision", `location.replace(${JSON.stringify(NEW)} + (location.pathname.startsWith(${JSON.stringify(`${OLD}merger`)}) ? "merger/" : "") + location.search + location.hash);`),
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [out] = process.argv.slice(2);
  if (!out) throw new Error("usage: node tools/forward.mjs OUT");
  for (const [name, text] of Object.entries(pages())) {
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), text);
  }
}
