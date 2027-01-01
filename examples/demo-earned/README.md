# Earned demo story — how Story Bibler works

**What this is:** a live demo folder that runs the full continuity loop in the desktop viewer.
**Why it exists:** so you can see lock → dial → debt → approve → break → restore, with real plates.
**How to use it:** from `apps/viewer`, run `npx electron . /absolute/path/to/examples/demo-earned`. Use a **copy** if you run `tools/shots.mjs` (it mutates the scene file, then puts it back).
**Next step:** press **1 Story → 2 Cast → 3 World → 4 Checks** and do the beats below in order.

## The loop (do this once)

1. **Story (1)** — Edition opens on Coach Hype’s signature. Read the tokenized line (`{{coach-hype}}`). Press Approve. The viewer writes a sha256 into `story/pictures.json`.
2. **Cast (2)** — Dial through front / three-quarter / side / back. Filled angles are the lock. Keep going until you hit an empty three-quarter-right. That gap is intentional.
3. **World (3)** — Open a place (courtyard, casino, wireframe loft). Places are locked before anyone walks in.
4. **Checks (4)** — Read the debt list: empty angles still owed. This is the same record the gate uses.
5. **Break it** — With the story open, change one byte of an approved picture under `story/art/`, or cut `story/viewer-scenes.json` in half. Return to Checks. It fails. Put the bytes back. It passes.

That fail is the product. Pretty plates without a fail are only a mood board.

## What each file is doing

| File | Job in the loop |
| :--- | :--- |
| `story/registry.json` | One entry per person. Coach Hype carries `spine.reference_pack` (turnaround, expressions, hands). |
| `story/viewer-scenes.json` | Scene text with tokens. Named `viewer-scenes` so the engine story schema is not confused with this demo. |
| `story/pictures.json` | Approved picture hashes. A byte change breaks Checks. |
| `story/setting.json` | Place and light facts the World tab reads. |
| `story/places/e01.json` … `e12.json` | Twelve set plates. |
| `story/editions/main.json` | Walk order: Coach → glam cast → empty sets → fourth-wall loft. |
| `story.layout.json` | Points the viewer at the files above. |

## Edition order

`coach-signature` → `coach-orbit` → Aleksandr / Milo / Soren / Vesper fronts → courtyard / casino / wireframe → `fourth-wall-scene`.

## Media

Compressed from Coach Hype turnaround masters, Dropbox Muse earned `05_Media` (E plates + L looks), and blister pack fronts. Masters stay out of git. Public peacock copies live under [`visual/show/`](../../visual/show/) and [`visual/art/`](../../visual/art/).

## Regenerate viewer shots

```bash
cp -R examples/demo-earned /tmp/demo-earned-shot
cd apps/viewer && npx electron tools/shots.mjs /tmp/demo-earned-shot /tmp/demo-earned-out
```

The tool reads `story.layout.json` for the scenes file path, mutates a copy, and restores it. Copy the PNGs you want into `visual/show/viewer-shots/`, then compress to webp for the README.
