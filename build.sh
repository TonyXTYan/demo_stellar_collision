#!/bin/sh
# Stage the static site in dist/. The lab is in GRKit now, so what is left here are pages that lead to it (tools/forward.mjs).
# Until f892895 this staged the lab itself.
set -eu
rm -rf dist
node tools/forward.mjs dist
