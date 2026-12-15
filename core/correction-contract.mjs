/**
 * What this is: The shared rule for correcting a failed work item.
 * Why it exists: A failed check must stop acceptance and start authorized repair.
 * How to use it: Call runCorrectedWork with the existing maker, checker and record.
 * Next step: Run node --test test/correction-contract.test.mjs.
 */
import fs from "node:fs";
import { createHash } from "node:crypto";

const digest = value => createHash("sha256").update(value).digest("hex");
const specHash = spec => digest(JSON.stringify(spec));
const text = value => typeof value === "string" && value.trim().length > 0;
const fileHash = file => digest(fs.readFileSync(file));

/**
 * Run one item through existing production ports. The caller owns dispatch,
 * source edits, checks and append-only storage. No provider is selected here.
 * A resource check may return a documented stop before any new dispatch.
 */
export async function runCorrectedWork({ compile, dispatch, verify, diagnose, correct, record, resource }) {
  for (const fn of [compile, dispatch, verify, diagnose, correct, record, resource])
    if (typeof fn !== "function") throw new Error("All production ports are required");
  let spec = await compile(), parent = null, correction = null, attempt = 0;
  const seen = new Set();
  for (;;) {
    const spec_sha256 = specHash(spec);
    const limit = await resource({ spec, parent, attempt });
    if (limit) {
      if (!["resource_limit", "external_blocker", "owner_decision"].includes(limit.kind) || !text(limit.evidence))
        throw new Error("A stop needs a specific governing reason and evidence");
      await record({ state: "suspended", parent_attempt: parent, spec_sha256, reason: limit });
      return { state: "suspended", reason: limit };
    }
    attempt++;
    const output = await dispatch({ spec, spec_sha256, attempt, parent });
    if (!output?.file || !text(output.maker_family)) throw new Error("Dispatch must return a file and maker");
    const sha256 = fileHash(output.file);
    let result;
    try { result = await verify({ output, sha256, spec, spec_sha256 }); }
    catch (error) { result = { error: String(error.message || error) }; }
    const reused = seen.has(sha256);
    seen.add(sha256);
    const bound = result?.sha256 === sha256 && result?.spec_sha256 === spec_sha256 &&
      text(result?.judge_family) && result.judge_family !== output.maker_family;
    const required = spec.required_checks;
    const pass = !reused && bound && Array.isArray(required) && required.length > 0 &&
      required.every(key => result.checks?.[key]?.verdict === "pass" && text(result.checks[key].evidence));
    const event = { attempt, parent_attempt: parent, spec_sha256, sha256, file: output.file,
      maker_family: output.maker_family, verification: result, correction, reused_artifact: reused,
      state: pass ? "verified" : "drift_detected" };
    await record(event);
    if (pass) return { state: "verified", attempt, sha256, file: output.file };
    const cause = await diagnose({ event, spec, bound });
    if (!text(cause?.requirement) || !text(cause?.evidence) || !text(cause?.cause) || !text(cause?.authority))
      throw new Error("Diagnosis needs a requirement, evidence, cause and authority");
    const delta = await correct({ cause, event, spec });
    if (!text(delta?.description)) throw new Error("Correction needs a recorded delta");
    const next = await compile();
    const nextHash = specHash(next);
    const resample = ["transient_error", "stochastic_resample"].includes(delta.kind) && text(delta.evidence);
    if (nextHash === spec_sha256 && !resample)
      throw new Error("Correction did not change the compiled specification");
    await record({ state: "correction_applied", parent_attempt: attempt, cause, delta,
      from_spec_sha256: spec_sha256, to_spec_sha256: nextHash });
    parent = attempt;
    correction = { cause, delta, from_spec_sha256: spec_sha256, to_spec_sha256: nextHash };
    spec = next;
  }
}
