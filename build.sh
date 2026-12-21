#!/bin/sh
# Stage the static site in dist/. Hydro replays are pre-computed by hydro/sph.cpp and packed by tools/pack_replay.py.
set -eu
rm -rf dist
mkdir -p dist/sr/vendor dist/gr dist/hydro
cp index.html style.css app.mjs hydro-view.mjs dist/
cp sr/sr.mjs dist/sr/
cp sr/vendor/srkit-0.3.0.js sr/vendor/SRKIT-LICENSE.txt dist/sr/vendor/
cp gr/gr.mjs dist/gr/
cp hydro/replay.mjs hydro/optics.mjs hydro/gl-columns.mjs hydro/scenarios.json dist/hydro/
for dir in hydro/data/*/; do
  key=$(basename "$dir")
  mkdir -p "dist/hydro/data/$key"
  cp "$dir"replay.json "$dir"static.bin.gz "$dir"frames-*.bin.gz "dist/hydro/data/$key/"
done
