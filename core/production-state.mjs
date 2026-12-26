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
  problems.push(...checkRenderSessionLineage(record));
  return problems;
}

const VALID_SESSION_MODES = new Set(["browser", "api", "manual", "unknown"]);
const VALID_SESSION_STATES = new Set(["active", "interrupted", "rehydrated", "closed", "unknown"]);
const VALID_TURN_KINDS = new Set(["generate_new_plate", "localized_edit", "rehydrate"]);
const VALID_TURN_STATUSES = new Set(["planned", "attempted", "completed", "interrupted", "rejected", "accepted"]);

/** Resolve one anchor/context reference entry against the production state's canonical refs and accepted shots. */
function checkLineageRef(record, ref, where, problems) {
  if (!ref || typeof ref !== "object") {
    problems.push(`${where}: reference entry is empty. Fix: provide ref_id, role and sha256.`);
    return false;
  }
  const refId = String(ref.ref_id || "");
  const role = String(ref.role || "");
  const hash = String(ref.sha256 || "");
  if (!refId || !role || !/^[a-f0-9]{64}$/.test(hash)) {
    problems.push(`${where}: reference needs ref_id, role and a 64-char sha256. Fix: fill all three fields.`);
    return false;
  }
  if (refId.startsWith("shot:")) {
    const targetId = refId.slice(5);
    const target = record?.shots?.[targetId];
    if (!target) { problems.push(`${where}: anchor ${refId} points at a shot not in this record. Fix: add that shot or fix the ref_id.`); return false; }
    if (target.state !== "accepted") { problems.push(`${where}: anchor ${refId} is ${target.state}, not accepted. Fix: use only accepted shots as anchors.`); return false; }
    if (role !== "shot_output") { problems.push(`${where}: anchor ${refId} has role "${role}", expected "shot_output". Fix: use role "shot_output".`); return false; }
    if (!target.current?.sha256 || target.current.sha256 !== hash) { problems.push(`${where}: anchor ${refId} is stale (hash ${hash.slice(0, 12)} does not match accepted ${String(target.current?.sha256 || "").slice(0, 12)}). Fix: use the current accepted sha256.`); return false; }
    return true;
  }
  const canonical = record?.references?.[refId];
  if (!canonical) { problems.push(`${where}: anchor ${refId} is not in references. Fix: add it or fix the ref_id.`); return false; }
  if (canonical.state !== "approved") { problems.push(`${where}: anchor ${refId} is ${canonical.state}, not approved. Fix: never use a rejected or retired anchor.`); return false; }
  if (role !== canonical.role) { problems.push(`${where}: anchor ${refId} has wrong role "${role}", expected "${canonical.role}". Fix: match the canonical role in references.`); return false; }
  if (canonical.sha256 !== hash) { problems.push(`${where}: anchor ${refId} is stale (hash ${hash.slice(0, 12)} does not match approved ${String(canonical.sha256 || "").slice(0, 12)}). Fix: use the approved reference hash.`); return false; }
  return true;
}

/** True when the given sha256 belongs to an approved reference or an accepted shot output. */
function isApprovedHash(record, sha) {
  if (!sha || !/^[a-f0-9]{64}$/.test(sha)) return false;
  for (const ref of Object.values(record?.references || {})) {
    if (ref?.state === "approved" && ref.sha256 === sha) return true;
  }
  for (const shot of Object.values(record?.shots || {})) {
    if (shot?.state === "accepted" && shot.current?.sha256 === sha) return true;
  }
  return false;
}

/**
 * Pure deterministic validator for optional resumable render-session lineage and story-aware shot direction.
 * Records without render_sessions or render_context/current.lineage pass with zero problems.
 */
