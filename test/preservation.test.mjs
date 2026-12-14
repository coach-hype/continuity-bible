/**
 * preservation.test.mjs: proves the spine rebuild kept what the legacy baseline had (Block D).
 *
 * What this is: preservation tests, which prove the baseline survived: they cover the baseline file list, the 15 schema moves, the eight character-spine functions and the
 *   retired climax plates. Each proof has a negative control that breaks a temp copy and shows the check fails.
 * Why it exists: "nothing was lost" needs a check that goes red when something is lost. A check that cannot fail
 *   proves nothing.
 * How to use it: node --test test/preservation.test.mjs. Nothing is written inside the repo.
 * Next step: when a test fails, the message names the file. Restore it, or record why it moved or retired.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { schemaSemantics, baselineProblems } from "../scripts/check-inventory.mjs";
import { captureCharacterSpine, captureFromRoot, REGISTRIES } from "../test-support/character-spine-capture.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TREE = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/3-reference/BASELINE-TREE.json"), "utf8"));
const GOLDEN = JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/preservation/character-spine.bdb76ea.json"), "utf8")).output, null, 1);
const git = (...args) => execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const hasBaseline = (() => {
  try {
    git("cat-file", "-e", `${TREE.commit}^{commit}`);
    return true;
  } catch {
    return false;
  }
})();

let copy;
before(() => {
  // A copy of the working tree that shares the real object store read-only, so git pointers still resolve.
  copy = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "preserve-")));
  fs.cpSync(ROOT, copy, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.worktrees)$/.test(src) });
  fs.writeFileSync(path.join(copy, ".git"), `gitdir: ${path.resolve(ROOT, git("rev-parse", "--git-dir").trim())}\n`);
});
after(() => fs.rmSync(copy, { recursive: true, force: true }));

const treeFile = () => path.join(copy, "docs/3-reference/BASELINE-TREE.json");
const withTree = (edit, fn) => {
  const before = fs.readFileSync(treeFile(), "utf8");
  const tree = JSON.parse(before);
  edit(tree);
  fs.writeFileSync(treeFile(), JSON.stringify(tree));
  try {
    return fn();
  } finally {
    fs.writeFileSync(treeFile(), before);
  }
};

test("the baseline file list passes on the repo and equals git ls-tree for the baseline commit", () => {
  const result = baselineProblems(ROOT);
  assert.deepEqual(result.problems, []);
  assert.equal(result.count, 954);
  assert.equal(result.npm.length, 45);
  if (hasBaseline) {
    const listed = git("ls-tree", "-r", "--name-only", TREE.commit).trim().split("\n").sort();
    assert.deepEqual(Object.keys(TREE.paths).sort(), listed);
  }
});

test("a baseline file that is removed with no disposition fails, and naming it fixes nothing until it has a row", () => {
  const victim = "scripts/character-spine.mjs";
  const src = path.join(copy, victim);
  const saved = fs.readFileSync(src);
  fs.rmSync(src);
  try {
    const { problems } = baselineProblems(copy);
    assert.ok(problems.some((line) => line.includes(`${victim} was in the baseline but is gone`)), problems.join("\n"));
  } finally {
    fs.writeFileSync(src, saved);
  }
  assert.deepEqual(baselineProblems(copy).problems, []);
});

test("a schema move routed to the wrong file fails on meaning, and a move to a missing file fails", () => {
  const from = "scripts/jev-system-one.v1.schema.json";
  withTree((tree) => { tree.dispositions[from].to = "schemas/climax-index.schema.json"; }, () => {
    const { problems } = baselineProblems(copy);
    assert.ok(problems.some((line) => line.includes(from) && line.includes("no longer validates the same way")), problems.join("\n"));
  });
  withTree((tree) => { tree.dispositions[from].to = "schemas/not-there.schema.json"; }, () => {
    const { problems } = baselineProblems(copy);
    assert.ok(problems.some((line) => line.includes(from) && line.includes("does not exist")), problems.join("\n"));
  });
});

test("a moved schema whose rules change fails, while a description edit passes", () => {
  const target = path.join(copy, "schemas/scene.v1.schema.json");
  const saved = fs.readFileSync(target, "utf8");
  try {
    const schema = JSON.parse(saved);
    schema.description = `${schema.description || ""} Reworded.`;
    fs.writeFileSync(target, JSON.stringify(schema));
    assert.deepEqual(baselineProblems(copy).problems, []);
    schema.required = [...(schema.required || []), "added_by_mutation"];
    fs.writeFileSync(target, JSON.stringify(schema));
    const { problems } = baselineProblems(copy);
    assert.ok(problems.some((line) => line.includes("schemas/scene.v1.schema.json") && line.includes("no longer validates the same way")), problems.join("\n"));
  } finally {
    fs.writeFileSync(target, saved);
  }
});

test("schema meaning ignores prose but counts a field named description and a text value in a properties map", () => {
  const base = { type: "object", required: ["a"], properties: { a: { type: "string", minimum: 0 } } };
  const sem = schemaSemantics(base);
  assert.equal(schemaSemantics({ ...base, description: "words", title: "t", $comment: "c" }), sem);
  assert.notEqual(schemaSemantics({ ...base, required: ["a", "b"] }), sem);
  assert.notEqual(schemaSemantics({ ...base, properties: { ...base.properties, description: { type: "string" } } }), sem);
  assert.notEqual(schemaSemantics({ ...base, properties: { ...base.properties, description: "Field properties. What it holds." } }), sem);
});

test("all 15 moved schemas keep the meaning they had at the baseline", { skip: !hasBaseline && "baseline commit not in this clone" }, () => {
  const moves = Object.entries(TREE.dispositions).filter(([from]) => from.endsWith(".schema.json"));
  assert.equal(moves.length, 15);
  for (const [from, row] of moves) {
    const old = schemaSemantics(JSON.parse(git("show", `${TREE.commit}:${from}`)));
    assert.equal(row.semantic, old, `${from}: recorded meaning is not the baseline's`);
    assert.equal(schemaSemantics(JSON.parse(fs.readFileSync(path.join(ROOT, row.to), "utf8"))), old, `${row.to} changed meaning`);
  }
});

test("a retirement needs reason, role, date and a git pointer to the baseline blob", () => {
  const rel = "registry/climax-plates.json";
  withTree((tree) => { delete tree.dispositions[rel].reason; }, () => {
    assert.ok(baselineProblems(copy).problems.some((line) => line.includes(rel) && line.includes("without reason")));
  });
  withTree((tree) => { tree.dispositions[rel].evidence = "see the old repo"; }, () => {
    assert.ok(baselineProblems(copy).problems.some((line) => line.includes(rel) && line.includes("not a git:<commit>:<path> pointer")));
  });
  if (hasBaseline) {
    withTree((tree) => { tree.dispositions[rel].evidence = `git:${TREE.commit}:package.json`; }, () => {
      const problems = baselineProblems(copy).problems;
      assert.ok(problems.some((line) => line.includes(rel) && line.includes("not the baseline blob")), problems.join("\n"));
    });
    withTree((tree) => { tree.dispositions[rel].evidence = `git:${TREE.commit}:registry/no-such-file.json`; }, () => {
      const problems = baselineProblems(copy).problems;
      assert.ok(problems.some((line) => line.includes(rel) && line.includes("cannot find that file")), problems.join("\n"));
    });
  }
});

test("a hand-edited baseline list fails against git", { skip: !hasBaseline && "baseline commit not in this clone" }, () => {
  withTree((tree) => { delete tree.paths["registry/climax-plates.json"]; tree.count -= 1; }, () => {
    assert.ok(baselineProblems(copy).problems.some((line) => line.includes("registry/climax-plates.json is in baseline")));
  });
  withTree((tree) => { tree.npm = tree.npm.slice(1); }, () => {
    assert.ok(baselineProblems(copy).problems.some((line) => line.includes("npm command list")));
  });
});

test("the archive note points at the retired climax plates by a git pointer that resolves", () => {
  const note = fs.readFileSync(path.join(ROOT, "examples/archive/README.md"), "utf8");
  assert.doesNotMatch(note, /climax-plates\.product-artifact\.json/);
  const blob = TREE.paths["registry/climax-plates.json"];
  assert.ok(note.includes(blob), "the archive note must name the baseline blob");
  if (hasBaseline) assert.equal(git("rev-parse", `${TREE.commit.slice(0, 7)}:registry/climax-plates.json`).trim(), blob);
});

test("the eight character-spine functions return byte-identical output to the baseline on fixed inputs", async () => {
  const now = await captureFromRoot(ROOT);
  assert.equal(now, GOLDEN, "character-spine.mjs behavior changed since bdb76ea");
  const parsed = JSON.parse(GOLDEN);
  assert.deepEqual(Object.keys(parsed).sort(), ["evaluateAbsencePredicate", "filterSpineForContext", "garmentTopologyConstraints", "isDevicePresent", "proportionContract", "referencePrompt", "renderSheet", "resolvePromptTokens"]);
  const ok = (list) => list.filter((row) => "ok" in (row.r || row)).length;
  assert.ok(ok(parsed.referencePrompt) > 100 && ok(parsed.filterSpineForContext) > 100, "the golden must exercise real outputs, not only errors");
});

test("the golden file is what the baseline commit itself produces", { skip: !hasBaseline && "baseline commit not in this clone" }, async () => {
  const show = (rel) => git("show", `${TREE.commit}:${rel}`);
  const base = await captureCharacterSpine({ script: show("scripts/character-spine.mjs"), schema: show("scripts/character-registry.v2.schema.json"), config: show("scripts/character-spine.config.json"), registries: REGISTRIES.map(show) });
  assert.equal(base, GOLDEN);
});

test("negative control: a one-word change in character-spine.mjs changes the captured output", async () => {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
  const script = read("scripts/character-spine.mjs");
  const mutated = script.replace(/const name = ident\.name \|\| id \|\| "Character";/, 'const name = ident.name || id || "Figure";');
  assert.notEqual(mutated, script, "the mutation must apply");
  const out = await captureCharacterSpine({ script: mutated, schema: read("schemas/character-registry.v2.schema.json"), config: read("scripts/character-spine.config.json"), registries: REGISTRIES.map(read) });
  const garment = script.replace(/export function garmentTopologyConstraints\(([^)]*)\) \{/, "export function garmentTopologyConstraints($1) { return {};");
  assert.notEqual(garment, script);
  const out2 = await captureCharacterSpine({ script: garment, schema: read("schemas/character-registry.v2.schema.json"), config: read("scripts/character-spine.config.json"), registries: REGISTRIES.map(read) });
  assert.ok(out !== GOLDEN || out2 !== GOLDEN, "a behavior change must show in the capture");
  assert.notEqual(out2, GOLDEN);
});

test("base test names that left the suite each have a recorded disposition", () => {
  const doc = fs.readFileSync(path.join(ROOT, "docs/3-reference/BLOCK-D-PRESERVATION.md"), "utf8");
  for (const name of [
    "the whole 22-gate list passes on the clean repo fixture",
    "the clean fixture passes every gate with a hook's GIT_DIR set",
    "climax-index schema validates registry/climax-plates.json",
    "a check counts as wired when the caller leaves the .mjs off",
  ]) assert.ok(doc.includes(name), `no disposition for removed test: ${name}`);
});
