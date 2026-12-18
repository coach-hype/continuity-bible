#!/usr/bin/env node
/**
 * What this is: the mutation matrix. For every firing gate, a valid pass, a targeted invalid fail, and a restored pass.
 * Why it exists: a gate that only ever passes proves nothing. Each probe runs the production runner, not a copy of it.
 * How to use it: node scripts/mutation-matrix.mjs. It writes docs/3-reference/MUTATION-MATRIX.md.
 * Next step: add a probe for the next gate, then rerun and commit the page.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FALSE_WIRING, wireForReal, disableRealWiring, restoreRealWiring, HELPER_FALSE_WIRING, wireHelperForReal, disableHelperWiring, restoreHelperWiring } from "./false-wiring-probes.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const TMP = fs.realpathSync(os.tmpdir());
const OUT = path.join(ROOT, "docs", "3-reference", "MUTATION-MATRIX.md");
const LEDGER = path.join(ROOT, "gates", "continuity.gates.json");
const SUBSET = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "provenance.gates.json");
const CLEAN = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "clean");

const node = (args, cwd = ROOT) => spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
const gate = (dir, id, sev = "info") => node([path.join(dir, "scripts", "verify-continuity.mjs"), "--root", dir, "--only", id, "--fail-on", sev], dir);
const artGate = (dir, id) => node([path.join(ROOT, "scripts", "verify-continuity.mjs"), "--config", SUBSET, "--root", dir, "--only", id, "--fail-on", "info"]);

const copyRepo = () => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "mutate-matrix-")));
  const dir = path.join(parent, "continuity-bible");
  fs.mkdirSync(dir);
  // The whole tree, so the inventory gate sees every baseline file. Only installed packages stay behind.
  for (const rel of fs.readdirSync(ROOT)) {
    if (rel === "node_modules") continue;
    fs.cpSync(path.join(ROOT, rel), path.join(dir, rel), { recursive: true });
  }
  return { parent, dir };
};

/** The same gate command as gate(), run without blocking, so independent copies can be probed side by side. */
const gateAsync = (dir, id, sev = "info") => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(dir, "scripts", "verify-continuity.mjs"), "--root", dir, "--only", id, "--fail-on", sev], { cwd: dir });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("close", (status) => resolve({ status, stdout, stderr }));
});

const copyCleanArt = () => {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "mutate-art-")));
  fs.cpSync(CLEAN, parent, { recursive: true });
  return parent;
};

const edit = (dir, rel, fn) => {
  const file = path.join(dir, rel);
  fs.writeFileSync(file, fn(fs.readFileSync(file, "utf8")));
};
const editJson = (dir, rel, fn) => {
  const file = path.join(dir, rel);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  fn(data);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};
const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};

