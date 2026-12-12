---
title: "Block F: the folio, and the proof behind each part"
doc_id: reference-block-f-folio
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/BLOCK-F-FOLIO.md
status: active
last_reviewed: 2026-12-12
canonical: true
what: "The Block F record: what the folio page shows, how it fails closed, and the test for each part."
why: "A calm page that hides a broken record is worse than no page. Each promise here has a test that can fail."
how: "Build the page with npm run folio, or serve it with node scripts/folio-server.mjs. Run node --test test/folio.test.mjs."
next: "If you add a state, a colour or a source folder, add its failing case to test/folio.test.mjs first."
---

# Block F: the folio, and the proof behind each part

The folio is one read-only page. It browses the example story's scenes and shots and shows each part's source. Three files make it:

- `scripts/folio.mjs` builds the page. `npm run folio` writes `folio/index.html`, which git ignores.
- `scripts/folio-entry.mjs` reads one source file's [provenance](../4-explanation/concepts/MADE-BY-RECORD.md) and checks a receipt.
- `scripts/folio-server.mjs` serves the page and `/api/entry` on 127.0.0.1, using `node:http` alone.

Every test named below is in `test/folio.test.mjs`.

## The done-when list

1. **Four states.** Every block, scene, shot list and picture carries exactly one label: `CANON`, `DERIVED — NOT CANON`, `PROPOSED — NOT CANON` or `EVIDENCE`. Test F1.
2. **Scenes and shots from checked records.** Scenes come from `loadStory`, which refuses a broken story. Shots come from the registry's shot-sheet surface, checked against its schema. Test F2 links every scene and shot both ways.
3. **Refuses on a broken input.** A spine problem, a broken story, or a sheet the schema rejects stops the build, and no page is written. Two F2 tests.
4. **The palette.** The style sheet uses `#F6F2EA`, `#EFE9DC`, `#1E1B18`, `#6A6358`, `#4A6B53` and `#D5CBB8`, and no other colour. Test F3.
5. **The split.** The browser columns are exactly `52.917%` and `47.083%`, with no gap. Test F3.
6. **Double frame.** A double border plus an outline set off from it. Test F3.
7. **Leader dots.** Fact rows are a label, a dotted rule and a value. Test F3.
8. **Pictures keep their shape.** Each `<img>` carries the width and height read from the file's own header. CSS sets `height: auto`, with no `object-fit` and no `aspect-ratio`. Test F3 checks each picture against its file.
9. **No network fonts, no 16:9 crop, no pop animation.** No Google Fonts, `@import`, `@font-face` or `url()`. No `16/9`, no `object-fit: cover`, no `1.35s`, no keyframes and no transition. Test F4.
10. **WCAG AA contrast, computed.** Each rule that sets a text colour also sets its background. The test works out each ratio from the hex values and needs 4.5:1. The lowest pair is `#6A6358` on `#EFE9DC`, at 4.91:1. The focus ring is 3:1 or better on both backgrounds. A control shows the check can fail. Test F4.
11. **Reduced motion.** Smooth scrolling runs only under `prefers-reduced-motion: no-preference`. Under `reduce` it is off, and so are animation and transition. Test F4.
12. **Keyboard.** A skip link comes first. Every scene and shot is a focus target. Links are plain `<a href>`. No tab order is forced, and the focus ring is never hidden. Tests F2 and F4.
13. **`/api/entry` answers `{sourcePath, sha256, generatedAt}`.** It reads the file at request time and sends `cache-control: no-store`. Test F5.
14. **Fails closed.** A missing file gives 404. A bad path gives 400: empty, absolute, a backslash, an escape, a dot part, or outside the source folders. A climb out with `..` gives 400. A link that leads out of the repo gives 403. A digest the caller holds that no longer matches gives 409. A file that changes while it is read gives 409. After a file changes or goes, the old answer is never served. Test F5.
15. **Receipt panel with no script.** The panel shows the receipt's three fields and says whether it holds. It is tested with valid, malformed, incomplete, altered and refused receipts. It is also tested with a receipt that held until its file changed. Test F6.
16. **Spine output only, and removable.** The folio imports only spine modules. Nothing in `core/`, `gates/`, `scripts/` or the hooks reads it, and verify does not run it. In a temp copy of the repo, deleting the built page, the server and the provenance reader leaves every gate verdict the same. Two F7 tests.

## Notes

- The page was built from the spec alone. No earlier page, style sheet or server was copied.
- The example story's pictures are 16 by 16 placeholders. The page shows them at that shape, as the spec asks.
- The receipt panel shows a short form of each digest so the page stays readable. The check uses the full digest.
