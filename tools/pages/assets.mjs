// Pictures and films that a kit keeps on its branch assets-only, away from the source: assets-only.lock at the top of the kit names one commit of it.
//
//     take({ root, files: [["media/film.mp4", "media/intro.mp4"]], out })     writes each file of that commit into `out`
//
// The commit is fetched from origin where this clone hasn't it, which takes a network once. A new picture is a new commit there, and then its number in the lock.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function take({ root, files, out }) {
  const commit = readFileSync(join(root, "assets-only.lock"), "utf8").trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("assets-only.lock must hold one whole commit id");
  const git = (...what) => execFileSync("git", ["-C", root, ...what], { maxBuffer: 64e6, stdio: ["ignore", "pipe", "pipe"] });
  try {
    git("cat-file", "-e", `${commit}^{commit}`);
  } catch {
    git("fetch", "--quiet", "--no-tags", "--depth=1", "origin", commit);
  }
  for (const [from, to = from] of files) {
    const at = join(out, to);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, git("cat-file", "blob", `${commit}:${from}`));
  }
}
