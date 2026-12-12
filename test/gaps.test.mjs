// What this is: the gaps test. It proves the four ways a dated gap fails: a rise, a fall left uncounted, an expired date, and an empty miss.
// Why it exists: a known miss that nobody counts becomes permanent; each of the four failures must be shown, not promised.
// How to use it: node --test test/gaps.test.mjs (also part of npm run verify).
// Next step: when a gap rule changes, add the case that shows the new failure first.
import test from "node:test";
import assert from "node:assert/strict";
import { checkGaps } from "../core/gaps.mjs";

const ledger = (overrides = {}) => ({
  schema: "continuity/gaps@1",
  gaps: [{ rule: "rule-a", reason: "a real miss", until: "2027-03-31", count: 2, ...overrides }],
});

test("a gap at its counted size passes", () => {
  assert.deepEqual(checkGaps(ledger(), { "rule-a": 2 }, { today: "2026-12-11" }), []);
});

test("a miss that rises above the count fails", () => {
  const problems = checkGaps(ledger(), { "rule-a": 3 }, { today: "2026-12-11" });
  assert.match(problems.join(" "), /up from 2/);
});

test("a miss that falls without the count falling fails", () => {
  const problems = checkGaps(ledger(), { "rule-a": 1 }, { today: "2026-12-11" });
  assert.match(problems.join(" "), /down from 2/);
});

test("a gap whose date passed fails", () => {
  const problems = checkGaps(ledger({ until: "2026-12-10" }), { "rule-a": 2 }, { today: "2026-12-11" });
  assert.match(problems.join(" "), /was open until 2026-12-10/);
});

test("a gap with no misses left must be deleted", () => {
  const problems = checkGaps(ledger({ count: 0 }), { "rule-a": 0 }, { today: "2026-12-11" });
  assert.match(problems.join(" "), /no misses are left/);
});

test("a gap with no reason or a bad date fails", () => {
  const problems = checkGaps(ledger({ reason: "  ", until: "soon" }), { "rule-a": 2 }, { today: "2026-12-11" });
  assert.match(problems.join(" "), /reason is empty/);
  assert.match(problems.join(" "), /until "soon" is not a date/);
});

// E4: one gap engine. Every dated allowance in the repo goes through core/gaps.mjs, with one wording.
import fs from "node:fs";
import path from "node:path";
import { gapOpen, gapExpired, gapVerdict } from "../core/gaps.mjs";
import { checkRulesOn } from "../scripts/check-rules-on.mjs";

test("gapOpen is the one date test: a real day today or later is open, anything else is closed", () => {
  assert.equal(gapOpen("2026-12-12", "2026-12-12"), true);
  assert.equal(gapOpen("2026-12-11", "2026-12-12"), false);
  assert.equal(gapOpen("someday", "2026-12-12"), false, "a word is not a date, so it cannot hold a gap open");
  assert.equal(gapOpen("", "2026-12-12"), false);
});

test("the story rule checker and the framework gap gate give the same expired wording, with or without counts", () => {
  const gap = { rule: "r", reason: "why", until: "2020-01-01", count: 2 };
  const want = gapExpired({ gap, today: "2026-12-12", label: "story-a r" });
  assert.equal(gapVerdict({ gap, found: 2, today: "2026-12-12", label: "story-a r" }).fail, want);
  const flat = checkGaps({ gaps: [{ ...gap, rule: "story-a r" }] }, { "story-a r": 2 }, { today: "2026-12-12" });
  assert.deepEqual(flat, [want]);
  const manifest = { stories: { "story-a": { gaps: [gap] } } };
  const res = checkRulesOn({ manifest, today: "2026-12-12", rules: ["r"] });
  const text = JSON.stringify(res);
  assert.ok(text.includes(want.replace(/"/g, '\\"')), `check-rules-on must use the shared wording: ${text.slice(0, 400)}`);
});

test("no script outside core/gaps.mjs compares a gap or exemption date itself", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!["node_modules", ".git", "fixtures"].includes(entry.name)) walk(full); continue; }
      if (!entry.name.endsWith(".mjs") || full.endsWith(path.join("core", "gaps.mjs"))) continue;
      const text = fs.readFileSync(full, "utf8");
      if (/\b(until|expires)\s*[<>]=?\s*today|today\s*[<>]=?\s*\w+\.(until|expires)\b/.test(text)) offenders.push(path.relative(root, full));
    }
  };
  for (const dir of ["scripts", "core"]) walk(path.join(root, dir));
  assert.deepEqual(offenders, [], "these files compare gap dates themselves; call gapOpen or gapExpired from core/gaps.mjs");
});
