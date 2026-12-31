// When each lab was last changed, from the history of the kit in git, for the order "Last updated" of a list.
//
//     changes({ root, files: { twins: ["labs/twins.js"] } })     gives { twins: "2026-12-26T09:14:00.000Z" }
//
// It is the time of the newest commit that changed one of the lab's own files. A commit that went through many labs at once, new words for all of them say, or that
// took a new version of these shared pages into the kit, is no change to any one lab, so it counts only for a lab that it brought in. Without the whole history, as in a shallow clone, there are no dates and the list doesn't offer that order: a wrong date is worse.

import { execFileSync } from "node:child_process";

/** A commit that touches this many labs is a sweep. */
const SWEEP = 8;
const PIN = /(^|\/)tools\/pages\/pin\.json$/;

export function changes({ root, files }) {
  const git = (...what) => execFileSync("git", ["-C", root, ...what], { encoding: "utf8", maxBuffer: 256e6, stdio: ["ignore", "pipe", "ignore"] });
  let log;
  try {
    if (git("rev-parse", "--is-shallow-repository").trim() !== "false") return {};
    log = git("log", "--no-renames", "--no-merges", "--format=%x00%at", "--name-status", "--", ...new Set(Object.values(files).flat()), ":(glob)**/tools/pages/pin.json");
  } catch {
    return {}; // no git, or no history
  }
  const own = Object.entries(files);
  const has = (all, path) => all.some((it) => path === it || path.startsWith(`${it}/`));
  const dates = {};
  for (const commit of log.split("\0").slice(1)) { // the newest first
    const [time, ...lines] = commit.trim().split("\n").filter(Boolean);
    const paths = lines.map((line) => line.split("\t"));
    const wide = paths.some(([, path]) => PIN.test(path));
    const its = own.filter(([, all]) => paths.some(([, path]) => has(all, path)));
    for (const [name, all] of its) {
      if (dates[name]) continue;
      if ((!wide && its.length < SWEEP) || paths.some(([how, path]) => how === "A" && has([all[0]], path))) dates[name] = new Date(time * 1000).toISOString();
    }
  }
  return dates;
}