/** True 3-state probe for art gates on an isolated copy of the clean art fixture via verify-continuity.mjs. */
const artProbe = (id, mutate, expected, detail) => () => {
  const dir = copyCleanArt();
  try {
    const ledgerPath = path.join(dir, "data", "art-ledger.json");
    const original = fs.readFileSync(ledgerPath);
    const s1 = artGate(dir, id);
    mutate(dir);
    const s2 = artGate(dir, id);
    const out2 = `${s2.stdout}${s2.stderr}`;
    fs.writeFileSync(ledgerPath, original);
    const s3 = artGate(dir, id);
    const pass = s1.status === 0 && s2.status !== 0 && out2.includes(id) && expected.test(out2) && s3.status === 0;
    return { pass, detail };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

/** True 3-state probe on an isolated repo copy via verify-continuity.mjs: valid PASS -> invalid FAIL (intended gate + rule) -> restored PASS. */
const fileProbe = (id, sev, relPaths, mutate, expected, detail) => () => {
  const { parent, dir } = copyRepo();
  const paths = Array.isArray(relPaths) ? relPaths : [relPaths];
  try {
    const snapshots = paths.map((rel) => {
      const full = path.join(dir, rel);
      return { rel, full, bytes: fs.existsSync(full) ? fs.readFileSync(full) : null };
    });
    const s1 = gate(dir, id, sev);
    mutate(dir);
    const s2 = gate(dir, id, sev);
    const out2 = `${s2.stdout}${s2.stderr}`;
    for (const snap of snapshots) {
      if (snap.bytes === null) {
        if (fs.existsSync(snap.full)) fs.rmSync(snap.full, { recursive: true, force: true });
      } else {
        fs.mkdirSync(path.dirname(snap.full), { recursive: true });
        fs.writeFileSync(snap.full, snap.bytes);
      }
    }
    const s3 = gate(dir, id, sev);
    const pass = s1.status === 0 && s2.status !== 0 && out2.includes(id) && expected.test(out2) && s3.status === 0;
    return { pass, detail };
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
};

/**
 * Execution-wiring probe for G09 and G35. A probe check that verify really runs passes; the same call kept as text in a
 * branch that never runs fails; the call put back passes. Then one copy per FALSE_WIRING case names the probe only in a
 * place that is not a run (comments, strings, an unrelated test, a disguised test step, an unused import, an
 * unreachable call), and the gate must fail on every one with its own id and reason.
 */
const wiringProbe = (id, expected) => async () => {
  const fails = (run) => run.status === 1 && `${run.stdout}${run.stderr}`.includes(`FAIL ${id}`) && expected.test(`${run.stdout}${run.stderr}`);
  const { parent, dir } = copyRepo();
  let threeState = false;
  try {
    wireForReal(dir);
    const s1 = await gateAsync(dir, id, "info");
    disableRealWiring(dir);
    const s2 = await gateAsync(dir, id, "info");
    restoreRealWiring(dir);
    const s3 = await gateAsync(dir, id, "info");
    threeState = s1.status === 0 && fails(s2) && s3.status === 0;
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
  const cases = await Promise.all(FALSE_WIRING.map(async (row) => {
    const copy = copyRepo();
    try {
      row.apply(copy.dir);
      return { name: row.name, rejected: fails(await gateAsync(copy.dir, id, "info")) };
    } finally {
      fs.rmSync(copy.parent, { recursive: true, force: true });
    }
  }));
  // G35 also judges gate helpers. A helper verify really calls passes, the call kept only as text fails, the call put
  // back passes; a helper loaded by an unused import, whose own body calls its function, is rejected.
  let helperDetail = "";
  let helperOk = true;
  if (id === "G35-silent-checks") {
    const helperFails = (run) => run.status === 1 && /false-wiring-helper\.mjs runs in no check and is not retired/.test(`${run.stdout}${run.stderr}`);
    const h = copyRepo();
    let helperThree = false;
    try {
      wireHelperForReal(h.dir);
      const s1 = await gateAsync(h.dir, id, "info");
      disableHelperWiring(h.dir);
      const s2 = await gateAsync(h.dir, id, "info");
      restoreHelperWiring(h.dir);
      const s3 = await gateAsync(h.dir, id, "info");
      helperThree = s1.status === 0 && helperFails(s2) && s3.status === 0;
    } finally {
      fs.rmSync(h.parent, { recursive: true, force: true });
    }
    const helperCases = await Promise.all(HELPER_FALSE_WIRING.map(async (row) => {
      const copy = copyRepo();
      try {
        row.apply(copy.dir);
        return { name: row.name, rejected: helperFails(await gateAsync(copy.dir, id, "info")) };
      } finally {
        fs.rmSync(copy.parent, { recursive: true, force: true });
      }
    }));
    const helperMissed = helperCases.filter((row) => !row.rejected).map((row) => row.name);
    helperOk = helperThree && helperMissed.length === 0;
    helperDetail = `; a gate helper verify calls passes, its call kept only in a dead branch fails, put back passes; a ${helperCases.map((row) => row.name).join(", ")} is rejected${helperMissed.length ? ` (NOT rejected: ${helperMissed.join(", ")})` : ""}${helperThree ? "" : " (helper 3-state FAILED)"}`;
  }
  const missed = cases.filter((row) => !row.rejected).map((row) => row.name);
  return {
    pass: threeState && missed.length === 0 && helperOk,
    detail: `a probe check that verify runs passes, the same call kept only in a dead branch fails, the call put back passes; the name alone in a ${cases.map((row) => row.name).join(", ")} is rejected${missed.length ? ` (NOT rejected: ${missed.join(", ")})` : ""}${threeState ? "" : " (3-state FAILED)"}${helperDetail}`,
  };
};

/**
 * Explain-mode probe. Explain must give the same verdict and the same FAIL line as a normal run: valid facts pass,
 * a duplicated fact fails G27 with its reason, a missing facts file fails G27 with the missing-input reason, and the
 * restored file passes.
 */
const explainProbe = () => {
  const { parent, dir } = copyRepo();
  try {
    const facts = path.join(dir, "registry", "facts.json");
    const original = fs.readFileSync(facts);
    const both = () => {
      const explain = node([path.join(dir, "scripts", "verify-continuity.mjs"), "--root", dir, "--only", "G27-facts", "--explain"], dir);
      const normal = node([path.join(dir, "scripts", "verify-continuity.mjs"), "--root", dir, "--only", "G27-facts"], dir);
      const failLine = (run) => (run.stderr.match(/^FAIL G27-facts .*$/m) || [""])[0];
      return { explain, normal, agree: explain.status === normal.status && failLine(explain) === failLine(normal) };
    };
    const valid = both();
    editJson(dir, "registry/facts.json", (d) => { d.facts.push({ ...d.facts[0] }); });
    const invalid = both();
    fs.rmSync(facts);
    const missing = both();
    fs.writeFileSync(facts, original);
    const restored = both();
    const pass = [valid, invalid, missing, restored].every((row) => row.agree)
      && valid.explain.status === 0
      && invalid.explain.status === 1 && /FAIL G27-facts .*id is listed twice/.test(invalid.explain.stderr)
      && missing.explain.status === 1 && /FAIL G27-facts .*missing required input "registry\/facts\.json"/.test(missing.explain.stderr)
      && restored.explain.status === 0;
    return { pass, detail: "explain and normal runs agree on G27-facts: valid exit 0, duplicated fact exit 1 with its reason, missing facts exit 1 with the missing-input reason, restored exit 0" };
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
};

const PROBES = {
  "G01-prompt-tokens": artProbe(
    "G01-prompt-tokens",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].prompt = "ava stone stands at the window"; }),
    /bare name/i,
    "prompt replaces {{ava-stone}} with bare name, then is restored"
  ),
  "G02-picture-hash": artProbe(
    "G02-picture-hash",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].sha256 = "0".repeat(64); }),
    /hashes to|does not match/i,
    "picture sha256 is altered to mismatch bytes, then is restored"
  ),
  "G03-real-ledger-run": fileProbe(
    "G03-real-ledger-run",
    "warn",
    "package.json",
    (dir) => editJson(dir, "package.json", (p) => { p.scripts.verify = p.scripts.verify.split("check-art-ledger").join("echo skipped"); }),
    /check-art-ledger/i,
    "verify stops calling check-art-ledger, then is restored"
  ),
  "G04-maker-judge": artProbe(
    "G04-maker-judge",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].judge = d["plate-one"].history[1].maker; }),
    /made and judged|judge/i,
    "maker is set as judge on a graded try, then is restored"
  ),
  "G05-prompt-placeholder": artProbe(
    "G05-prompt-placeholder",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].prompt = "tbd"; }),
    /placeholder|tbd/i,
    "prompt is replaced with placeholder text, then is restored"
  ),
  "G06-path-hash-pair": artProbe(
    "G06-path-hash-pair",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].sha256 = ""; }),
    /both be set, or both be empty/i,
    "picture path is kept while sha256 is cleared, then is restored"
  ),
  "G07-banned-words": artProbe(
    "G07-banned-words",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => { d["plate-one"].history[1].prompt += ", comic book style"; }),
    /banned word/i,
    "prompt adds a banned word, then is restored"
  ),
  "G08-one-place": artProbe(
    "G08-one-place",
    (dir) => editJson(dir, "data/art-ledger.json", (d) => {
      d["plate-two"].history[0].candidate_path = d["plate-one"].history[1].candidate_path;
      d["plate-two"].history[0].sha256 = d["plate-one"].history[1].sha256;
    }),
    /placed on 2 plates|one place/i,
    "two plates point to the same picture file, then are restored"
  ),
  "G09-wired-checks": wiringProbe("G09-wired-checks", /check-false-wiring-probe\.mjs runs in no check: npm run verify never executed it/),
  "G10-docs-grade": fileProbe(
    "G10-docs-grade",
    "warn",
    "docs/3-reference/GRADE-PROBE.md",
    (dir) => write(dir, "docs/3-reference/GRADE-PROBE.md", "# Probe\n\nThis deliberately long sentence exists only to push the reading grade far above the eighth grade level by stacking subordinate clauses, polysyllabic terminology, and parenthetical elaborations that no plain page would ever need in normal use. The subsequent sentence continues the same unnecessary complexity by enumerating additional multisyllabic constructions, embedded qualifications, and circumlocutory formulations whose sole purpose is to elevate the measured readability score beyond the permitted threshold. A third sentence repeats the pattern once more so the word count and sentence length together exceed the measurement floor that the checker requires before it reports a grade at all.\n"),
    /above 8|grade/i,
    "a doc reading above grade 8 is added, then removed"
  ),
  "G11-server-pipeline": fileProbe(
    "G11-server-pipeline",
    "warn",
    ".gitlab-ci.yml",
    (dir) => edit(dir, ".gitlab-ci.yml", (t) => t.split("npm run verify").join("true")),
    /never runs npm run verify/i,
    "the CI file stops calling npm run verify, then is restored"
  ),
  "G12-publish-guard": fileProbe(
    "G12-publish-guard",
    "info",
    "scripts/guard-publish-target.mjs",
    (dir) => fs.rmSync(path.join(dir, "scripts", "guard-publish-target.mjs")),
    /guard-publish-target\.mjs is missing/i,
    "the publish guard is removed, then restored"
  ),
  "G13-trailers-documented": fileProbe(
    "G13-trailers-documented",
    "warn",
    "AGENTS.md",
    (dir) => edit(dir, "AGENTS.md", (t) => t.replace("Delivers:", "Lands:")),
    /never names the "Delivers:" trailer/i,
    "AGENTS.md stops naming the Delivers trailer, then is restored"
  ),
  "G14-scratch-guard": fileProbe(
    "G14-scratch-guard",
    "info",
    "scripts/git-hooks/pre-commit",
    (dir) => edit(dir, "scripts/git-hooks/pre-commit", (t) => t.replace(/scratch/gi, "notes")),
    /never mentions scratch files/i,
    "the pre-commit hook stops mentioning scratch, then is restored"
  ),
  "G15-private-gate": fileProbe(
    "G15-private-gate",
    "info",
    "scripts/check-private.mjs",
    (dir) => fs.rmSync(path.join(dir, "scripts", "check-private.mjs")),
    /check-private\.mjs is missing/i,
    "the private gate is removed, then restored"
  ),
  "G16-header-gate": fileProbe(
    "G16-header-gate",
    "info",
    "scripts/check-self-explaining.mjs",
    (dir) => fs.rmSync(path.join(dir, "scripts", "check-self-explaining.mjs")),
    /check-self-explaining\.mjs is missing/i,
    "the header gate is removed, then restored"
  ),
  "G17-no-dependencies": fileProbe(
    "G17-no-dependencies",
    "info",
    "package.json",
    (dir) => editJson(dir, "package.json", (p) => { p.dependencies = { "left-pad": "1.0.0" }; }),
    /depends on "left-pad"/i,
    "an npm dependency is added, then removed"
  ),
  "G18-files-cover-reads": fileProbe(
    "G18-files-cover-reads",
    "blocker",
    "package.json",
    (dir) => edit(dir, "package.json", (t) => t.replace('"scripts/"', '"engine/"')),
    /does not ship scripts/i,
    "package files drops scripts/, then is restored"
  ),
  "G19-package-identity": fileProbe(
    "G19-package-identity",
    "warn",
    "package.json",
    (dir) => editJson(dir, "package.json", (p) => { p.name = "wrong-repo"; }),
    /package\.json name is "wrong-repo"/i,
    "package name is changed to wrong-repo, then restored"
  ),
  "G21-stories-covered": fileProbe(
    "G21-stories-covered",
    "warn",
    "examples/probe-story",
    (dir) => write(dir, "examples/probe-story/story/scenes.json", "{\"scenes\":{}}\n"),
    /probe-story\/story is never checked/i,
    "an unchecked story example is added, then removed"
  ),
  "G22-retired-guard": fileProbe(
    "G22-retired-guard",
    "warn",
    "scripts/story.mjs",
    (dir) => edit(dir, "scripts/story.mjs", (t) => t.split("check-story-retired").join("check-story-other")),
    /check-story-retired\.mjs exists but npm run verify never executed it/i,
    "story.mjs stops calling check-story-retired, then is restored"
  ),
  "G23-knowledge": fileProbe(
    "G23-knowledge",
    "blocker",
    "registry/knowledge/jordan-lee.json",
    (dir) => editJson(dir, "registry/knowledge/jordan-lee.json", (k) => {
      k.knows[0].learnedAt = { chapter: 0, scene: 0 };
    }),
    /before the fact was established/i,
    "knowledge record is learned before fact is established, then restored"
  ),
  "G24-props": fileProbe(
    "G24-props",
    "blocker",
    "registry/props.json",
    (dir) => editJson(dir, "registry/props.json", (d) => { d.props[0].owner = ""; }),
    /owner is empty/i,
    "prop owner is cleared, then restored"
  ),
  "G25-proposals": fileProbe(
    "G25-proposals",
    "blocker",
    "proposals/probe-invalid.json",
    (dir) => write(dir, "proposals/probe-invalid.json", JSON.stringify({
      id: "wrong-id",
      target: { registry: "canon/x.json", record: "x" },
      builtOn: { canonHash: "sha256:0000" },
      evidence: [],
    }, null, 2)),
    /does not match the file name|not a writable record/i,
    "an invalid proposal targeting canon is added, then removed"
  ),
  "G26-world": fileProbe(
    "G26-world",
    "warn",
    "registry/world/probe-entry",
    (dir) => write(dir, "registry/world/probe-entry/v2.json", JSON.stringify({
      schema_version: "world-entry.v1",
      entry: "probe-entry",
      version: 2,
      supersedes: 1,
      summary: "missing v1",
      evidence: [{ file: "canon/world.md", lines: "1-2" }],
    }, null, 2)),
    /version 1 is missing/i,
    "a world entry starts at v2 without v1, then is removed"
  ),
  "G27-facts": fileProbe(
    "G27-facts",
    "blocker",
    "registry/facts.json",
    (dir) => editJson(dir, "registry/facts.json", (d) => { d.facts.push({ ...d.facts[0] }); }),
    /id is listed twice/i,
    "a fact id is duplicated, then restored"
  ),
  "G28-receipts": fileProbe(
    "G28-receipts",
    "warn",
    "registry/facts.json",
    (dir) => edit(dir, "registry/facts.json", (t) => t.replace('"statement"', '"statement_edit_probe"')),
    /recorded sha256|now sha256/i,
    "an input changes after the last receipt, then is restored"
  ),
  "G29-journal": fileProbe(
    "G29-journal",
    "blocker",
    "logs/story-mutations.jsonl",
    (dir) => edit(dir, "logs/story-mutations.jsonl", (text) => {
      const lines = text.split("\n").filter(Boolean);
      const entry = JSON.parse(lines[0]);
      entry.reason = `${entry.reason} (hand edit)`;
      lines[0] = JSON.stringify(entry);
      return `${lines.join("\n")}\n`;
    }),
    /hash|mismatch|hand edit/i,
    "one journal line is edited, then restored"
  ),
  "G30-inventory": fileProbe(
    "G30-inventory",
    "blocker",
    "scripts/check-private.mjs",
    (dir) => fs.rmSync(path.join(dir, "scripts", "check-private.mjs")),
    /check-private\.mjs|inventory|missing/i,
    "one legacy script is removed, then restored"
  ),
  "G31-pins": fileProbe(
    "G31-pins",
    "warn",
    "examples/continuity-sync.template.json",
    (dir) => editJson(dir, "examples/continuity-sync.template.json", (data) => {
      data.files = data.files.filter((row) => row.source !== "core/hash.mjs");
    }),
    /core\/hash\.mjs|pin|missing/i,
    "manifest drops a file another engine file imports, then is restored"
  ),
  "G32-spine-identity": fileProbe(
    "G32-spine-identity",
    "blocker",
    "core/hash.mjs",
    (dir) => edit(dir, "core/hash.mjs", (t) => t.replace('"generatedAt", ', "")),
    /volatile field changed the hash/i,
    "hash stops dropping a volatile field, then is restored"
  ),
  "G33-gaps": fileProbe(
    "G33-gaps",
    "warn",
    "gaps/continuity-gaps.json",
    (dir) => editJson(dir, "gaps/continuity-gaps.json", (data) => {
      data.gaps.push({ rule: "probe-miss", reason: "a probe", until: "2027-03-31", count: 0 });
    }),
    /probe-miss|count/i,
    "a gap claims 0 misses while the count is not zero, then is restored"
  ),
  "G34-schema-home": fileProbe(
    "G34-schema-home",
    "warn",
    "scripts/probe.v1.schema.json",
    (dir) => write(dir, "scripts/probe.v1.schema.json", "{\"$id\":\"https://example.invalid/probe\"}\n"),
    /schema file\(s\) still live under scripts\//i,
    "a second schema home appears under scripts/, then is removed"
  ),
  "G35-silent-checks": wiringProbe("G35-silent-checks", /check-false-wiring-probe\.mjs runs in no check and is not retired/),
  "G36-production-state": fileProbe(
    "G36-production-state",
    "blocker",
    "registry/production-state.json",
    (dir) => editJson(dir, "registry/production-state.json", (record) => { record.shots["01"].decision.sha256 = "0".repeat(64); }),
    /decision\.sha256 does not match/i,
    "the production state decision hash is changed, then restored"
  ),
};

