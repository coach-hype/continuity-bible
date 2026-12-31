/**
 * What this is: the test for the continuity gate. It runs the real command on a clean folder and a broken folder, then checks the gate list itself.
 * Why it exists: a gate that never fails is decoration. One fixture must pass, one must fail on every rule it breaks, and the command must refuse bad input.
 * How to use it: run npm test. Each case starts the gate as a child process, the same way a person runs it.
 * Next step: when a gate is added, add a break to the broken fixture and a matching case here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isTestStep, verifySteps } from "../scripts/verify-continuity.mjs";
import { FALSE_WIRING, PROBE, wireForReal, disableRealWiring, restoreRealWiring, HELPER, HELPER_FALSE_WIRING, wireHelperForReal, disableHelperWiring, restoreHelperWiring } from "../scripts/false-wiring-probes.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GATE = path.join(ROOT, "scripts", "verify-continuity.mjs");
const SUBSET = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "provenance.gates.json");
const CLEAN = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "clean");
const BROKEN = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "broken");
const SHIPPED = path.join(ROOT, "gates", "continuity.gates.json");
const STYLE = path.join(ROOT, "proposals", "gates-phase-3", "scripts", "lint-prompt-style.mjs");
const { nameProblems } = await import("../proposals/gates-phase-3/scripts/lint-prompt-style.mjs");
const PROV = path.join(ROOT, "proposals", "gates-phase-3", "scripts", "verify-art-provenance.mjs");

/** Run a node script and return its exit code, stdout and stderr. */
function node(script, args) {
  const out = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  return { code: out.status, stdout: out.stdout || "", stderr: out.stderr || "" };
}

test("the clean fixture passes every art gate", () => {
  const { code, stdout } = node(GATE, ["--config", SUBSET, "--root", CLEAN]);
  assert.equal(code, 0, `expected a pass, got exit ${code}`);
  assert.match(stdout, /continuity gate: pass \(0 blocker, 0 warn, 0 info/);
  for (const id of ["G01", "G02", "G04", "G05", "G06", "G07", "G08"]) {
    assert.match(stdout, new RegExp(`^ok   ${id}-`, "m"), `${id} did not pass`);
  }
});

test("the broken fixture fails and every art rule names its break", () => {
  const { code, stderr, stdout } = node(GATE, ["--config", SUBSET, "--root", BROKEN]);
  assert.equal(code, 1, `expected a fail, got exit ${code}`);
  assert.match(stderr, /G01-prompt-tokens INV-001 \[blocker\].*bare name "ava stone"/);
  assert.match(stderr, /G01-prompt-tokens: .*pronoun "she"/);
  assert.match(stderr, /G02-picture-hash INV-002 \[blocker\].*hashes to/);
  assert.match(stderr, /G04-maker-judge INV-004 \[warn\].*made and judged this try/);
  assert.match(stderr, /G05-prompt-placeholder INV-005 \[warn\].*placeholder text "tbd"/);
  assert.match(stderr, /G06-path-hash-pair INV-006 \[info\].*both be set, or both be empty/);
  assert.match(stderr, /G07-banned-words INV-007 \[info\].*banned word "comic book"/);
  assert.match(stderr, /G08-one-place INV-008 \[warn\].*placed on 2 plates/);
  assert.match(stdout, /continuity gate: fail \(2 blocker, 0 warn, 0 info; failing on blocker and above; 5 more below the line\)/);
});

test("a warn gate fails the run only when --fail-on warn asks it to", () => {
  const lenient = node(GATE, ["--config", SUBSET, "--root", BROKEN, "--only", "G04-maker-judge"]);
  assert.equal(lenient.code, 0, "a warn is not a blocker, so the default run passes");
  const strict = node(GATE, ["--config", SUBSET, "--root", BROKEN, "--only", "G04-maker-judge", "--fail-on", "warn"]);
  assert.equal(strict.code, 1, "with --fail-on warn the same gate fails the run");
  const info = node(GATE, ["--config", SUBSET, "--root", BROKEN, "--only", "INV-006", "--fail-on", "info"]);
  assert.equal(info.code, 1, "an info gate can fail the run when asked");
});

test("the command refuses bad input instead of passing it", () => {
  const badFlag = node(GATE, ["--config", SUBSET, "--root", CLEAN, "--fail-on", "loud"]);
  assert.equal(badFlag.code, 2);
  assert.match(badFlag.stderr, /--fail-on must be blocker, warn or info/);
  const badArg = node(GATE, ["--nonsense"]);
  assert.equal(badArg.code, 2);
  const badGate = node(GATE, ["--config", SUBSET, "--root", CLEAN, "--only", "G99-nope"]);
  assert.equal(badGate.code, 2);
  assert.match(badGate.stderr, /no gate matches/);
});

test("--json prints the same answer the exit code gives", () => {
  const broken = node(GATE, ["--config", SUBSET, "--root", BROKEN, "--json"]);
  assert.equal(broken.code, 1);
  const parsed = JSON.parse(broken.stdout);
  assert.equal(parsed.results.length, 7);
  const clean = node(GATE, ["--config", SUBSET, "--root", CLEAN, "--json"]);
  assert.equal(clean.code, 0);
  assert.equal(JSON.parse(clean.stdout).results.filter((row) => row.status === "ok").length, 7);
});

test("each proposal script runs alone, red on broken and green on clean", () => {
  const red = node(STYLE, ["--ledger", path.join(BROKEN, "data", "art-ledger.json"), "--root", BROKEN]);
  assert.equal(red.code, 1);
  assert.match(red.stderr, /INV-001|bare name/);
  const green = node(STYLE, ["--ledger", path.join(CLEAN, "data", "art-ledger.json"), "--root", CLEAN]);
  assert.equal(green.code, 0);
  const provRed = node(PROV, ["--ledger", path.join(BROKEN, "data", "art-ledger.json"), "--root", BROKEN]);
  assert.equal(provRed.code, 1);
  assert.match(provRed.stderr, /hashes to/);
  const provGreen = node(PROV, ["--ledger", path.join(CLEAN, "data", "art-ledger.json"), "--root", CLEAN]);
  assert.equal(provGreen.code, 0);
});

test("the clean repo fixture passes every legacy gate and fails closed on a missing record", () => {
  const fixture = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "repo-clean", "continuity-bible");
  const { code, stdout, stderr } = node(GATE, ["--root", fixture]);
  for (let n = 1; n <= 22; n += 1) {
    const id = `G${String(n).padStart(2, "0")}-`;
    assert.match(stdout, new RegExp(`^(ok   |retired )${id}`, "m"), `${id} must pass or be retired on a clean repo`);
  }
  assert.equal(code, 1, "a repo with no record data must fail closed, not pass on silence");
  assert.match(stderr, /G23-knowledge|G24-props/, "a record gate must name the missing input");
  assert.doesNotMatch(stdout + stderr, /SKIP/, "no gate may hide in SKIP");
});

