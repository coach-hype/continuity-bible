/**
 * What this is: a tiny probe that every node process in a traced verify run loads first. It writes down which script ran as the program, with its arguments and exit code.
 * Why it exists: a file name in the verify text is not proof that the check ran. G09 and G35 need a record of what actually executed.
 * How to use it: nothing calls it by hand. verify-continuity.mjs loads it through NODE_OPTIONS=--import while it replays npm run verify.
 * Next step: if a check shows as not run, find the verify step that should start it and make that step run it.
 */
import fs from "node:fs";

const file = process.env.CONTINUITY_EXEC_TRACE;
const main = process.argv[1];
// node --check only parses a file, and node --test runs tests. Neither runs a check, so neither is recorded.
const notARun = process.execArgv.some((arg) => arg === "--check" || arg === "-c" || arg === "--test" || arg.startsWith("--test="));
if (file && main && !notARun) {
  process.on("exit", (code) => {
    try {
      fs.appendFileSync(file, `${JSON.stringify({ main, args: process.argv.slice(2), code })}\n`);
    } catch {
      // A probe that cannot write leaves no record, so the gate reads the check as not run. It fails closed.
    }
  });
}
