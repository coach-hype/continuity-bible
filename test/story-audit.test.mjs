// What this is: tests for the story audit console, builder, and receipt schema.
// Why it exists: a story audit must build cleanly and catch bad review receipts.
// How to use it: run node --test test/story-audit.test.mjs to run the suite.
// Next step: run npm test to run all tests in this repo.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  compileAuditData,
  renderAuditHtml,
  DEFECT_CATEGORIES,
  buildSequenceWindow,
  parseDeepLinkParams,
  extractSpreadContinuityMeta,
  NOT_RECORDED
} from "../scripts/build-story-audit.mjs";

const schema = JSON.parse(fs.readFileSync("schemas/story-audit.v1.schema.json", "utf8"));
const sampleReceipt = JSON.parse(fs.readFileSync("examples/story-audit/sample-audit-receipt.json", "utf8"));

/** A small JSON-schema validator using Node built-in features only. */
function validateSchema(value, node, root = node, at = "$") {
  if (node.$ref) {
    const target = node.$ref.slice(2).split("/").reduce((o, k) => o[k], root);
    return validateSchema(value, target, root, at);
  }

  const out = [];
  const kind = Array.isArray(value) ? "array" : value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value;

  if ("const" in node && value !== node.const) {
    return [`${at}: must be ${JSON.stringify(node.const)}`];
  }

  if (node.enum && !node.enum.includes(value)) {
    return [`${at}: not one of ${node.enum.join(", ")}`];
  }

  if (node.type) {
    const ok = node.type === "number" ? typeof value === "number" : node.type === kind;
    if (!ok) return [`${at}: want ${node.type}, got ${kind}`];
  }

  if (typeof value === "number") {
    if (node.minimum != null && value < node.minimum) out.push(`${at}: under ${node.minimum}`);
    if (node.maximum != null && value > node.maximum) out.push(`${at}: over ${node.maximum}`);
  }

  if (typeof value === "string") {
    if (node.minLength != null && value.length < node.minLength) out.push(`${at}: too short`);
    if (node.pattern && !new RegExp(node.pattern).test(value)) out.push(`${at}: pattern mismatch`);
  }

  if (Array.isArray(value)) {
    if (node.minItems != null && value.length < node.minItems) out.push(`${at}: needs ${node.minItems} items`);
    if (node.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      out.push(`${at}: items repeat`);
    }
    if (node.items) {
      value.forEach((v, i) => out.push(...validateSchema(v, node.items, root, `${at}[${i}]`)));
    }
  }

  if (kind === "object") {
    for (const k of node.required || []) {
      if (!(k in value)) out.push(`${at}: missing ${k}`);
    }
    const props = node.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) {
        out.push(...validateSchema(v, props[k], root, `${at}.${k}`));
      } else if (node.additionalProperties === false) {
        out.push(`${at}: unknown field ${k}`);
      }
    }
  }

  return out;
}

test("compileAuditData compiles examples/story cleanly with 5 spreads and 8 universal defect categories", () => {
  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");

  assert.equal(data.story_id, "main-story");
  assert.equal(data.story_title, "Six Hours");
  assert.equal(data.spreads.length, 5);
  assert.equal(data.categories.length, 8);

  const categoryIds = data.categories.map((c) => c.id);
  for (const expected of [
    "prohibitive_text",
    "missing_art",
    "continuity_break",
    "wardrobe_mismatch",
    "character_drift",
    "legacy_naming",
    "pacing_drag",
    "other"
  ]) {
    assert.ok(categoryIds.includes(expected), `Missing category: ${expected}`);
  }

  const firstSpread = data.spreads[0];
  assert.equal(firstSpread.spread_num, 1);
  assert.equal(firstSpread.scene_slug, "the-porch");
  assert.ok(firstSpread.art_paths.length >= 1);
});

