#!/bin/sh
set -eu
mkdir -p dist/sr dist/gr
cp index.html style.css app.mjs dist/
cp sr/sr.mjs dist/sr/
cp gr/gr.mjs dist/gr/
mkdir -p dist/sr/vendor
cp sr/vendor/srkit-0.3.0.js sr/vendor/SRKIT-LICENSE.txt dist/sr/vendor/
if [ -f hydro-view.mjs ]; then
  cp hydro-view.mjs dist/
  mkdir -p dist/hydro
  rm -f dist/hydro/frames.bin dist/hydro/frames.*.bin
  cp hydro/replay.json dist/hydro/
  if [ -f hydro/frames.bin ] && ! grep -q '"chunks"' hydro/replay.json; then cp hydro/frames.bin dist/hydro/; fi
  for chunk in hydro/frames.*.bin; do
    if [ -f "$chunk" ]; then cp "$chunk" dist/hydro/; fi
  done
fi
