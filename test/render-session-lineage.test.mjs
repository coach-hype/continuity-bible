// What this is: tests for render runs that stop and pick back up.
// Why it exists: bad links, old refs, wrong roles, and missing notes must fail offline.
// How to use it: run node --test test/render-session-lineage.test.mjs.
// Next step: run npm run verify before you commit.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "../core/registry.mjs";
import { checkProductionRecord, checkRenderSessionLineage } from "../core/production-state.mjs";
import { digestOf } from "../scripts/lock-look.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROD_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "schemas/continuity/production-state.v1.schema.json"), "utf8"));
const LOCKS_SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "schemas/locked-looks.v1.schema.json"), "utf8"));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/production-state.config.json"), "utf8"));
const ASSET_ROOT = path.join(ROOT, "scripts/fixtures/gates/g36-production-state/valid");

const loadFixture = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/render-sessions", name), "utf8"));
const readAsset = (rel) => fs.readFileSync(path.join(ASSET_ROOT, rel));

function checkFull(record) {
  const shape = validate(PROD_SCHEMA, record, "$", PROD_SCHEMA);
  return checkProductionRecord(record, { config: CONFIG, schemaProblems: shape, readBytes: readAsset });
}

test("uninterrupted browser session and rehydrated API session both pass and preserve required state", () => {
  const uninterrupted = loadFixture("valid-uninterrupted.json");
  const rehydrated = loadFixture("valid-rehydrated.json");
  assert.deepEqual(checkFull(uninterrupted), []);
  assert.deepEqual(checkFull(rehydrated), []);
  // Both yield identical required state and intended visual constraints for shot 01 and shot 02.
  assert.equal(uninterrupted.shots["01"].current.sha256, rehydrated.shots["01"].current.sha256);
  assert.equal(uninterrupted.shots["01"].current.prompt_sha256, rehydrated.shots["01"].current.prompt_sha256);
  assert.deepEqual(uninterrupted.shots["02"].render_context.persists, rehydrated.shots["02"].render_context.persists);
  assert.deepEqual(uninterrupted.shots["02"].render_context.changes, rehydrated.shots["02"].render_context.changes);
});

test("legacy production-state record without render_sessions passes unchanged", () => {
  const legacy = JSON.parse(fs.readFileSync(path.join(ASSET_ROOT, "registry/production-state.json"), "utf8"));
  assert.deepEqual(checkFull(legacy), []);
  assert.deepEqual(checkRenderSessionLineage(legacy), []);
});

test("locked-looks schema keeps legacy locks valid and accepts optional lineage without changing digestOf", () => {
  const exampleLocks = JSON.parse(fs.readFileSync(path.join(ROOT, "examples/approved-locks/story/locked-looks.json"), "utf8"));
  assert.deepEqual(validate(LOCKS_SCHEMA, exampleLocks, "$", LOCKS_SCHEMA), []);

  const beforeDigest = digestOf(exampleLocks.locks[0]);
  const withLineage = structuredClone(exampleLocks);
  withLineage.locks[0].lineage = {
    family: "example-lantern",
    session_key: "lantern-browser",
    mode: "browser",
    provider: "chatgpt-images",
    turn_id: "t-002",
    parent_turn_id: "t-001",
    kind: "localized_edit",
    edit_delta: "Keep lantern flame steady.",
    state: "active",
  };
  assert.deepEqual(validate(LOCKS_SCHEMA, withLineage, "$", LOCKS_SCHEMA), []);
  assert.equal(digestOf(withLineage.locks[0]), beforeDigest, "optional lineage must not alter existing lock digest");
});

const negativeCases = [
  [
    "missing parent turn",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].parent_turn_id = "t-missing"; },
    /missing parent_turn_id/,
  ],
  [
    "wrong / self-referencing parent turn",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].parent_turn_id = "t-002"; },
    /cannot point to itself/,
  ],
  [
    "cyclic parent turn chain",
    (r) => {
      const turns = r.render_sessions["room-daylight-browser"].turns;
      turns[0].parent_turn_id = "t-002";
      turns[1].parent_turn_id = "t-001";
    },
    /cycle/,
  ],
  [
    "wrong family on turn",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].family = "wrong-family"; },
    /wrong family/,
  ],
  [
    "wrong family on shot render_context",
    (r) => { r.shots["02"].render_context.family = "other-room-night"; },
    /wrong family/,
  ],
  [
    "stale anchor hash",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].anchor_refs[0].sha256 = "f".repeat(64); },
    /is stale/,
  ],
  [
    "rejected anchor reference",
    (r) => {
      r.references["ref-bad"] = { role: "identity", state: "rejected", path: "", sha256: "a".repeat(64), reason: "wrong face" };
      r.render_sessions["room-daylight-browser"].turns[1].anchor_refs.push({ ref_id: "ref-bad", role: "identity", sha256: "a".repeat(64) });
    },
    /not approved/,
  ],
  [
    "receipt mismatch between turn and shot",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].receipt_sha256 = "e".repeat(64); },
    /receipt_sha256 mismatch/,
  ],
  [
    "recipe / prompt_sha256 mismatch between turn and shot",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].prompt_sha256 = "d".repeat(64); },
    /prompt_sha256 mismatch/,
  ],
  [
    "duplicate turn_id in session",
    (r) => {
      const copy = structuredClone(r.render_sessions["room-daylight-browser"].turns[0]);
      copy.turn_id = "t-002";
      r.render_sessions["room-daylight-browser"].turns.push(copy);
    },
    /duplicate turn_id/,
  ],
  [
    "duplicate completion for same shot and parent",
    (r) => {
      const copy = structuredClone(r.render_sessions["room-daylight-browser"].turns[1]);
      copy.turn_id = "t-003";
      copy.status = "completed";
      r.render_sessions["room-daylight-browser"].turns.push(copy);
    },
    /duplicate completion/,
  ],
  [
    "missing narrative_purpose in shot render_context",
    (r) => { r.shots["02"].render_context.narrative_purpose = ""; },
    /missing narrative_purpose/,
  ],
  [
    "interrupted session missing next_action",
    (r) => {
      r.render_sessions["room-daylight-browser"].state = "interrupted";
      r.render_sessions["room-daylight-browser"].next_action = "";
    },
    /missing next_action/,
  ],
  [
    "localized_edit missing edit_delta",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].edit_delta = ""; },
    /missing edit_delta/,
  ],
  [
    "unverified/missing pixel review cannot pass as visual acceptance",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].pixel_review = { status: "unknown" }; },
    /cannot pass with pixel_review status "unknown"/,
  ],
  [
    "wrong-role reference in anchor_refs",
    (r) => { r.render_sessions["room-daylight-browser"].turns[1].anchor_refs[0].role = "style"; },
    /wrong role/,
  ],
  [
    "writer lease conflict with scene claim",
    (r) => { r.render_sessions["room-daylight-browser"].writer_lease.actor = "agent:other"; },
    /conflicts with scene claim/,
  ],
];

for (const [name, mutate, want] of negativeCases) {
  test(`rejects ${name}`, () => {
    const record = loadFixture("valid-uninterrupted.json");
    mutate(record);
    const problems = checkRenderSessionLineage(record);
    assert.ok(problems.some((p) => want.test(p)), `${name}: expected ${want}, got ${JSON.stringify(problems)}`);
  });
}

test("rejects rehydration with no approved context_refs", () => {
  const record = loadFixture("valid-rehydrated.json");
  record.render_sessions["room-daylight-api-resumed"].context_refs = [];
  const problems = checkRenderSessionLineage(record);
  assert.ok(problems.some((p) => /missing approved context_refs/.test(p)));
});
