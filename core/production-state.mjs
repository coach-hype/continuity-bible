/**
 * production-state.mjs: the pure rules for the production state record.
 *
 * What this is: the small state machine and lineage checker for shot and picture state.
 * Why it exists: one record must say what each shot may use, and a rejected picture must never become an input.
 * How to use it: import nextState, allowedReferences, compiledJob and checkProductionRecord from this file.
 * Next step: run node scripts/gates/g36-production-state.mjs --test, then node scripts/production-state.mjs check.
 */
import crypto from "node:crypto";
import { canonicalJson } from "./hash.mjs";

/** The hash of bytes as 64 lower-case hex characters. */
export function sha256Hex(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/** True when a path is a safe repo-relative path. */
export function safeRelativePath(value) {
  const text = String(value || "");
  if (!text || text.startsWith("/") || text.includes("\\")) return false;
  return !text.split("/").some((part) => part === "" || part === "." || part === "..");
}

/** The next state for one event, or a plain error that names the legal moves. */
export function nextState(current, event, config) {
  const from = config?.transitions?.[current];
  if (!from) throw new Error(`production state: unknown state "${current}". Fix: use a state from production-state.config.json.`);
  const to = from[event];
  if (!to) {
    const choices = Object.keys(from);
    throw new Error(`production state: cannot ${event} from ${current}. Fix: ${choices.length ? `use one of ${choices.join(", ")}` : "this state is final"}.`);
  }
  return to;
}

/** The refs a shot is allowed to use, resolved to exact path and hash, or the problems that block it. */
export function resolveRequiredReferences(record, shotId) {
  const problems = [];
  const shot = record?.shots?.[shotId];
  if (!shot) return { refs: [], problems: [`shot ${shotId}: not found in the production state. Fix: add the shot record.`] };
  const ids = Array.isArray(shot.required_ref_ids) ? shot.required_ref_ids : [];
  if (new Set(ids).size !== ids.length) problems.push(`shot ${shotId}: required_ref_ids repeats an id. Fix: list each reference once.`);
  const refs = [];
  for (const id of ids) {
    if (typeof id !== "string" || !id) {
      problems.push(`shot ${shotId}: a required reference id is empty. Fix: name a reference id.`);
      continue;
    }
    if (id.startsWith("shot:")) {
      const targetId = id.slice(5);
      const target = record?.shots?.[targetId];
      if (!target) problems.push(`shot ${shotId}: reference ${id} points at a shot not in this record. Fix: add that shot or fix the id.`);
      else if (target.state !== "accepted") problems.push(`shot ${shotId}: reference ${id} is ${target.state}, not accepted. Fix: use only accepted shots as references.`);
      else if (!target.current?.file || !target.current?.sha256) problems.push(`shot ${shotId}: reference ${id} has no accepted file. Fix: accept that shot first.`);
      else refs.push({ ref_id: id, role: "shot_output", path: target.current.file, sha256: target.current.sha256 });
    } else {
      const ref = record?.references?.[id];
      if (!ref) problems.push(`shot ${shotId}: reference ${id} is not in references. Fix: add it or fix the id.`);
      else if (ref.state !== "approved") problems.push(`shot ${shotId}: reference ${id} is ${ref.state}, not approved. Fix: use only approved references.`);
      else if (!ref.path || !ref.sha256) problems.push(`shot ${shotId}: reference ${id} has no path or hash. Fix: record both.`);
      else refs.push({ ref_id: id, role: ref.role || "reference", path: ref.path, sha256: ref.sha256 });
    }
  }
  return { refs, problems };
}

/** The aliases kept for callers that use the shorter name. */
export const allowedReferences = resolveRequiredReferences;

/** The job spec a prompt compiler may use for one shot, and its problems. */
export function compiledJob(record, shotId) {
  const problems = [];
  if (!record || typeof record !== "object") return { job: null, problems: ["production state: record is empty. Fix: add registry/production-state.json."] };
  const shot = record.shots?.[shotId];
  if (!shot) return { job: null, problems: [`shot ${shotId}: not found in the production state. Fix: add the shot record.`] };
  if (!record.plan?.path || !record.plan?.sha256) problems.push("production state: plan path or hash is empty. Fix: fill both.");
  const refs = resolveRequiredReferences(record, shotId);
  problems.push(...refs.problems);
  if (problems.length) return { job: null, problems };
  const job = {
    scene_id: record.scene_id,
    shot_id: shotId,
    plan: { path: record.plan.path, sha256: record.plan.sha256 },
    aspect_ratio: shot.aspect_ratio || "",
    required_ref_ids: [...shot.required_ref_ids],
    refs: refs.refs.map((ref) => ({ ref_id: ref.ref_id, role: ref.role, path: ref.path, sha256: ref.sha256 })),
  };
  return { job, problems: [] };
}

/** The exact hash a rendered picture's prompt must match for one shot. */
export function compiledPromptHash(record, shotId) {
  const { job, problems } = compiledJob(record, shotId);
  if (!job || problems.length) return { hash: "", problems };
  return { hash: sha256Hex(Buffer.from(canonicalJson(job), "utf8")), problems: [] };
}

/** Read one value from a receipt in its plain fields or the older nested shape. */
function receiptFacts(parsed) {
  return {
    id: parsed?.id || parsed?.receipt_id || "",
    artifact: parsed?.artifact_sha256 || parsed?.artifact?.sha256 || "",
    passed: parsed?.verdict === "pass" || parsed?.verdict?.passed === true,
    checker: parsed?.checker || parsed?.toolchain?.verifier || "",
  };
}

/** The ratio parts from a width:height string, or null when it is not one. */
function ratioOf(text) {
  const match = /^([0-9]+):([0-9]+)$/.exec(String(text || ""));
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? [width, height] : null;
}

/**
 * Check one production state record against its config. `readBytes` returns a Buffer or null for a repo-relative
 * path. It also takes schema problems the caller already found, so one list names every problem.
 */
export function checkProductionRecord(record, { config, readBytes, schemaProblems = [] } = {}) {
  const problems = [...schemaProblems];
  const read = (rel) => {
    if (!safeRelativePath(rel)) return null;
    try {
      return readBytes ? readBytes(rel) : null;
    } catch {
      return null;
    }
  };
  const hashOfFile = (rel) => {
    const bytes = read(rel);
    return bytes ? sha256Hex(bytes) : null;
  };
  if (!config || !Array.isArray(config.states) || !config.transitions) {
    return [...problems, "production state: config is missing. Fix: restore scripts/production-state.config.json."];
  }
  if (!record || typeof record !== "object") return [...problems, "production state: record is empty. Fix: add registry/production-state.json."];
  if (record.schema_version !== "production-state.v1") problems.push("production state: schema_version must be production-state.v1. Fix: set schema_version.");
  if (!record.plan?.path || !record.plan?.sha256) problems.push("production state: plan path or hash is empty. Fix: fill both.");
  else if (!safeRelativePath(record.plan.path)) problems.push(`production state: plan path "${record.plan.path}" is not a safe repo-relative path. Fix: use a repo-relative path.`);
  else {
    const actual = hashOfFile(record.plan.path);
    if (actual === null) problems.push(`production state: plan file ${record.plan.path} is missing. Fix: restore the file or correct the path.`);
    else if (actual !== record.plan.sha256) problems.push(`production state: plan file ${record.plan.path} hashes ${actual.slice(0, 12)}, but the record says ${String(record.plan.sha256).slice(0, 12)}. Fix: update the record after the plan changes.`);
  }
  if (record.claim && typeof record.claim === "object") {
    for (const field of ["ticket", "branch", "worktree", "actor", "started_at"]) {
      if (!String(record.claim[field] || "").trim()) problems.push(`production state: claim.${field} is empty. Fix: name the one active writer, or set claim to null.`);
    }
    if (record.claim.started_at && !/^\d{4}-\d{2}-\d{2}T/.test(record.claim.started_at)) problems.push("production state: claim.started_at is not an ISO date-time. Fix: use an ISO date-time.");
  }
  const refStates = Array.isArray(config.reference_states) ? config.reference_states : [];
  for (const [id, ref] of Object.entries(record.references || {})) {
    const at = `reference ${id}`;
    if (!String(ref.role || "").trim()) problems.push(`${at}: role is empty. Fix: name its job.`);
    if (!refStates.includes(ref.state)) problems.push(`${at}: state "${ref.state}" is not one of ${refStates.join(", ")}. Fix: use a legal reference state.`);
    if (ref.state === "approved") {
      if (!safeRelativePath(ref.path)) problems.push(`${at}: path "${ref.path}" is not a safe repo-relative path. Fix: use a repo-relative path.`);
      else {
        const actual = hashOfFile(ref.path);
        if (actual === null) problems.push(`${at}: file ${ref.path} is missing. Fix: restore the file or correct the path.`);
        else if (actual !== ref.sha256) problems.push(`${at}: file ${ref.path} hashes ${actual.slice(0, 12)}, but the record says ${String(ref.sha256).slice(0, 12)}. Fix: record the approved file hash.`);
      }
    } else if (ref.state === "rejected" && !String(ref.reason || "").trim()) {
      problems.push(`${at}: rejected reference needs a reason. Fix: say why it is rejected.`);
    }
  }
  const initial = config.initial_state || config.states[0];
  const seenCurrent = new Set();
  const requireCurrent = new Set(config.states_requiring_current || []);
  for (const [shotId, shot] of Object.entries(record.shots || {})) {
    const at = `shot ${shotId}`;
    if (!config.states.includes(shot.state)) problems.push(`${at}: state "${shot.state}" is not in production-state.config.json. Fix: use a legal state.`);
    if (!Array.isArray(shot.required_ref_ids)) problems.push(`${at}: required_ref_ids is not a list. Fix: add a list of reference ids.`);
    const refs = resolveRequiredReferences(record, shotId);
    problems.push(...refs.problems);
    let state = initial;
    let renders = 0;
    const history = Array.isArray(shot.history) ? shot.history : [];
    if (!history.length && shot.state !== initial) problems.push(`${at}: state ${shot.state} needs a history that starts at ${initial}. Fix: add the history steps.`);
    for (const [index, step] of history.entries()) {
      const where = `${at} history[${index}]`;
      if (step.from !== state) problems.push(`${where}: from is ${step.from}, but the state is ${state}. Fix: chain each step from the step before.`);
      let expected = "";
      try {
        expected = nextState(state, step.event, config);
      } catch (error) {
        problems.push(`${where}: ${error.message}`);
      }
      if (expected && step.to !== expected) problems.push(`${where}: ${step.event} goes to ${expected}, not ${step.to}. Fix: set to to ${expected}.`);
      if (!String(step.at || "").trim() || !String(step.by || "").trim()) problems.push(`${where}: at and by are required. Fix: fill both.`);
      if ((config.reason_events || []).includes(step.event) && !String(step.reason || "").trim()) problems.push(`${where}: ${step.event} needs a reason. Fix: write why in plain words.`);
      if ((config.file_events || []).includes(step.event)) {
        if (!step.file || !step.sha256) problems.push(`${where}: ${step.event} needs file and sha256. Fix: record the rendered file and its hash.`);
        else if (!safeRelativePath(step.file)) problems.push(`${where}: file path "${step.file}" is not safe. Fix: use a repo-relative path.`);
        else {
          const actual = hashOfFile(step.file);
          if (actual === null) problems.push(`${where}: file ${step.file} is missing. Fix: keep every rendered picture.`);
          else if (actual !== step.sha256) problems.push(`${where}: file ${step.file} hashes ${actual.slice(0, 12)}, but the step says ${String(step.sha256).slice(0, 12)}. Fix: keep the original file bytes.`);
        }
        if (step.event === "render") renders += 1;
      }
      if (expected) state = expected;
    }
    if (state !== shot.state) problems.push(`${at}: last history state is ${state}, but state is ${shot.state}. Fix: make them match.`);
    if (shot.attempts !== renders) problems.push(`${at}: attempts is ${shot.attempts}, but history has ${renders} render step(s). Fix: make attempts match history.`);
    if (shot.attempts > config.max_attempts) problems.push(`${at}: ${shot.attempts} attempts is above the limit of ${config.max_attempts}. Fix: accept, hold or reject the shot.`);
    if (shot.state === "planned" || shot.state === "prompt_ready") {
      if (shot.current !== null && shot.current !== undefined) problems.push(`${at}: state ${shot.state} must have current null. Fix: record a render before filling current.`);
    } else if (requireCurrent.has(shot.state)) {
      const current = shot.current;
      if (!current || typeof current !== "object") {
        problems.push(`${at}: state ${shot.state} needs a current picture. Fix: record the rendered file and its hash.`);
      } else {
        const where = `${at} current`;
        if (!safeRelativePath(current.file)) problems.push(`${where}: file "${current.file}" is not a safe repo-relative path. Fix: use a repo-relative path.`);
        else {
          const actual = hashOfFile(current.file);
          if (actual === null) problems.push(`${where}: file ${current.file} is missing. Fix: restore the rendered file.`);
          else if (actual !== current.sha256) problems.push(`${where}: file ${current.file} hashes ${actual.slice(0, 12)}, but current says ${String(current.sha256).slice(0, 12)}. Fix: record the exact file hash.`);
        }
        const targetRatio = ratioOf(shot.aspect_ratio);
        const currentRatio = ratioOf(current.aspect_ratio);
        if (!currentRatio) problems.push(`${where}: aspect_ratio "${current.aspect_ratio}" is not width:height. Fix: write it as width:height.`);
        if (current.aspect_ratio !== shot.aspect_ratio) problems.push(`${where}: aspect_ratio ${current.aspect_ratio} differs from shot aspect_ratio ${shot.aspect_ratio}. Fix: match the shot ratio.`);
        if (targetRatio && currentRatio && current.width * targetRatio[1] !== current.height * targetRatio[0]) problems.push(`${where}: ${current.width}x${current.height} does not match ratio ${shot.aspect_ratio}. Fix: keep the frame ratio.`);
        if (!Array.isArray(current.refs)) problems.push(`${where}: refs is not a list. Fix: list the exact references used.`);
        else {
          const resolved = refs.refs;
          if (current.refs.length !== resolved.length) problems.push(`${where}: refs has ${current.refs.length} item(s), but required_ref_ids resolves to ${resolved.length}. Fix: list the exact required refs.`);
          else for (let i = 0; i < resolved.length; i += 1) {
            const got = current.refs[i];
            const want = resolved[i];
            if (got.ref_id !== want.ref_id || got.role !== want.role || got.sha256 !== want.sha256) problems.push(`${where}: refs[${i}] must be ${want.ref_id} (${want.role}) with hash ${want.sha256.slice(0, 12)}. Fix: use the resolved reference set.`);
          }
        }
        const expectedPrompt = compiledPromptHash(record, shotId);
        if (expectedPrompt.problems.length) problems.push(...expectedPrompt.problems);
        else if (current.prompt_sha256 !== expectedPrompt.hash) problems.push(`${where}: prompt_sha256 ${String(current.prompt_sha256).slice(0, 12)} does not match compiled job ${expectedPrompt.hash.slice(0, 12)}. Fix: run node scripts/production-state.mjs compile --shot ${shotId}.`);
        if (!String(current.maker || "").trim()) problems.push(`${where}: maker is empty. Fix: name the tool or person that made the picture.`);
        if (!current.receipt || !safeRelativePath(current.receipt.path)) problems.push(`${where}: receipt path is missing or unsafe. Fix: name the receipt file.`);
        else {
          const receiptBytes = read(current.receipt.path);
          if (!receiptBytes) problems.push(`${where}: receipt ${current.receipt.path} is missing. Fix: restore the receipt file.`);
          else if (sha256Hex(receiptBytes) !== current.receipt.sha256) problems.push(`${where}: receipt ${current.receipt.path} hash differs from the record. Fix: record the exact receipt hash.`);
          else {
            let parsed;
            try { parsed = JSON.parse(receiptBytes.toString("utf8")); } catch (error) { parsed = null; problems.push(`${where}: receipt ${current.receipt.path} is not valid JSON (${error.message}). Fix: correct the receipt.`); }
            if (parsed) {
              const facts = receiptFacts(parsed);
              if (!facts.id) problems.push(`${where}: receipt has no id. Fix: add id or receipt_id.`);
              if (facts.artifact !== current.sha256) problems.push(`${where}: receipt artifact hash does not match current sha256. Fix: bind the receipt to this exact file.`);
              if (!facts.passed) problems.push(`${where}: receipt verdict is not pass. Fix: do not accept without a pass.`);
              if (!facts.checker) problems.push(`${where}: receipt names no checker. Fix: name the independent checker.`);
              else if (facts.checker === current.maker) problems.push(`${where}: maker and checker are the same. Fix: a second checker must check the picture.`);
            }
          }
        }
      }
    }
    if (shot.state === "accepted") {
      if (!shot.decision || typeof shot.decision !== "object") problems.push(`${at}: accepted shot needs a decision. Fix: record who accepted it and the exact hash.`);
      else {
        const d = shot.decision;
        if (!String(d.by || "").trim()) problems.push(`${at}: decision.by is empty. Fix: name who accepted it.`);
        if (!/^\d{4}-\d{2}-\d{2}T/.test(String(d.at || ""))) problems.push(`${at}: decision.at is not an ISO date-time. Fix: use an ISO date-time.`);
        if (!String(d.reason || "").trim()) problems.push(`${at}: decision.reason is empty. Fix: say why in plain words.`);
        if (!shot.current || d.sha256 !== shot.current.sha256) problems.push(`${at}: decision.sha256 does not match the current picture. Fix: accept the exact current hash.`);
      }
    }
    seenCurrent.add(shotId);
  }
  const derivedSeen = new Set();
  for (const [index, item] of (record.derived || []).entries()) {
    const where = `derived[${index}]`;
    if (!safeRelativePath(item.path)) { problems.push(`${where}: path "${item.path}" is not a safe repo-relative path. Fix: use a repo-relative path.`); continue; }
    if (derivedSeen.has(item.path)) problems.push(`${where}: duplicate path ${item.path}. Fix: list each derived file once.`);
    derivedSeen.add(item.path);
    const actual = hashOfFile(item.path);
    if (actual === null) problems.push(`${where}: file ${item.path} is missing. Fix: restore the derived file.`);
    else if (actual !== item.sha256) problems.push(`${where}: file ${item.path} hashes ${actual.slice(0, 12)}, but the record says ${String(item.sha256).slice(0, 12)}. Fix: rebuild the derived file from the record.`);
  }
  return problems;
}
