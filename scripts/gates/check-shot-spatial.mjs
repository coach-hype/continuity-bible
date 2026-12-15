#!/usr/bin/env node
/**
 * What this is: The picture check for a spatial shot.
 * Why it exists: The maker cannot grade its own picture.
 * How to use it: Call checkShotSpatial with a scene, file and judge.
 * Next step: Run node --test test/shot-spatial.test.mjs.
 */
/** Check spatial readings through the existing Inspector port. */
import { inspect } from "../inspector-port.mjs";
import { compileSpatialScene } from "../../core/shot-spatial.mjs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const contractHash = scene => crypto.createHash("sha256").update(JSON.stringify(scene)).digest("hex");

/**
 * The adapter must return answer { verdict: pass|fail|unknown, contract_sha256,
 * evidence }. inspect() binds each answer to the actual file and question version.
 */
export async function checkShotSpatial({ scene, shotId, file, adapter, makerFamily, judgeFamily, judgeModel }) {
  const compiled = compileSpatialScene(scene);
  const shot = compiled.shots.find(s => s.id === shotId);
  if (!compiled.ok || !shot || !makerFamily || !judgeFamily || !judgeModel || makerFamily === judgeFamily)
    return { ok: false, errors: [...compiled.errors, ...(!shot ? ["unknown shot"] : []),
      ...(!makerFamily || !judgeFamily || !judgeModel || makerFamily === judgeFamily ? ["independent judge required"] : [])] };
  const hash = contractHash(scene), readings = [], errors = [];
  for (const q of shot.questions.filter(q => q.required)) {
    const question = { id: `${shotId}-${q.id}-${hash}`, version: q.version,
      text: q.claim, context: { shot, contract_sha256: hash } };
    try {
      const r = await inspect({ file, question, adapter });
      readings.push(r);
      if (r.answer.contract_sha256 !== hash || r.answer.verdict !== "pass" ||
          typeof r.answer.evidence !== "string" || !r.answer.evidence.trim() ||
          r.model_id !== judgeModel) errors.push(`${q.id}: missing or failed independent evidence`);
    } catch (e) { errors.push(`${q.id}: ${e.message}`); }
  }
  return { ok: errors.length === 0 && readings.length > 0, contract_sha256: hash, readings, errors };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes("--test")) {
    console.error("Use --test, or import checkShotSpatial with an independent judge.");
    process.exitCode = 2;
  } else {
    const result = spawnSync(process.execPath, ["--test", "test/shot-spatial.test.mjs"], { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  }
}
