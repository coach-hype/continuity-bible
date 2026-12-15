/**
 * What this is: The scene and camera check for a set of shots.
 * Why it exists: A picture can look right while the action is wrong.
 * How to use it: Call compileSpatialScene with the scene record.
 * Next step: Run node --test test/shot-spatial.test.mjs.
 */
/**
 * Compile spatial shot contracts. World coordinates are metres on an XY floor.
 * The camera looks from its position toward its target. Screen X increases to
 * the viewer's right. Visibility is declared by the author and checked by a
 * separate inspector; projection alone cannot establish occlusion.
 */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k);
const id = v => typeof v === "string" && /^[a-z0-9][a-z0-9-]*$/.test(v);
const point = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const side = (a, b, p) => Math.sign(cross(sub(b, a), sub(p, a)));
const relationFields = { "gazes-at": "gaze_target", "holds": "holding", "seated-on": "seat", "touches": "contact", "beside": "beside" };
const relationWords = { "gazes-at": "looking at", "holds": "holding", "seated-on": "seated on", "touches": "touching", "beside": "beside" };
const label = value => value.replaceAll("-", " ");
const vis = new Set(["visible", "occluded", "out-of-frame", "unknown"]);

/** Return screen position relative to the optical center and forward depth. */
export function project(position, camera) {
  if (!point(position) || !point(camera?.position) || !point(camera?.target)) throw new Error("Invalid projection coordinates");
  const f = sub(camera.target, camera.position), length = Math.hypot(...f);
  if (!length) throw new Error("Camera position and target must differ");
  const forward = f.map(n => n / length), right = [forward[1], -forward[0]];
  const relative = sub(position, camera.position);
  return { x: dot(relative, right), depth: dot(relative, forward) };
}

/**
 * Validate and compile ordered shots. Each shot depicts its entry state.
 * During changes apply before observation; effects apply after the shot.
 */
