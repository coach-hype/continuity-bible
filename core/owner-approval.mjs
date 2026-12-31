/**
 * owner-approval.mjs: the one way past a ratchet: the owner types approval at a real terminal.
 *
 * What this is: the one place for owner approval. It asks a person at the keyboard to let a baseline rise.
 * Why it exists: a baseline holds known defects, so a gate fails only on new ones. If a script could raise one,
 *   the gate would go quiet. A shell run by an agent has no terminal, so this door is shut for every agent.
 * How to use it: call ownerApproval(gate, what) for one owner approval. It returns the owner's words, or null. Never write a second way in.
 *   Each approval is added to <git-dir>/owner-approvals.jsonl, which stays on this machine.
 * Next step: if it returns null, fix the numbers instead of asking again. The list only goes down.
 *
 * Terms, each with its concept page in Story Bibler:
 *   shrink-only list (baseline): docs/4-explanation/concepts/SHRINK-ONLY-LIST.md
 */
import { appendFileSync, closeSync, openSync, readSync, writeSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

/** The words that count as an answer: two or more runs of two letters, so a paste of symbols is a refusal. */
export function countsAsApproval(text) {
  return (String(text || "").match(/\p{L}{2,}/gu) || []).length >= 2;
}

/**
 * Ask the owner at the terminal. Returns the owner's words, or null when refused or when there is no terminal.
 * It reads /dev/tty, not stdin: a process with no controlling terminal cannot answer, so it is always refused.
 */
export function ownerApproval(gate, what, { read = readTerminal, record = recordApproval } = {}) {
  let answer;
  try {
    answer = read(`\n${gate}: ${what}\nOwner approval: type it in your own words, or press Enter to refuse.\n> `);
  } catch {
    return null;
  }
  const words = String(answer || "").trim();
  if (!countsAsApproval(words)) return null;
  try {
    record({ gate, what, words });
  } catch {
    // A record that cannot be written must not turn a refusal into an approval, and must not lose an approval either.
  }
  return words;
}

/** Read one line from the terminal. A process with no terminal cannot use this, so it throws. */
export function readTerminal(prompt) {
  let fd;
  try {
    fd = openSync("/dev/tty", "r+");
  } catch {
    throw new Error("no terminal");
  }
  try {
    writeSync(fd, prompt);
    const bytes = [];
    const buf = Buffer.alloc(1);
    while (readSync(fd, buf, 0, 1, null) === 1 && buf[0] !== 10) bytes.push(buf[0]);
    return Buffer.from(bytes).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

/** Add one approval to the git folder, so the machine keeps a record and git never carries it. */
export function recordApproval({ gate, what, words }) {
  const gitDir = resolve(execFileSync("git", ["rev-parse", "--git-dir"], { encoding: "utf8" }).trim());
  appendFileSync(join(gitDir, "owner-approvals.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), gate, what, words })}\n`);
}

/** The sentence a gate prints when it refuses for want of an owner approval. */
export const NO_APPROVAL = "no owner approval was typed at a terminal (an agent has no terminal, and there is no environment override)";
