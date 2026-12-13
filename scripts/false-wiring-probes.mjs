/**
 * What this is: the shared false-wiring probes for G09 and G35. Each one plants a harmless check and names it somewhere that is not a run.
 * Why it exists: a gate that read verify as text could be bought green by a file name in a comment. These probes prove a name alone never passes.
 * How to use it: import { PROBE, FALSE_WIRING, wireForReal, disableRealWiring } into a test or the mutation matrix, and apply one to a temp copy of the repo.
 * Next step: if the runner learns a new kind of wiring, add the matching false case here so both gates are probed against it.
 */
import fs from "node:fs";
import path from "node:path";

/** The planted check. It does nothing harmful: it prints one line and exits 0. */
export const PROBE = "scripts/check-false-wiring-probe.mjs";
const PROBE_NAME = path.basename(PROBE);
const CALLER = "scripts/check.mjs";

const PROBE_SOURCE = `/**
 * What this is: a harmless probe check planted by the false-wiring probes.
 * Why it exists: G09 and G35 must fail while nothing runs it, and pass once verify runs it.
 * How to use it: nothing; the probes write it into a temp copy of the repo and delete the copy.
 * Next step: none.
 */
export const probeValue = 1;
console.log("check-false-wiring-probe: ran");
`;

function read(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), "utf8");
}
function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}
/** Put lines into check.mjs right after its imports, where they load on every run. */
function afterImports(dir, lines) {
  const text = read(dir, CALLER);
  const at = text.lastIndexOf("\nimport ");
  const end = text.indexOf("\n", at + 1);
  write(dir, CALLER, `${text.slice(0, end + 1)}${lines.join("\n")}\n${text.slice(end + 1)}`);
}
function plant(dir) {
  write(dir, PROBE, PROBE_SOURCE);
}

const INVOKE = `probeSpawn(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), "${PROBE_NAME}")], { stdio: "inherit" });`;
const IMPORT_SPAWN = `import { spawnSync as probeSpawn } from "node:child_process";`;

/** Places a check's name can sit without the check ever running. Each leaves the probe otherwise unwired. */
export const FALSE_WIRING = [
  { name: "line comment", apply: (dir) => { plant(dir); afterImports(dir, [`// node scripts/${PROBE_NAME}`]); } },
  { name: "block comment", apply: (dir) => { plant(dir); afterImports(dir, [`/* node scripts/${PROBE_NAME} */`]); } },
  {
    name: "string and template literal",
    apply: (dir) => { plant(dir); afterImports(dir, [`const probeName = "scripts/${PROBE_NAME}";`, `const probeLine = \`node \${probeName} ${PROBE_NAME}\`;`, "void probeLine;"]); },
  },
  {
    name: "unrelated test",
    apply: (dir) => {
      plant(dir);
      write(dir, "test/false-wiring-probe.test.mjs", [
        `import { test } from "node:test";`,
        `import { spawnSync } from "node:child_process";`,
        `test("runs the probe from a test only", () => { spawnSync(process.execPath, ["scripts/${PROBE_NAME}"]); });`,
        "",
      ].join("\n"));
    },
  },
  { name: "unused import", apply: (dir) => { plant(dir); afterImports(dir, [`import { probeValue } from "./${PROBE_NAME}";`]); } },
  {
    name: "unreachable invocation",
    apply: (dir) => { plant(dir); afterImports(dir, [IMPORT_SPAWN, `function neverCalled() { ${INVOKE} }`, "void neverCalled;"]); },
  },
  {
    // A test step spelled so it does not look like one. The replay then runs the test, and the test runs the probe.
    name: "test step disguised by an env prefix",
    apply: (dir) => {
      FALSE_WIRING_TEST.apply(dir);
      const file = path.join(dir, "package.json");
      const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
      pkg.scripts.verify = pkg.scripts.verify.replace("node --test --test-concurrency=1", "env CI=1 node --test test/false-wiring-probe.test.mjs");
      fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
    },
  },
];
const FALSE_WIRING_TEST = FALSE_WIRING.find((row) => row.name === "unrelated test");

/** A gate helper that is not a check-*.mjs file. G35 counts it when a verify step calls one of its functions. */
export const HELPER = "scripts/gates/false-wiring-helper.mjs";
const HELPER_SOURCE = `/**
 * What this is: a harmless gate helper planted by the false-wiring probes.
 * Why it exists: G35 must fail while nothing calls it, even though its own body calls a function when it loads.
 * How to use it: nothing; the probes write it into a temp copy of the repo and delete the copy.
 * Next step: none.
 */
function prepare() { return 1; }
export const ready = prepare();
export function useHelper() { return ready + 1; }
`;
const plantHelper = (dir) => write(dir, HELPER, HELPER_SOURCE);
const HELPER_IMPORT = `import { useHelper as probeUseHelper, ready as probeReady } from "./gates/false-wiring-helper.mjs";`;
const HELPER_CALL = "probeUseHelper();";

/** Places a helper can sit without anything using it. Loading it runs its body, and its body calls its own function. */
export const HELPER_FALSE_WIRING = [
  { name: "helper loaded by an unused import, its body calling its own function", apply: (dir) => { plantHelper(dir); afterImports(dir, [HELPER_IMPORT, "void probeReady;"]); } },
];

/** The real thing: check.mjs calls the helper's function on every verify run. */
export function wireHelperForReal(dir) {
  plantHelper(dir);
  afterImports(dir, [HELPER_IMPORT, HELPER_CALL]);
}
/** Turn the helper call off and keep every word of it. */
export function disableHelperWiring(dir) {
  write(dir, CALLER, read(dir, CALLER).replace(`\n${HELPER_CALL}`, `\nif (process.env.CONTINUITY_PROBE_NEVER_SET === "on") ${HELPER_CALL}`));
}
/** Turn the helper call back on. */
export function restoreHelperWiring(dir) {
  write(dir, CALLER, read(dir, CALLER).replace(`\nif (process.env.CONTINUITY_PROBE_NEVER_SET === "on") ${HELPER_CALL}`, `\n${HELPER_CALL}`));
}

/** The real thing: check.mjs runs the probe as a program on every verify run. */
export function wireForReal(dir) {
  plant(dir);
  afterImports(dir, [IMPORT_SPAWN, INVOKE]);
}

/** Turn the real call off and keep every word of it: the name stays in check.mjs, but the branch never runs. */
export function disableRealWiring(dir) {
  write(dir, CALLER, read(dir, CALLER).replace(INVOKE, `if (process.env.CONTINUITY_PROBE_NEVER_SET === "on") ${INVOKE}`));
}

/** Turn the real call back on. */
export function restoreRealWiring(dir) {
  write(dir, CALLER, read(dir, CALLER).replace(`if (process.env.CONTINUITY_PROBE_NEVER_SET === "on") ${INVOKE}`, INVOKE));
}
