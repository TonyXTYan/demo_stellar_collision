#!/usr/bin/env python3
"""Write SITE/previews.json: the small file that tells an index of this account's Pages sites what previews this
site has and whether a public index may list them.

    python3 -I tools/previews_manifest.py SITE --visibility public|private [--preview BRANCH PATH SHA ...]

Format (schema 1):
  {"schema": 1, "site": "<repo>", "visibility": "public" | "private", "generated": "YYYY-MM-DD HH:MM UTC",
   "source": "<branch>@<short sha>", "previews": [{"branch": "dev/x", "path": "dev-x/", "sha": "<short sha>"}]}
"path" is relative to the site root, and "previews" may be empty. An index treats a site whose manifest is missing
"visibility" as private; a public index lists only public ones.
"""
import argparse
import json
import os
import subprocess
import time

ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
ap.add_argument('site', help='the built site folder')
ap.add_argument('--visibility', choices=('public', 'private'), required=True)
ap.add_argument('--preview', nargs=3, action='append', default=[], metavar=('BRANCH', 'PATH', 'SHA'))
a = ap.parse_args()

try:
    sha = subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
except (OSError, subprocess.CalledProcessError):
    sha = 'unknown'
m = {'schema': 1,
     'site': os.path.basename(os.environ.get('GITHUB_REPOSITORY') or os.getcwd()),
     'visibility': a.visibility,
     'pages': [{'path':'merger/', 'label':'Binary merger rendering sandbox'}],
     'generated': time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime()),
     'source': f"{os.environ.get('GITHUB_REF_NAME', 'local')}@{sha}",
     'previews': [{'branch': b, 'path': p, 'sha': s} for b, p, s in a.preview]}
with open(os.path.join(a.site, 'previews.json'), 'w', encoding='utf-8') as f:
    json.dump(m, f, ensure_ascii=False)
    f.write('\n')
print(f"previews.json: {a.visibility}, {len(m['previews'])} preview(s)")
