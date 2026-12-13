/**
 * What this is: a tiny probe that every node process in a traced verify run loads first. It writes down which script ran as the program, with its arguments and exit code.
 * Why it exists: a file name in the verify text is not proof that the check ran. G09 and G35 need a record of what actually executed.
 * How to use it: nothing calls it by hand. verify-continuity.mjs loads it through NODE_OPTIONS=--import while it replays npm run verify.
 * Next step: if a check shows as not run, find the verify step that should start it and make that step run it.
 */
import fs from "node:fs";

const file = process.env.CONTINUITY_EXEC_TRACE;
const main = process.argv[1];
// The mark a test process leaves in its environment. Every process a test starts inherits it, however the verify
// step was spelled, so a check that only a test runs is never recorded as a run.
const IN_TEST = "CONTINUITY_EXEC_IN_TEST";
// node --test runs each test file in a child process with a fresh environment. That child has no --test flag, but
// node gives it its --test-* options (such as --test-isolation). Any --test flag marks a test process. A plain node
// process a test starts has none, so it is caught by the inherited mark instead.
const isTestRunner = process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test=") || arg.startsWith("--test-"));
// Node itself marks every test file process with NODE_TEST_CONTEXT, and a process a test starts inherits it.
// That mark survives where the one above does not: some Node versions give a test file a fresh environment,
// so the runner's own mark never reaches the test or anything the test spawns. NODE_TEST_CONTEXT counts only inside
// the gate's replay, which clears it first: other users of this probe may themselves be running inside a test.
const inTestContext = Boolean(process.env.CONTINUITY_EXEC_REPLAY && process.env.NODE_TEST_CONTEXT) || /\.test\.[cm]?js$/.test(main || "");
if (isTestRunner || inTestContext) process.env[IN_TEST] = "1";
// node --check only parses a file, and node --test runs tests. Neither runs a check, so neither is recorded.
const notARun = isTestRunner || inTestContext || process.env[IN_TEST] === "1" || process.execArgv.some((arg) => arg === "--check" || arg === "-c");
if (file && (main || notARun)) {
  process.on("exit", (code) => {
    try {
      // An excluded process is still written down by pid, so the gate also drops its coverage file.
      const row = notARun ? { pid: process.pid, excluded: true } : { pid: process.pid, main, args: process.argv.slice(2), code };
      fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
    } catch {
      // A probe that cannot write leaves no record, so the gate reads the check as not run. It fails closed.
    }
  });
}