export function compileSpatialScene(scene) {
  const errors = [], shots = [];
  const fail = (where, message) => errors.push(`${where}: ${message}`);
  if (scene?.schema_version !== "shot-spatial.v1") fail("scene", "unsupported schema version");
  const entities = scene?.entities ?? {}, axis = scene?.axis;
  if (!axis || !point(axis.start) || !point(axis.end) || equal(axis.start, axis.end) ||
      !["positive", "negative"].includes(axis.home_side) ||
      !Array.isArray(axis.participants) || axis.participants.length !== 2 ||
      axis.participants[0] === axis.participants[1] || axis.participants.some(p => !entities[p])) fail("scene", "a nonzero interaction axis and home_side are required");
  if (!Object.keys(entities).length) fail("scene", "no entities");
  const state = {};
  for (const [key, entity] of Object.entries(entities)) {
    if (!id(key) || !point(entity?.position) || !["fixed", "movable"].includes(entity?.mobility)) {
      fail(key, "entity needs an id, position and mobility"); continue;
    }
    state[key] = structuredClone(entity);
  }
  if (!Array.isArray(scene?.shots) || !scene.shots.length) fail("scene", "no shots");
  const ids = new Set();
  let previousSide = axis?.home_side, mustReturn = false;
  const apply = (changes, at) => {
    for (const effect of Array.isArray(changes) ? changes : []) {
      const entity = state[effect?.entity];
      if (!entity || !/^[a-z][a-z0-9_]*$/.test(effect?.field) || !has(effect, "value") || !effect.reason?.trim() ||
          ["mobility", "constructor", "prototype"].includes(effect.field)) {
        fail(at, "invalid action change"); continue;
      }
      if (effect.field === "position" && (entity.mobility === "fixed" || !point(effect.value))) {
        fail(at, "fixed entity cannot move or position is invalid"); continue;
      }
      if (effect.field === "position" && (!Array.isArray(effect.path) || !effect.path.length ||
          effect.path.some(p => !point(p)) || !equal(effect.path.at(-1), effect.value))) {
        fail(at, "a move needs a path ending at its new position"); continue;
      }
      entity[effect.field] = structuredClone(effect.value);
    }
  };
  for (const shot of Array.isArray(scene?.shots) ? scene.shots : []) {
    const at = shot?.id || "shot";
    if (!id(shot?.id) || ids.has(shot.id)) fail(at, "invalid or duplicate shot id");
    ids.add(shot?.id);
    const camera = shot?.camera;
    if (!point(camera?.position) || !point(camera?.target) || equal(camera.position, camera.target) ||
        !point(axis?.start) || !point(axis?.end)) { fail(at, "invalid camera or axis"); continue; }
    const sign = side(axis.start, axis.end, camera.position);
    const currentSide = sign > 0 ? "positive" : sign < 0 ? "negative" : "on-axis";
    const pov = shot.pov_of;
    if (mustReturn && currentSide !== axis.home_side) fail(at, "camera must return to the home side after POV");
    if (currentSide !== axis.home_side && (!pov || !axis.participants?.includes(pov) || !shot.crossing_reason?.trim()))
      fail(at, "axis departure requires a named POV and reason");
    const eye = state[pov]?.position;
    const offset = state[pov]?.eye_offset ?? [0, 0];
    const viewpoint = point(eye) && point(offset) ? [eye[0] + offset[0], eye[1] + offset[1]] : null;
    if (pov && (!axis.participants?.includes(pov) || !shot.crossing_reason?.trim() ||
        !equal(camera.position, viewpoint))) fail(at, "POV must be at the named participant's position and have a reason");
    mustReturn = currentSide !== axis.home_side;
    const action = shot.action;
    if (!id(action?.kind) || !state[action?.actor] || !state[action?.target] || !action?.visible?.trim())
      fail(at, "action needs a kind, actor, target and visible evidence");
    for (const condition of action?.requires ?? []) {
      if (!state[condition.entity] || !has(state[condition.entity], condition.field) ||
          !equal(state[condition.entity][condition.field], condition.equals)) fail(at, "action prerequisite is false");
    }
    apply(action?.during, at);
    const projection = {};
    for (const [key, entity] of Object.entries(state)) projection[key] = project(entity.position, camera);
    const questions = [{ id: "action", version: 1, claim: `Does the image show ${action?.visible}?`, required: true }];
    const evidenceIds = new Set(["action"]);
    for (const e of Array.isArray(shot.evidence) ? shot.evidence : []) {
      const rel = e?.relation, field = relationFields[rel?.predicate];
      const actual = field && state[rel?.subject]?.[field];
      const matches = Array.isArray(actual) ? actual.includes(rel?.object) : actual === rel?.object;
      if (!id(e?.id) || evidenceIds.has(e.id) || !field || !state[rel?.subject] ||
          !state[rel?.object] || !matches || !vis.has(e.visibility) || typeof e.required !== "boolean") {
        fail(at, "invalid or contradictory evidence relation"); continue;
      }
      evidenceIds.add(e.id);
      if (e.required && e.visibility !== "visible") fail(at, `required evidence ${e.id} is ${e.visibility}`);
      if (e.visibility === "visible") questions.push({ id: e.id, version: 1,
        claim: `Does the image show ${label(rel.subject)} ${relationWords[rel.predicate]} ${label(rel.object)}?`,
        required: e.required });
    }
    if (!questions.some(q => q.id !== "action" && q.required)) fail(at, "at least one visible mandatory relation is required");
    shots.push({ id: at, action: structuredClone(action ?? {}), camera: structuredClone(camera),
      camera_side: currentSide, previous_side: previousSide, state: structuredClone(state),
      projection, evidence: structuredClone(shot.evidence ?? []), questions });
    apply(action?.effects, at);
    previousSide = currentSide;
  }
  if (mustReturn) fail("scene", "final POV needs a following return shot");
  return { ok: errors.length === 0, errors, shots };
}

/** Produce the same shot facts for the maker and the independent inspector. */
export function spatialPrompt(shot) {
  const present = Object.fromEntries(Object.entries(shot.state).filter(([, value]) => value.present !== false));
  return [
    `Show: ${shot.action.visible}.`,
    `World state: ${JSON.stringify(present)}`,
    `Camera: ${JSON.stringify(shot.camera)}; axis side: ${shot.camera_side}`,
    ...shot.questions.filter(q => q.required && q.id !== "action").map(q => q.claim.replace(/^Does the image show /, "Show ").replace(/\?$/, "."))
  ].join("\n");
}