test("renderAuditHtml generates self-contained HTML with embedded JS that parses with 0 syntax errors", () => {
  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");
  const html = renderAuditHtml(data);

  assert.ok(html.includes("<!DOCTYPE html>"));
  assert.ok(html.includes("<title>Story Audit Console"));
  assert.ok(html.includes('id="audit-data"'));

  const scriptMatches = [...html.matchAll(/<script(?![^>]*type="application\/json")>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length > 0, "Expected at least one executable script block in rendered HTML");

  for (const match of scriptMatches) {
    const code = match[1];
    assert.doesNotThrow(() => {
      // Compiles code into a function to verify syntax
      new Function(code);
    }, "Embedded JavaScript in story audit console contains syntax error");
  }
});

test("all referenced image paths in public example resolve on disk relative to console location", () => {
  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");
  const consoleDir = "examples/story-audit";

  let checkedCount = 0;
  for (const spread of data.spreads) {
    assert.ok(spread.art_paths.length > 0, `Spread ${spread.spread_num} has no art paths`);
    for (const artRel of spread.art_paths) {
      const absPath = path.resolve(consoleDir, artRel);
      assert.ok(fs.existsSync(absPath), `Referenced art file does not exist on disk: ${artRel} (${absPath})`);
      checkedCount++;
    }
  }
  assert.ok(checkedCount >= 5, `Expected at least 5 art paths checked, got ${checkedCount}`);
});

test("sample-audit-receipt.json validates against story-audit.v1.schema.json with 0 errors", () => {
  const problems = validateSchema(sampleReceipt, schema, schema);
  assert.deepEqual(problems, [], `Validation errors in sample receipt: ${problems.join(", ")}`);
});

test("invalid audit receipt payloads are correctly rejected by the validator", () => {
  // Missing required field
  const missingField = { ...sampleReceipt };
  delete missingField.audit_id;
  assert.ok(validateSchema(missingField, schema, schema).some((p) => p.includes("missing audit_id")));

  // Bad schema version
  const badVersion = { ...sampleReceipt, schema_version: "2.0.0" };
  assert.ok(validateSchema(badVersion, schema, schema).some((p) => p.includes("schema_version")));

  // Invalid defect category
  const badCategory = JSON.parse(JSON.stringify(sampleReceipt));
  badCategory.spreads[0].categories = ["totally_fake_defect"];
  assert.ok(validateSchema(badCategory, schema, schema).some((p) => p.includes("not one of")));

  // Non-boolean flagged
  const badFlag = JSON.parse(JSON.stringify(sampleReceipt));
  badFlag.spreads[0].flagged = "yes";
  assert.ok(validateSchema(badFlag, schema, schema).some((p) => p.includes("flagged")));

  // Bad spread number (less than minimum 1)
  const badSpreadNum = JSON.parse(JSON.stringify(sampleReceipt));
  badSpreadNum.spreads[0].spread_num = 0;
  assert.ok(validateSchema(badSpreadNum, schema, schema).some((p) => p.includes("under 1")));

  // Unknown additional property
  const extraProp = { ...sampleReceipt, unapproved_extra_field: 42 };
  assert.ok(validateSchema(extraProp, schema, schema).some((p) => p.includes("unknown field unapproved_extra_field")));
});

test("buildSequenceWindow preserves canonical edition order and handles positions 1-4 with fewer than 4 predecessors", () => {
  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");
  const pos1 = buildSequenceWindow(data.spreads, 0, 4);
  assert.equal(pos1.window.length, 1);
  assert.deepEqual(pos1.window.map((s) => s.spread_num), [1]);

  const pos3 = buildSequenceWindow(data.spreads, 2, 4);
  assert.equal(pos3.window.length, 3);
  assert.deepEqual(pos3.window.map((s) => s.spread_num), [1, 2, 3]);

  const pos5 = buildSequenceWindow(data.spreads, 4, 4);
  assert.equal(pos5.window.length, 5);
  assert.deepEqual(pos5.window.map((s) => s.spread_num), [1, 2, 3, 4, 5]);
});

test("missing art and absent footwear, wardrobe, or lighting metadata render as Not recorded", () => {
  const meta = extractSpreadContinuityMeta({ number: 1, props: [] }, {}, null, []);
  assert.equal(meta.time, NOT_RECORDED);
  assert.equal(meta.wardrobe, NOT_RECORDED);
  assert.equal(meta.footwear, NOT_RECORDED);
  assert.equal(meta.lighting, NOT_RECORDED);
  assert.equal(meta.source_art_path, NOT_RECORDED);

  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");
  assert.equal(data.spreads[0].footwear, NOT_RECORDED);
  assert.equal(data.spreads[0].wardrobe, NOT_RECORDED);
  const html = renderAuditHtml(data);
  assert.ok(html.includes('id="sequence-view"'));
  assert.ok(html.includes("Not recorded"));
});

test("parseDeepLinkParams restores edition, shot, view, and predecessors cleanly", () => {
  const data = compileAuditData("examples/story", {}, "examples/story-audit/index.html");
  const parsed = parseDeepLinkParams(`?edition=${data.edition_id}&shot=across-town&view=sequence&predecessors=3`, data);
  assert.equal(parsed.edition, data.edition_id);
  assert.equal(parsed.view, "sequence");
  assert.equal(parsed.predecessors, 3);
  assert.equal(data.spreads[parsed.spreadIndex].scene_slug, "across-town");

  const clamped = parseDeepLinkParams("?shot=2&view=focused_sequence&predecessors=99", data);
  assert.equal(clamped.view, "sequence");
  assert.equal(clamped.predecessors, 4);
  assert.equal(clamped.spreadIndex, 1);
});

test("Focused Sequence JSON receipt validates against story-audit.v1.schema.json", () => {
  const focusedReceipt = {
    ...sampleReceipt,
    edition_id: "canonical",
    view_mode: "sequence",
    focused_sequence: {
      selected_spread_num: 2,
      selected_scene_slug: "read-at-1152",
      predecessors: 1,
      window_spread_nums: [1, 2],
      window_scene_slugs: ["the-porch", "read-at-1152"]
    },
    spreads: sampleReceipt.spreads.map((s) => ({
      ...s,
      time: "Thursday, 11:58 PM",
      wardrobe: NOT_RECORDED,
      footwear: NOT_RECORDED,
      lighting: NOT_RECORDED,
      props: ["cracked-phone"]
    }))
  };
  const problems = validateSchema(focusedReceipt, schema, schema);
  assert.deepEqual(problems, [], `Focused Sequence receipt validation errors: ${problems.join(", ")}`);
});

