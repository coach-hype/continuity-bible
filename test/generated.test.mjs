/**
 * What this is: the tests for the generated-file gate. It builds a tiny repo, edits its generated page, and shows the gate catch it.
 * Why it exists: the gate is only worth having if a hand edit really fails and a rebuild really passes. This proves both.
 * How to use it: node --test test/generated.test.mjs (also part of npm run verify).
 * Next step: when a new kind of generated file arrives, add the case that shows its failure first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkGenerated, stableText } from "../scripts/check-generated.mjs";

/** A small repo: a source file, a writer, and the page the writer writes. */
function fixture({ stamp = "fixed" } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "generated-"));
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts", "gen.mjs"), `
import fs from "node:fs";
const source = fs.readFileSync("docs/SOURCE.md", "utf8").trim();
fs.writeFileSync("docs/OUT.md", "# Built\\n\\n" + source + "\\n\\nBuilt: ${stamp}\\n");
`);
  fs.writeFileSync(path.join(root, "docs", "SOURCE.md"), "hello");
  const config = {
    schema: "continuity/generated@1",
    entries: [{ path: "docs/OUT.md", command: "node scripts/gen.mjs", volatile: [] }],
    excluded: [{ path: "docs/OTHER.md", command: "node scripts/other.mjs", reason: "it writes the time it was built" }],
  };
  fs.writeFileSync(path.join(root, "scripts", "generated.config.json"), JSON.stringify(config));
  // Build once, so the page on disk is what the writer writes.
  checkGenerated({ root, config, resolve: true });
  return { root, config };
}

test("a generated file that equals its build passes", () => {
  const { root, config } = fixture();
  const result = checkGenerated({ root, config });
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.match(result.lines.join(" "), /CURRENT/);
});

test("a hand edit fails, and the working copy is left exactly as it was", () => {
  const { root, config } = fixture();
  const file = path.join(root, "docs", "OUT.md");
  const handEdit = "# Built\n\nedited by hand\n";
  fs.writeFileSync(file, handEdit);
  const result = checkGenerated({ root, config });
  assert.equal(result.ok, false);
  assert.match(result.problems.join(" "), /STALE.*docs\/OUT\.md.*sha256/s);
  assert.equal(fs.readFileSync(file, "utf8"), handEdit, "--check must not leave a rewrite behind");
});

test("--resolve-merge rebuilds and keeps the new bytes", () => {
  const { root, config } = fixture();
  const file = path.join(root, "docs", "OUT.md");
  fs.writeFileSync(file, "# Built\n\nedited by hand\n");
  const result = checkGenerated({ root, config, resolve: true });
  assert.equal(result.ok, true);
  assert.match(result.lines.join(" "), /REBUILT/);
  assert.equal(fs.readFileSync(file, "utf8").includes("hello"), true);
  assert.deepEqual(checkGenerated({ root, config }).problems, [], "after a rebuild the file passes");
});

test("a listed file that is missing fails, naming the command that writes it", () => {
  const { root, config } = fixture();
  fs.rmSync(path.join(root, "docs", "OUT.md"));
  const result = checkGenerated({ root, config });
  assert.equal(result.ok, false);
  assert.match(result.problems.join(" "), /not here.*node scripts\/gen\.mjs/s);
});

test("a command that fails fails the gate, and names the command", () => {
  const { root, config } = fixture();
  const broken = { ...config, entries: [{ path: "docs/OUT.md", command: "node scripts/nope.mjs", volatile: [] }] };
  const result = checkGenerated({ root, config: broken });
  assert.equal(result.ok, false);
  assert.match(result.problems.join(" "), /nope\.mjs.*failed/s);
});

test("a declared volatile part does not count as a change", () => {
  const { root } = fixture({ stamp: "2026-01-01T00:00:00.000Z" });
  const config = {
    schema: "continuity/generated@1",
    entries: [{ path: "docs/OUT.md", command: "node scripts/gen.mjs", volatile: ["Built: [^\\n]*"] }],
  };
  fs.writeFileSync(path.join(root, "docs", "OUT.md"), "# Built\n\nhello\n\nBuilt: a different day\n");
  assert.equal(checkGenerated({ root, config }).ok, true);
});

test("an excluded file is printed with its reason, so the gap is never silent", () => {
  const { root, config } = fixture();
  const result = checkGenerated({ root, config });
  assert.match(result.excluded.join(" "), /EXCLUDED.*docs\/OTHER\.md.*writes the time it was built/s);
});

test("stableText drops every declared volatile part", () => {
  assert.equal(stableText(Buffer.from("a\nBuilt: 1\nb\n"), ["Built: [^\\n]*"]), "a\n<volatile>\nb\n");
});