test("the runner replays the real verify steps and leaves tests out of the wiring evidence", () => {
  assert.deepEqual(verifySteps('node a.mjs && node b.mjs --x "p && q" && npm run c'), ["node a.mjs", 'node b.mjs --x "p && q"', "npm run c"]);
  assert.equal(isTestStep("node --test --test-concurrency=1"), true, "node's test runner is a test step");
  assert.equal(isTestStep("npm test"), true);
  assert.equal(isTestStep("env CI=1 node --test test/x.test.mjs"), true, "an env prefix does not disguise a test step");
  assert.equal(isTestStep("CI=1 node --test"), true, "a bare assignment does not disguise a test step");
  assert.equal(isTestStep("env -i node --test"), true);
  assert.equal(isTestStep("env CI=1 node scripts/check.mjs"), false, "an env prefix on a check is still a check run");
  assert.equal(isTestStep("node scripts/check-art-ledger.mjs --test"), false, "a script's own --test flag is a run of that script");
  const verify = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts.verify;
  assert.ok(verifySteps(verify).some((step) => isTestStep(step)), "the real verify has a test step, and it is left out");
});

test("the shipped gate list covers every rule once and names a real check", () => {
  const config = JSON.parse(fs.readFileSync(SHIPPED, "utf8"));
  const gateText = fs.readFileSync(GATE, "utf8");
  assert.ok(config.gates.length >= 35, "every spine gate is in the ledger");
  const ids = config.gates.map((gate) => gate.id);
  assert.equal(new Set(ids).size, ids.length, "gate ids are unique");
  const rules = config.gates.map((gate) => gate.inv);
  assert.equal(new Set(rules).size, rules.length, "no rule has two gates");
  for (let n = 1; n <= 22; n += 1) {
    assert.ok(rules.includes(`INV-${String(n).padStart(3, "0")}`), `INV-${String(n).padStart(3, "0")} has no gate`);
  }
  for (const gate of config.gates) {
    assert.match(gate.id, /^G\d{2}-[a-z0-9-]+$/, `bad gate id: ${gate.id}`);
    assert.ok(["blocker", "warn", "info"].includes(gate.severity), `bad severity: ${gate.id}`);
    assert.ok(["firing", "retired"].includes(gate.state), `gate ${gate.id} must be firing or retired, not ${gate.state}`);
    if (gate.state === "retired") {
      for (const key of ["reason", "owner", "date"]) assert.ok(gate.retired?.[key], `retired gate ${gate.id} needs ${key}`);
    }
    assert.ok(gate.message && gate.message.length > 20, `gate ${gate.id} has no message`);
    assert.ok(gate.fix && gate.fix.length > 10, `gate ${gate.id} has no fix`);
    assert.ok(gateText.includes(`"${gate.check}":`), `gate ${gate.id} names the check "${gate.check}", which is not implemented`);
  }
  assert.ok(config.gates.filter((gate) => gate.severity === "blocker").length >= 4, "at least four rules can stop a merge");
});