async function main() {
  const ledger = JSON.parse(fs.readFileSync(LEDGER, "utf8"));
  const rows = [];
  for (const entry of ledger.gates) {
    if (entry.state === "retired") {
      const retired = entry.retired || {};
      const valid = Boolean(retired.reason && retired.owner && retired.date);
      rows.push({ id: entry.id, state: "retired", probe: "disposition", result: valid ? "retired(reason, owner, date)" : "FAILED", detail: retired.reason || "missing reason" });
      continue;
    }
    const probe = PROBES[entry.id];
    if (!probe) {
      rows.push({ id: entry.id, state: entry.state, probe: "missing", result: "FAILED", detail: "no probe is defined for this firing gate" });
      continue;
    }
    const result = await probe();
    rows.push({ id: entry.id, state: entry.state, probe: "defined", result: result.pass ? "pass → fail → pass" : "FAILED PROBE", detail: result.detail });
  }
  const explain = explainProbe();
  rows.push({ id: "explain mode", state: "runner", probe: "defined", result: explain.pass ? "pass → fail → fail → pass" : "FAILED PROBE", detail: explain.detail });
  const firing = rows.filter((row) => row.state === "firing");
  const defined = firing.filter((row) => row.probe === "defined").length;
  const failed = rows.filter((row) => row.result.startsWith("FAILED")).length;
  const md = `# Mutation matrix (generated by scripts/mutation-matrix.mjs)

**What this is:** one row per gate. Every firing gate shows a valid pass, a targeted invalid fail, and a restored pass.
**Why it exists:** a gate that only ever passes proves nothing. Each probe runs the production runner on a mutated copy and names the rule it broke.
**How to use it:** run \`node scripts/mutation-matrix.mjs\` and compare the table.
**Next step:** add a probe for the next gate, rerun, and commit the page.

Generated: ${new Date().toISOString()}. Firing gates with a probe: ${defined} of ${firing.length}. Failed probes: ${failed}.

| Gate | State | Probe | Valid → invalid → restored | What the probe changed |
| :--- | :--- | :--- | :--- | :--- |
${rows.map((row) => `| ${row.id} | ${row.state} | ${row.probe} | ${row.result} | ${row.detail} |`).join("\n")}
`;
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, md);
  console.log(`mutation matrix: ${defined}/${firing.length} firing gates probed, ${failed} failed. Wrote ${path.relative(ROOT, OUT)}`);
  process.exit(failed ? 1 : 0);
}

await main();
