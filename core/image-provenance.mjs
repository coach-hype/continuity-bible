/**
 * image-provenance.mjs: what made each picture, kept one record per slot.
 *
 * What this is: the pure half of image provenance: the field list, the hash, and the checks that compare a slot with
 *   the file it shows now.
 * Why it exists: the art ledger records which picture may ship. It does not record what made the picture, nor notice a
 *   file swapped behind a slot. Those two questions need their own record, or "the art is locked" means nothing.
 * How to use it: build records with makeRecord, then call checkAll with a hash reader and an exists reader. The
 *   command line is scripts/check-image-provenance.mjs.
 * Next step: change a record's file on purpose and run node scripts/check-image-provenance.mjs --check; it must say
 *   the slot changed its file.
 *
 * Terms, each with its concept page in the continuity bible:
 *   provenance: docs/4-explanation/concepts/PROVENANCE.md
 */
import crypto from "node:crypto";

/** The value that stands for "nobody recorded this yet". It is never a guess. */
export const UNKNOWN = "unknown";
/** The day used when the first commit that carried the file cannot be found. */
export const EPOCH = "1970-01-01";
/** The facts a person or a tool must record, in the order the report names them. */
export const FIELDS = ["prompt", "model", "tool", "date", "source"];

/** The hash of some bytes, as a lowercase hex string. */
export function hashOf(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/** The slots that show a picture now: a slot id to the file it shows. A slot with no src is not live. */
export function liveSlots(slots) {
  const out = {};
  for (const [id, slot] of Object.entries(slots || {})) {
    if (id.startsWith("_")) continue;
    if (slot && typeof slot.src === "string" && slot.src.trim()) out[id] = slot.src.trim();
  }
  return out;
}

/** The fields of one record that nobody filled in: those whose value is unknown, empty or the epoch day. */
export function unknownFields(record) {
  if (!record) return [...FIELDS];
  return FIELDS.filter((field) => {
    const value = record[field];
    if (value === undefined || value === null) return true;
    if (typeof value === "string" && !value.trim()) return true;
    if (value === UNKNOWN) return true;
    if (field === "date" && value === EPOCH) return true;
    return false;
  });
}

/** How many facts each slot leaves unknown. This is the number the baseline holds. */
export function unknownMap(records) {
  const out = {};
  for (const [id, record] of Object.entries(records || {})) {
    if (id.startsWith("_")) continue;
    out[id] = unknownFields(record).length;
  }
  return out;
}

/** The baseline to write: the unknown count per slot, and the total. */
export function baselineOf(records) {
  const perSlot = unknownMap(records);
  const total = Object.values(perSlot).reduce((sum, n) => sum + n, 0);
  return { total: total, unknown: perSlot };
}

/** Records whose unknown count is higher than the baseline allows. A count may fall, never rise. */
export function raisesUnknown(records, baseline) {
  const perSlot = unknownMap(records);
  const allowed = baseline?.unknown || {};
  const raised = [];
  for (const [id, count] of Object.entries(perSlot)) {
    const was = allowed[id];
    if (was === undefined) raised.push({ slot: id, was: "not in the baseline", now: count });
    else if (count > was) raised.push({ slot: id, was: was, now: count });
  }
  return raised;
}

/**
 * One record for a slot. Facts already recorded in `known` are kept: this never invents a prompt, a model or a tool.
 * The file, its hash, its size and its first commit day are facts, so they are written from the disk.
 */
export function makeRecord({ slot, file, sha256, bytes, known = {}, date = null, dateSource = UNKNOWN, evidence = [] }) {
  return {
    slot: slot,
    file: file,
    sha256: sha256,
    bytes: bytes,
    prompt: known.prompt || UNKNOWN,
    model: known.model || UNKNOWN,
    tool: known.tool || UNKNOWN,
    date: known.date && known.date !== EPOCH ? known.date : (date || EPOCH),
    date_source: known.date && known.date !== EPOCH ? "record" : (date ? dateSource : UNKNOWN),
    source: known.source || UNKNOWN,
    evidence: known.evidence?.length ? known.evidence : evidence,
  };
}

/** Records that name a file the slot no longer shows, in either direction. */
export function fileMismatches({ records, live }) {
  const problems = [];
  for (const [id, record] of Object.entries(records || {})) {
    if (id.startsWith("_")) continue;
    if (!(id in live)) problems.push({ slot: id, kind: "no-slot", detail: `the record names ${record.file} but no slot called ${id} exists now` });
    else if (record.file !== live[id]) problems.push({ slot: id, kind: "moved", detail: `the record names ${record.file}, the slot shows ${live[id]}` });
  }
  for (const id of Object.keys(live)) {
    if (!(id in (records || {}))) problems.push({ slot: id, kind: "no-record", detail: `the slot shows ${live[id]} and nothing records what made it` });
  }
  return problems;
}

/** Files whose bytes no longer match their record, and files that are not there at all. */
export function fileProblems({ records, live, exists, hash }) {
  const problems = [];
  for (const [id, record] of Object.entries(records || {})) {
    if (id.startsWith("_")) continue;
    if (!(id in live)) continue;
    if (!exists(record.file)) {
      problems.push({ slot: id, kind: "missing", detail: `${record.file} is not on disk, so the slot shows nothing` });
      continue;
    }
    const now = hash(record.file);
    if (now !== record.sha256) problems.push({ slot: id, kind: "changed", detail: `${record.file} hashed ${now.slice(0, 12)}, the record says ${String(record.sha256).slice(0, 12)}` });
  }
  return problems;
}

/** Every problem with the records as they stand, plus the unknown count the ratchet compares. */
export function checkAll({ records, live, baseline, exists, hash }) {
  const problems = [
    ...fileMismatches({ records, live }),
    ...fileProblems({ records, live, exists, hash }),
  ];
  const raised = raisesUnknown(records, baseline);
  return { problems, raised, unknown: baselineOf(records) };
}