export function checkRenderSessionLineage(record) {
  const problems = [];
  if (!record || typeof record !== "object") return problems;
  const sessions = record.render_sessions;
  if (sessions !== undefined && (typeof sessions !== "object" || sessions === null || Array.isArray(sessions))) {
    return ["render_sessions: must be an object keyed by session key. Fix: use an object."];
  }
  const sessionMap = sessions || {};
  const turnsBySession = new Map();

  for (const [sessionKey, session] of Object.entries(sessionMap)) {
    const at = `render_session ${sessionKey}`;
    if (!session || typeof session !== "object") { problems.push(`${at}: session record is empty. Fix: provide an object.`); continue; }
    if (!String(session.family || "").trim()) problems.push(`${at}: missing family key. Fix: set a provider-neutral family key.`);
    if (!VALID_SESSION_MODES.has(session.mode)) problems.push(`${at}: mode "${session.mode}" is invalid. Fix: use browser, api, manual or unknown.`);
    if (!VALID_SESSION_STATES.has(session.state)) problems.push(`${at}: state "${session.state}" is invalid. Fix: use active, interrupted, rehydrated, closed or unknown.`);
    if (session.state === "interrupted" && !String(session.next_action || "").trim()) {
      problems.push(`${at}: interrupted session is missing next_action. Fix: record how to resume.`);
    }
    if (session.writer_lease && record.claim) {
      if (session.writer_lease.actor !== record.claim.actor || session.writer_lease.ticket !== record.claim.ticket) {
        problems.push(`${at}: writer_lease (${session.writer_lease.actor}/${session.writer_lease.ticket}) conflicts with scene claim (${record.claim.actor}/${record.claim.ticket}). Fix: keep one active writer.`);
      }
    }
    const contextRefs = Array.isArray(session.context_refs) ? session.context_refs : [];
    let validContextCount = 0;
    for (const [ci, ref] of contextRefs.entries()) {
      if (checkLineageRef(record, ref, `${at} context_refs[${ci}]`, problems)) validContextCount += 1;
    }
    if (session.state === "rehydrated") {
      if (validContextCount === 0) problems.push(`${at}: rehydrated session is missing approved context_refs. Fix: rehydrate from approved canonical anchors.`);
      if (!isApprovedHash(record, session.last_accepted_sha256)) {
        problems.push(`${at}: rehydrated session last_accepted_sha256 does not match any approved reference or accepted shot. Fix: rehydrate from the last accepted image hash.`);
      }
    }

    const turns = Array.isArray(session.turns) ? session.turns : [];
    const byId = new Map();
    const completionKeys = new Set();
    for (const [ti, turn] of turns.entries()) {
      const where = `${at} turns[${ti}]`;
      if (!turn || typeof turn !== "object") { problems.push(`${where}: turn record is empty. Fix: provide an object.`); continue; }
      const tid = String(turn.turn_id || "").trim();
      if (!tid) problems.push(`${where}: missing turn_id. Fix: give each turn a unique id.`);
      else if (byId.has(tid)) problems.push(`${where}: duplicate turn_id "${tid}". Fix: keep turn ids unique in a session.`);
      else byId.set(tid, turn);

      if (!VALID_TURN_KINDS.has(turn.kind)) problems.push(`${where}: kind "${turn.kind}" is invalid. Fix: use generate_new_plate, localized_edit or rehydrate.`);
      if (!VALID_TURN_STATUSES.has(turn.status)) problems.push(`${where}: status "${turn.status}" is invalid. Fix: use a valid turn status.`);
      if (String(turn.family || "") !== String(session.family || "")) {
        problems.push(`${where}: wrong family "${turn.family}" (session family is "${session.family}"). Fix: keep turns in their session family.`);
      }
      if (!record.shots?.[turn.shot_id]) {
        problems.push(`${where}: shot_id "${turn.shot_id}" is not in shots. Fix: name an existing shot.`);
      }
      if (turn.kind === "localized_edit" && !String(turn.edit_delta || "").trim()) {
        problems.push(`${where}: localized_edit turn is missing edit_delta. Fix: state the exact localized defect fix.`);
      }
      if (!/^[a-f0-9]{64}$/.test(String(turn.prompt_sha256 || ""))) {
        problems.push(`${where}: prompt_sha256 must be a 64-char sha256. Fix: hash the compiled prompt.`);
      }
      if (!String(turn.at || "").trim()) problems.push(`${where}: missing at timestamp. Fix: use an ISO date-time.`);

      const anchors = Array.isArray(turn.anchor_refs) ? turn.anchor_refs : [];
      let validAnchorCount = 0;
      for (const [ai, ref] of anchors.entries()) {
        if (checkLineageRef(record, ref, `${where} anchor_refs[${ai}]`, problems)) validAnchorCount += 1;
      }
      if (turn.kind === "rehydrate" && validAnchorCount === 0 && validContextCount === 0) {
        problems.push(`${where}: rehydrate turn is missing approved anchor_refs or session context_refs. Fix: rehydrate from approved anchors.`);
      }

      if (turn.status === "completed" || turn.status === "accepted") {
        const dupKey = `${turn.shot_id}::${turn.parent_turn_id || "ROOT"}`;
        if (completionKeys.has(dupKey)) {
          problems.push(`${where}: duplicate completion for shot "${turn.shot_id}" with parent "${turn.parent_turn_id || "ROOT"}". Fix: keep one completion per shot and parent turn.`);
        } else completionKeys.add(dupKey);
      }

      if (turn.status === "accepted") {
        const pr = turn.pixel_review;
        if (!pr || pr.status !== "pass") {
          problems.push(`${where}: accepted turn cannot pass with pixel_review status "${pr?.status || "missing"}". Fix: require an independent pixel_review with status "pass".`);
        }
        const shot = record.shots?.[turn.shot_id];
        if (shot?.current) {
          if (turn.output_sha256 && turn.output_sha256 !== shot.current.sha256) {
            problems.push(`${where}: output_sha256 mismatch with shot ${turn.shot_id} current.sha256. Fix: match the exact rendered picture hash.`);
          }
          if (turn.receipt_sha256 && turn.receipt_sha256 !== shot.current.receipt?.sha256) {
            problems.push(`${where}: receipt_sha256 mismatch with shot ${turn.shot_id} current.receipt.sha256. Fix: bind the exact receipt hash.`);
          }
          if (shot.current.lineage?.turn_id === tid && turn.prompt_sha256 !== shot.current.prompt_sha256) {
            problems.push(`${where}: prompt_sha256 mismatch with shot ${turn.shot_id} current.prompt_sha256. Fix: match the compiled recipe hash.`);
          }
        }
      }
    }

    for (const [ti, turn] of turns.entries()) {
      const where = `${at} turns[${ti}]`;
      if (!turn || typeof turn !== "object") continue;
      if (turn.kind === "localized_edit" && !turn.parent_turn_id) {
        problems.push(`${where}: localized_edit turn is missing parent_turn_id. Fix: point to the parent turn being edited.`);
      }
      if (turn.parent_turn_id) {
        if (turn.parent_turn_id === turn.turn_id) {
          problems.push(`${where}: parent_turn_id cannot point to itself. Fix: link to an earlier turn.`);
        } else if (!byId.has(turn.parent_turn_id)) {
          problems.push(`${where}: missing parent_turn_id "${turn.parent_turn_id}" in session "${sessionKey}". Fix: point to an existing turn in this session.`);
        } else {
          const parent = byId.get(turn.parent_turn_id);
          if (String(parent.family || "") !== String(turn.family || "")) {
            problems.push(`${where}: wrong parent family ("${parent.family}" vs "${turn.family}"). Fix: keep parent and child in the same family.`);
          }
        }
      }
      const seen = new Set();
      let cursor = turn;
      while (cursor?.parent_turn_id && byId.has(cursor.parent_turn_id)) {
        if (seen.has(cursor.turn_id)) {
          problems.push(`${where}: parent_turn_id chain contains a cycle at "${cursor.turn_id}". Fix: remove the cycle.`);
          break;
        }
        seen.add(cursor.turn_id);
        cursor = byId.get(cursor.parent_turn_id);
      }
    }

    if (session.first_turn_id && !byId.has(session.first_turn_id)) {
      problems.push(`${at}: first_turn_id "${session.first_turn_id}" does not exist in turns. Fix: point to an existing turn.`);
    }
    if (session.latest_accepted_turn_id) {
      const latest = byId.get(session.latest_accepted_turn_id);
      if (!latest) problems.push(`${at}: latest_accepted_turn_id "${session.latest_accepted_turn_id}" does not exist in turns. Fix: point to an accepted turn.`);
      else if (latest.status !== "accepted") problems.push(`${at}: latest_accepted_turn_id "${session.latest_accepted_turn_id}" is ${latest.status}, not accepted. Fix: point only to an accepted turn.`);
    }
    turnsBySession.set(sessionKey, byId);
  }

  for (const [shotId, shot] of Object.entries(record.shots || {})) {
    const at = `shot ${shotId}`;
    const ctx = shot?.render_context;
    if (ctx && typeof ctx === "object") {
      if (!String(ctx.family || "").trim()) problems.push(`${at} render_context: missing family. Fix: name the image family.`);
      if (!String(ctx.narrative_purpose || "").trim()) problems.push(`${at} render_context: missing narrative_purpose. Fix: explain what this shot does in the story.`);
      if (!["generate_new_plate", "localized_edit"].includes(ctx.kind)) problems.push(`${at} render_context: kind "${ctx.kind}" is invalid. Fix: use generate_new_plate or localized_edit.`);
      if (ctx.kind === "localized_edit" && !String(ctx.edit_delta || "").trim()) {
        problems.push(`${at} render_context: localized_edit is missing edit_delta. Fix: state the exact fix.`);
      }
      if (ctx.session_key) {
        const session = sessionMap[ctx.session_key];
        if (!session) problems.push(`${at} render_context: session_key "${ctx.session_key}" is not in render_sessions. Fix: add the session or fix the key.`);
        else if (String(session.family || "") !== String(ctx.family || "")) {
          problems.push(`${at} render_context: wrong family "${ctx.family}" for session "${ctx.session_key}" (session family is "${session.family}"). Fix: keep shot and session in the same family.`);
        }
      }
    }
    const lin = shot?.current?.lineage;
    if (lin && typeof lin === "object") {
      const where = `${at} current.lineage`;
      const session = sessionMap[lin.session_key];
      if (!session) {
        problems.push(`${where}: session_key "${lin.session_key}" is not in render_sessions. Fix: add the session or fix the key.`);
      } else {
        const turn = turnsBySession.get(lin.session_key)?.get(lin.turn_id);
        if (!turn) problems.push(`${where}: turn_id "${lin.turn_id}" is not in render_session "${lin.session_key}". Fix: link to an existing turn.`);
        else {
          if ((lin.parent_turn_id ?? null) !== (turn.parent_turn_id ?? null)) {
            problems.push(`${where}: parent_turn_id "${lin.parent_turn_id}" does not match turn "${turn.turn_id}" parent "${turn.parent_turn_id}". Fix: match the session turn lineage.`);
          }
          if (turn.prompt_sha256 !== shot.current.prompt_sha256) {
            problems.push(`${where}: receipt/recipe mismatch — turn prompt_sha256 does not match shot current.prompt_sha256. Fix: align turn and shot prompt hashes.`);
          }
          if (turn.output_sha256 && turn.output_sha256 !== shot.current.sha256) {
            problems.push(`${where}: turn output_sha256 does not match shot current.sha256. Fix: align turn and shot output hashes.`);
          }
          if (turn.receipt_sha256 && turn.receipt_sha256 !== shot.current.receipt?.sha256) {
            problems.push(`${where}: turn receipt_sha256 does not match shot current.receipt.sha256. Fix: align turn and shot receipt hashes.`);
          }
        }
        if (ctx?.family && String(session.family || "") !== String(ctx.family || "")) {
          problems.push(`${where}: session family "${session.family}" does not match shot render_context.family "${ctx.family}". Fix: use the right family session.`);
        }
      }
      if (shot.state === "accepted" && lin.pixel_review_status && lin.pixel_review_status !== "pass") {
        problems.push(`${where}: accepted shot cannot have pixel_review_status "${lin.pixel_review_status}". Fix: require pixel review "pass" before acceptance.`);
      }
    }
  }
  return problems;
}
