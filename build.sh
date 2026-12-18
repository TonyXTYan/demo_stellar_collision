#!/bin/sh
set -eu
mkdir -p dist/sr dist/gr
cp index.html style.css app.mjs dist/
cp sr/sr.mjs dist/sr/
cp gr/gr.mjs dist/gr/
mkdir -p dist/sr/vendor
cp sr/vendor/srkit-0.3.0.js sr/vendor/SRKIT-LICENSE.txt dist/sr/vendor/