test("a file path is not a typed character name", () => {
  const item = { attempt: 1, prompt: "Wide shot. The picture on disk is assets/panels/drf_the_roommate_bob_barker_and_chloe.png. {{alex-rivera}} sits." };
  const problems = nameProblems("plate", item, ["jordan-lee"]);
  assert.equal(problems.filter((p) => p.message.includes("bare name")).length, 0, "a plate id inside a file path must not read as a typed name");
});

/** Copy a minimal repo root for isolated production-runner regression tests. */
function makeTempRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cg-reg-")));
  for (const rel of ["canon", "registry", "schemas", "core", "scripts", "examples", "gaps", "gates", "docs", "character-registry.json", "package.json", "logs", "test", "test-support", "research", "proposals", "receipts", ".gitlab-ci.yml", ".gitignore", "AGENTS.md", "README.md"]) {
    const src = path.join(ROOT, rel);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, rel), { recursive: true });
  }
  return dir;
}

test("consumer mode requires real data/art-ledger.json, rejects missing or invalid, and passes when restored", () => {
  const dir = makeTempRepo();
  try {
    // Even with framework fixtures present, --consumer must fail when data/art-ledger.json is missing.
    const missing = node(GATE, ["--root", dir, "--consumer", "--only", "G01-prompt-tokens"]);
    assert.equal(missing.code, 1, "missing consumer ledger must fail closed");
    assert.match(missing.stderr, /missing required input "data\/art-ledger\.json"/);

    // Copy valid consumer ledger and pictures into consumer root.
    fs.cpSync(path.join(CLEAN, "data"), path.join(dir, "data"), { recursive: true });
    fs.cpSync(path.join(CLEAN, "pictures"), path.join(dir, "pictures"), { recursive: true });
    const valid = node(GATE, ["--root", dir, "--consumer", "--only", "G01-prompt-tokens"]);
    assert.equal(valid.code, 0, `valid consumer ledger must pass: ${valid.stderr}`);

    // Mutate consumer ledger to break G01.
    const ledgerFile = path.join(dir, "data", "art-ledger.json");
    const original = fs.readFileSync(ledgerFile, "utf8");
    const mutated = JSON.parse(original);
    mutated["plate-one"].history[1].prompt = "she stands at the window";
    fs.writeFileSync(ledgerFile, `${JSON.stringify(mutated, null, 2)}\n`);
    const invalid = node(GATE, ["--root", dir, "--consumer", "--only", "G01-prompt-tokens"]);
    assert.equal(invalid.code, 1, "invalid consumer ledger must fail");
    assert.match(invalid.stderr, /G01-prompt-tokens.*pronoun/);

    // Restore valid consumer ledger.
    fs.writeFileSync(ledgerFile, original);
    const restored = node(GATE, ["--root", dir, "--consumer", "--only", "G01-prompt-tokens"]);
    assert.equal(restored.code, 0, "restored consumer ledger must pass");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("explain mode lists all mandatory gates and exits nonzero when a mandatory gate fails", () => {
  const ok = node(GATE, ["--root", ROOT, "--explain"]);
  assert.equal(ok.code, 0, `explain mode exits 0 when all mandatory gates pass: ${ok.stderr}`);
  assert.match(ok.stdout, /explain: 37 gates, 36 firing, 1 retired/);
  assert.match(ok.stdout, /continuity gate: pass/, "explain prints the same verdict line as a normal run");
});

test("explain mode exposes the real failure and agrees with a normal run: valid, invalid, missing, restored", () => {
  const dir = makeTempRepo();
  try {
    const facts = path.join(dir, "registry", "facts.json");
    const original = fs.readFileSync(facts);
    const both = () => ({
      explain: node(GATE, ["--root", dir, "--only", "G27-facts", "--explain"]),
      normal: node(GATE, ["--root", dir, "--only", "G27-facts"]),
    });
    const failLine = (run) => (run.stderr.match(/^FAIL G27-facts .*$/m) || [""])[0];

    const valid = both();
    assert.equal(valid.explain.code, 0, `valid facts pass in explain mode: ${valid.explain.stderr}`);
    assert.equal(valid.normal.code, 0);
    assert.match(valid.explain.stdout, /^G27-facts\s+INV-027\s+blocker\s+OK /m, "explain shows each gate's id, severity and status");

    const data = JSON.parse(original);
    data.facts.push({ ...data.facts[0] });
    fs.writeFileSync(facts, `${JSON.stringify(data, null, 2)}\n`);
    const invalid = both();
    assert.equal(invalid.explain.code, 1, "a duplicated fact fails in explain mode");
    assert.match(invalid.explain.stdout, /^G27-facts\s+INV-027\s+blocker\s+FAIL /m);
    assert.match(invalid.explain.stderr, /^FAIL G27-facts INV-027 \[blocker\]: .*id is listed twice/m, "explain prints the failure reason, not only metadata");
    assert.equal(invalid.normal.code, invalid.explain.code, "explain and normal runs give the same verdict");
    assert.equal(failLine(invalid.explain), failLine(invalid.normal), "explain and normal runs print the same FAIL line");

    fs.rmSync(facts);
    const missing = both();
    assert.equal(missing.explain.code, 1, "missing facts fail in explain mode");
    assert.match(missing.explain.stderr, /^FAIL G27-facts INV-027 \[blocker\]: .*missing required input "registry\/facts\.json"/m);
    assert.equal(missing.normal.code, missing.explain.code);
    assert.equal(failLine(missing.explain), failLine(missing.normal));

    fs.writeFileSync(facts, original);
    const restored = both();
    assert.equal(restored.explain.code, 0, `restored facts pass in explain mode: ${restored.explain.stderr}`);
    assert.equal(restored.normal.code, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A gate list with only G09 and G35, so one replay of verify judges both gates at once. */
function wiringConfig(dir) {
  const config = JSON.parse(fs.readFileSync(SHIPPED, "utf8"));
  config.gates = config.gates.filter((gate) => gate.id === "G09-wired-checks" || gate.id === "G35-silent-checks");
  const file = path.join(dir, "wiring.gates.json");
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

/** Run the production runner without blocking, so separate temp copies can run side by side. */
function gateAsync(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [GATE, ...args]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

const G09_REASON = /^FAIL G09-wired-checks INV-009 \[blocker\]: .*scripts\/check-false-wiring-probe\.mjs runs in no check: npm run verify never executed it/m;
const G35_REASON = /^(FAIL G35-silent-checks INV-035 \[blocker\]: .*|\s+G35-silent-checks: )scripts\/check-false-wiring-probe\.mjs runs in no check and is not retired/m;

test("G09 and G35 reject a check whose name only sits in a comment, string, test, unused import or dead branch", async () => {
  const runs = await Promise.all(FALSE_WIRING.map(async (row) => {
    const dir = makeTempRepo();
    try {
      row.apply(dir);
      assert.ok(fs.existsSync(path.join(dir, PROBE)), `${row.name}: the probe check is planted`);
      return { name: row.name, ...(await gateAsync(["--config", wiringConfig(dir), "--root", dir, "--fail-on", "info"])) };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }));
  for (const run of runs) {
    assert.equal(run.code, 1, `${run.name}: a name that never runs must fail`);
    assert.match(run.stderr, G09_REASON, `${run.name}: G09 names the probe and why`);
    assert.match(run.stderr, G35_REASON, `${run.name}: G35 names the probe and why`);
  }
});

test("G09 and G35 pass a check verify really runs, fail when the call is kept only as text, and pass when it is restored", () => {
  const dir = makeTempRepo();
  try {
    const config = wiringConfig(dir);
    wireForReal(dir);
    const valid = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(valid.code, 0, `a genuinely invoked check passes: ${valid.stderr}`);
    assert.match(valid.stdout, /^ok   G09-wired-checks/m);
    assert.match(valid.stdout, /^ok   G35-silent-checks/m);

    disableRealWiring(dir);
    assert.match(fs.readFileSync(path.join(dir, "scripts", "check.mjs"), "utf8"), /check-false-wiring-probe\.mjs/, "the text still names the probe");
    const invalid = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(invalid.code, 1, "a call that never runs fails, though its text is still there");
    assert.match(invalid.stderr, G09_REASON);
    assert.match(invalid.stderr, G35_REASON);

    restoreRealWiring(dir);
    const restored = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(restored.code, 0, `the restored call passes: ${restored.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const HELPER_REASON = /scripts\/gates\/false-wiring-helper\.mjs runs in no check and is not retired/;

test("G35 counts a gate helper only when verify calls it: not when an unused import makes its own body call it", () => {
  for (const row of HELPER_FALSE_WIRING) {
    const dir = makeTempRepo();
    try {
      row.apply(dir);
      assert.ok(fs.existsSync(path.join(dir, HELPER)), `${row.name}: the helper is planted`);
      const run = node(GATE, ["--config", wiringConfig(dir), "--root", dir, "--fail-on", "info"]);
      assert.equal(run.code, 1, `${row.name}: loading is not a call, so G35 must fail`);
      assert.match(run.stderr, HELPER_REASON, `${row.name}: G35 names the helper and why`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = makeTempRepo();
  try {
    const config = wiringConfig(dir);
    wireHelperForReal(dir);
    const valid = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(valid.code, 0, `a helper verify really calls passes: ${valid.stderr}`);
    disableHelperWiring(dir);
    assert.match(fs.readFileSync(path.join(dir, "scripts", "check.mjs"), "utf8"), /probeUseHelper\(\)/, "the text still calls the helper");
    const invalid = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(invalid.code, 1, "a helper call that never runs fails, though its text and import are still there");
    assert.match(invalid.stderr, HELPER_REASON);
    restoreHelperWiring(dir);
    const restored = node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    assert.equal(restored.code, 0, `the restored helper call passes: ${restored.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("G35 fails a retirement for a file verify runs, and a retirement for a file that is gone", () => {
  const dir = makeTempRepo();
  try {
    const config = JSON.parse(fs.readFileSync(wiringConfig(dir), "utf8"));
    config.gates = config.gates.filter((gate) => gate.id === "G35-silent-checks");
    config.retired_checks.push(
      { file: "scripts/check-private.mjs", reason: "probe: a stale retirement", owner: "probe", date: "2026-12-12" },
      { file: "scripts/gates/no-such-tool.mjs", reason: "probe: a missing file", owner: "probe", date: "2026-12-12" },
    );
    const file = path.join(dir, "stale.gates.json");
    fs.writeFileSync(file, JSON.stringify(config));
    const run = node(GATE, ["--config", file, "--root", dir, "--fail-on", "info"]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /scripts\/check-private\.mjs is retired in the ledger, but npm run verify executed it/);
    assert.match(run.stderr, /scripts\/gates\/no-such-tool\.mjs is retired in the ledger but is not in the repo/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a traced replay cannot judge itself: the execution gates fail closed when the trace variable is set", () => {
  const out = spawnSync(process.execPath, [GATE, "--root", ROOT, "--only", "G09-wired-checks"], { encoding: "utf8", env: { ...process.env, CONTINUITY_EXEC_TRACE: path.join(os.tmpdir(), "unused-trace.jsonl") } });
  assert.equal(out.status, 1);
  assert.match(out.stderr, /FAIL G09-wired-checks .*inside a traced verify replay/);
});

test("missing checkers, gate implementations, authority files, schemas, and requires fail closed", () => {
  const dir = makeTempRepo();
  try {
    // Missing art checker.
    const styleChecker = path.join(dir, "proposals", "gates-phase-3", "scripts", "lint-prompt-style.mjs");
    const styleBytes = fs.readFileSync(styleChecker);
    fs.rmSync(styleChecker);
    const noArtChecker = node(GATE, ["--root", dir, "--only", "G01-prompt-tokens"]);
    assert.equal(noArtChecker.code, 1);
    assert.match(noArtChecker.stderr, /missing art checker "lint-prompt-style\.mjs"/);
    fs.writeFileSync(styleChecker, styleBytes);

    // Missing gate implementation.
    const g23 = path.join(dir, "scripts", "gates", "g23-knowledge.mjs");
    const g23Bytes = fs.readFileSync(g23);
    fs.rmSync(g23);
    const noGateImpl = node(GATE, ["--root", dir, "--only", "G23-knowledge"]);
    assert.equal(noGateImpl.code, 1);
    assert.match(noGateImpl.stderr, /missing gate implementation "scripts\/gates\/g23-knowledge\.mjs"/);
    fs.writeFileSync(g23, g23Bytes);

    // Missing authority file.
    const props = path.join(dir, "registry", "props.json");
    const propsBytes = fs.readFileSync(props);
    fs.rmSync(props);
    const noAuth = node(GATE, ["--root", dir, "--only", "G24-props"]);
    assert.equal(noAuth.code, 1);
    assert.match(noAuth.stderr, /missing required input "registry\/props\.json"/);
    fs.writeFileSync(props, propsBytes);

    // Missing schema.
    const schema = path.join(dir, "schemas", "continuity", "proposal.v1.schema.json");
    const schemaBytes = fs.readFileSync(schema);
    fs.rmSync(schema);
    const noSchema = node(GATE, ["--root", dir, "--only", "G25-proposals"]);
    assert.equal(noSchema.code, 1);
    assert.match(noSchema.stderr, /missing required input "schemas\/continuity\/proposal\.v1\.schema\.json"/);
    fs.writeFileSync(schema, schemaBytes);

    // Missing declared requires dependency in custom config.
    const cfgPath = path.join(dir, "custom.gates.json");
    fs.writeFileSync(cfgPath, JSON.stringify({
      version: "gates.v1",
      failOn: "blocker",
      gates: [{
        id: "G98-dep-test",
        inv: "INV-098",
        severity: "blocker",
        check: "no-dependencies",
        message: "Requires missing dep.",
        fix: "Add dep.",
        state: "firing",
        requires: ["missing/dependency.json"],
      }],
    }));
    const noDep = node(GATE, ["--config", cfgPath, "--root", dir]);
    assert.equal(noDep.code, 1);
    assert.match(noDep.stderr, /missing required input "missing\/dependency\.json"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("G17 lets only plugins/ and apps/ use packages, and keeps the engine away from them", () => {
  const dir = makeTempRepo();
  try {
    const run = () => node(GATE, ["--root", dir, "--only", "G17-no-dependencies", "--fail-on", "info"]);
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
    const uses = JSON.stringify({ name: "x", dependencies: { zod: "1.0.0" } });
    put("plugins/one/package.json", uses);
    put("apps/two/package.json", JSON.stringify({ name: "y", devDependencies: { electron: "1.0.0" } }));
    assert.equal(run().code, 0, "a plugin and an app may use packages");

    put("scripts/sub/package.json", uses);
    const engine = run();
    assert.equal(engine.code, 1);
    assert.match(engine.stderr + engine.stdout, /scripts\/sub\/package\.json depends on "zod"/);
    fs.rmSync(path.join(dir, "scripts/sub"), { recursive: true });

    put("scripts/leak.mjs", 'import { x } from "../plugins/one/index.mjs";\n');
    const leak = run();
    assert.equal(leak.code, 1);
    assert.match(leak.stderr + leak.stdout, /leak\.mjs loads code from plugins\/ or apps\//);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("schema-home enforcement rejects script-side duplicates even with gaps, and fails when canonical schema is missing", async () => {
  const dir = makeTempRepo();
  try {
    // Script-side duplicate triggers G34-schema-home failure.
    const stray = path.join(dir, "scripts", "continuity", "knowledge.v1.schema.json");
    fs.mkdirSync(path.dirname(stray), { recursive: true });
    fs.copyFileSync(path.join(dir, "schemas", "continuity", "knowledge.v1.schema.json"), stray);
    const withStray = node(GATE, ["--root", dir, "--only", "G34-schema-home", "--fail-on", "warn"]);
    assert.equal(withStray.code, 1);
    assert.match(withStray.stderr, /schema file\(s\) still live under scripts\//);

    // Even with a dated gap entry, G34-schema-home still fails closed.
    const gapsFile = path.join(dir, "gaps", "continuity-gaps.json");
    const gaps = JSON.parse(fs.readFileSync(gapsFile, "utf8"));
    gaps.gaps.push({ rule: "stray-script-schemas", reason: "test", until: "2027-03-31", count: 1 });
    fs.writeFileSync(gapsFile, JSON.stringify(gaps, null, 2));
    const withGap = node(GATE, ["--root", dir, "--only", "G34-schema-home", "--fail-on", "warn"]);
    assert.equal(withGap.code, 1, "dated gap cannot excuse schema-home violation");

    // Removing canonical schema causes schema resolution / gate to fail even if script-side duplicate exists!
    const canonical = path.join(dir, "schemas", "continuity", "knowledge.v1.schema.json");
    const canonicalBytes = fs.readFileSync(canonical);
    fs.rmSync(canonical);
    const missingCanonical = node(path.join(dir, "scripts", "gates", "g23-knowledge.mjs"), ["--root", dir]);
    assert.notEqual(missingCanonical.code, 0, "script-side duplicate must not satisfy missing canonical schema");

    // Restore canonical and remove stray -> passes.
    fs.writeFileSync(canonical, canonicalBytes);
    fs.rmSync(path.join(dir, "scripts", "continuity"), { recursive: true, force: true });
    const restored = node(GATE, ["--root", dir, "--only", "G34-schema-home", "--fail-on", "warn"]);
    assert.equal(restored.code, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("G31 pin closure fails on missing pin, duplicate pin, and modified source bytes", () => {
  const dir = makeTempRepo();
  try {
    const tplPath = path.join(dir, "examples", "continuity-sync.template.json");
    const original = fs.readFileSync(tplPath, "utf8");

    // Missing pin fails G31-pins.
    const missing = JSON.parse(original);
    missing.files = missing.files.filter((r) => r.source !== "scripts/gates/g23-knowledge.mjs");
    fs.writeFileSync(tplPath, `${JSON.stringify(missing, null, 2)}\n`);
    const rMissing = node(GATE, ["--root", dir, "--only", "G31-pins", "--fail-on", "warn"]);
    assert.equal(rMissing.code, 1, "missing pin must fail G31-pins");

    // Duplicate pin fails G31-pins.
    const dup = JSON.parse(original);
    dup.files.push({ ...dup.files.find((r) => r.source === "scripts/gates/g23-knowledge.mjs") });
    fs.writeFileSync(tplPath, `${JSON.stringify(dup, null, 2)}\n`);
    const rDup = node(GATE, ["--root", dir, "--only", "G31-pins", "--fail-on", "warn"]);
    assert.equal(rDup.code, 1, "duplicate pin must fail G31-pins");

    // Restore template.
    fs.writeFileSync(tplPath, original);
    const rOk = node(GATE, ["--root", dir, "--only", "G31-pins", "--fail-on", "warn"]);
    assert.equal(rOk.code, 0, "restored template must pass G31-pins");

    // Offline consumer sync verification fails if a pinned source file is modified.
    const consumerDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cg-sync-")));
    try {
      const manifest = JSON.parse(original);
      manifest.bible = { commit: "offline-test-commit" };
      for (const row of manifest.files) {
        const srcBytes = fs.readFileSync(path.join(dir, row.source));
        row.sha256 = crypto.createHash("sha256").update(srcBytes).digest("hex");
        const dst = path.join(consumerDir, row.target);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, srcBytes);
      }
      const consumerManifest = path.join(consumerDir, "continuity-sync.json");
      fs.writeFileSync(consumerManifest, `${JSON.stringify(manifest, null, 2)}\n`);
      const syncScript = path.join(dir, "scripts", "sync-continuity-ssot.mjs");
      const env = { ...process.env, CONTINUITY_CONSUMER_ROOT: consumerDir };
      delete env.STORY_BIBLER_DIR;
      delete env.CONTINUITY_BIBLE_DIR;

      const verifyOk = spawnSync(process.execPath, [syncScript, "--check", consumerManifest], { encoding: "utf8", cwd: consumerDir, env });
      assert.equal(verifyOk.status, 0, `consumer verify failed: ${verifyOk.stderr}${verifyOk.stdout}`);

      // Modify a pinned file in consumerDir -> --check fails.
      const pinnedTarget = path.join(consumerDir, "scripts", "continuity-bible", "scripts", "gates", "g23-knowledge.mjs");
      fs.appendFileSync(pinnedTarget, "\n// tampered\n");
      const verifyFail = spawnSync(process.execPath, [syncScript, "--check", consumerManifest], { encoding: "utf8", cwd: consumerDir, env });
      assert.notEqual(verifyFail.status, 0, "modified pinned file must fail consumer verification");
      assert.match(`${verifyFail.stdout}${verifyFail.stderr}`, /\[CHANGED\].*g23-knowledge\.mjs/);
    } finally {
      fs.rmSync(consumerDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A gate list with only G03 and G21, so one replay of verify judges both gates at once. */
function ledgerStoryConfig(dir) {
  const config = JSON.parse(fs.readFileSync(SHIPPED, "utf8"));
  config.gates = config.gates.filter((gate) => gate.id === "G03-real-ledger-run" || gate.id === "G21-stories-covered");
  const file = path.join(dir, "ledger-story.gates.json");
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return file;
}

/** Rewrite the verify script of a temp repo. */
function editVerify(dir, change) {
  const file = path.join(dir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  pkg.scripts.verify = change(pkg.scripts.verify);
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

const LEDGER_STEP = "node scripts/check-art-ledger.mjs --test";
const STORY_STEP = "node scripts/story.mjs check examples/story";
const G03_REASON = /^FAIL G03-real-ledger-run INV-003 \[warn\]: .*npm run verify never executed check-art-ledger\.mjs/m;
const G21_REASON = /^(FAIL G21-stories-covered INV-021 \[warn\]: .*|\s+G21-stories-covered: )examples\/story is never checked by npm run verify: no verify step ran node scripts\/story\.mjs check examples\/story/m;

test("G03 and G21 pass checks verify really runs, fail when the steps are kept only as text, and pass when restored", () => {
  const dir = makeTempRepo();
  try {
    const config = ledgerStoryConfig(dir);
    const run = () => node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    const valid = run();
    assert.equal(valid.code, 0, `real runs pass: ${valid.stderr}`);
    assert.match(valid.stdout, /^ok   G03-real-ledger-run .*verify ran check-art-ledger\.mjs \(--test\) and it passed/m);
    assert.match(valid.stdout, /^ok   G21-stories-covered .*verify ran the story check on examples\/story/m);

    // Keep every word of both steps in the verify text, but make the shell only echo them.
    const original = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).scripts.verify;
    assert.ok(original.includes(LEDGER_STEP) && original.includes(STORY_STEP), "the shipped verify runs both steps");
    editVerify(dir, (verify) => verify.replace(LEDGER_STEP, `echo ${LEDGER_STEP}`).replace(STORY_STEP, `echo ${STORY_STEP}`));
    const text = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).scripts.verify;
    assert.ok(text.includes("check-art-ledger") && text.includes("examples/story"), "the text still names both checks");
    const invalid = run();
    assert.equal(invalid.code, 1, "a step that is only text fails, though its words are still in verify");
    assert.match(invalid.stderr, G03_REASON);
    assert.match(invalid.stderr, G21_REASON);

    editVerify(dir, () => original);
    const restored = run();
    assert.equal(restored.code, 0, `the restored steps pass: ${restored.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("G03 fails when a real ledger exists but verify never reads it, and when the ledger check exits non-zero", () => {
  const dir = makeTempRepo();
  try {
    const config = ledgerStoryConfig(dir);
    const run = () => node(GATE, ["--config", config, "--root", dir, "--fail-on", "info"]);
    fs.mkdirSync(path.join(dir, "data"), { recursive: true });
    fs.writeFileSync(path.join(dir, "data", "art-ledger.json"), `${JSON.stringify({ schema_version: "art-ledger.v1", "plate-x": { history: [{ unknown: true }] } })}\n`);
    const unread = run();
    assert.equal(unread.code, 1, "a real ledger that verify never reads fails");
    assert.match(unread.stderr, /data\/art-ledger\.json is in this repo, but npm run verify only ran check-art-ledger\.mjs on other input/);

    editVerify(dir, (verify) => verify.replace(LEDGER_STEP, `${LEDGER_STEP} && node scripts/check-art-ledger.mjs data/art-ledger.json`));
    const broken = run();
    assert.equal(broken.code, 1, "a ledger check that exits non-zero fails");
    assert.match(broken.stderr, /check-art-ledger\.mjs data\/art-ledger\.json ran during verify and exited 1/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("G21 cannot pass with no story to check: an examples folder without scenes.json fails closed", () => {
  const dir = makeTempRepo();
  try {
    fs.rmSync(path.join(dir, "examples", "story", "scenes.json"));
    const config = JSON.parse(fs.readFileSync(ledgerStoryConfig(dir), "utf8"));
    config.gates = config.gates.filter((gate) => gate.id === "G21-stories-covered");
    const file = path.join(dir, "g21.gates.json");
    fs.writeFileSync(file, JSON.stringify(config));
    const none = node(GATE, ["--config", file, "--root", dir, "--fail-on", "info"]);
    assert.equal(none.code, 1, "a gate with nothing to check fails instead of passing");
    assert.match(none.stderr, /no story folder \(a folder with scenes\.json\) is under examples\//);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
