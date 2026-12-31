/**
 * What this is: the shrink-only rule for checks that count hits per file. Old hits may stay for now, and new ones fail.
 * Why it exists: two checks need the same rule, and two copies would drift apart.
 * How to use it: import { shrinkOnly } and pass the hits per file. It returns the problems to print.
 * Next step: list a new baseline file in scripts/baselines.json, so nobody can raise a count by hand.
 */
import fs from "node:fs";
import path from "node:path";

/** hits: Map of file -> [{ line, text }]. mode: "check", "update" (counts may only fall) or "write" (once, when there is no baseline). */
export function shrinkOnly(repo, { baseline, about, hits, command, mode = "check" }) {
  const file = path.join(repo, baseline), exists = fs.existsSync(file), problems = [];
  const save = (files) => fs.writeFileSync(file, `${JSON.stringify({ _about: about, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) }, null, 1)}\n`);
  if (mode === "write") {
    if (exists) return { problems: [`${baseline} was not written. Why: it is there already, and it may only shrink. Fix: run ${command} --update-baseline.`], old: 0 };
    save(Object.fromEntries([...hits].filter(([, list]) => list.length).map(([rel, list]) => [rel, list.length])));
  }
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")).files : {}, next = {};
  for (const [rel, list] of hits) {
    const known = old[rel] || 0;
    if (list.length > known) {
      problems.push(...list.map((x) => `${rel}:${x.line}: ${x.text}`));
      if (known) problems.push(`${rel}: ${list.length} hits, and only the ${known} old ones may stay. Why: the count may only fall. Fix: take out the new one.`);
    } else if (list.length < known && mode !== "update") problems.push(`${rel}: ${list.length} hits, but ${baseline} still says ${known}. Why: you fixed some, which is good. Fix: run ${command} --update-baseline.`);
    if (known && list.length) next[rel] = Math.min(known, list.length);
  }
  if (mode === "update") save(next);
  else for (const rel of Object.keys(old)) if (!hits.has(rel)) problems.push(`${baseline}: lists ${rel}. Why: that file is gone. Fix: run ${command} --update-baseline.`);
  return { problems, old: Object.values(mode === "update" ? next : old).reduce((a, b) => a + b, 0) };
}
