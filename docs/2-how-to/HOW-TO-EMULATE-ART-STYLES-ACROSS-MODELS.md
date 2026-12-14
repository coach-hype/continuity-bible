---
title: "How to emulate art styles across models"
doc_id: how-to-emulate-art-styles-across-models
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-EMULATE-ART-STYLES-ACROSS-MODELS.md
status: active
last_reviewed: 2026-11-18
canonical: true
---

# How to Emulate Art Styles Across Models

**What this is:** A five-step guide to match an art style on any new picture tool.

**Why it exists:** New picture tools come out each month. This guide keeps your book's look the same when you move.

**How to use it:** Choose one style frame and up to two identity frames. Describe the look with physical facts. Name forbidden drift. Run the check. Save the result.

**Next step:** Read the rules in `docs/3-reference/MODEL-AGNOSTIC-ART-STYLE-TRANSFER-SSOT.md`.

---

## Step 1: Select the Style and Identity Anchors

Do not feed a pile of random pictures to a new tool. Pick clean, approved pictures and give each one a job.

1. **Style frame:** the one picture that sets medium, finish, light, texture and depth. This is the story-wide lock.
2. **Identity frame A:** one face-and-hair reference for Lead A.
3. **Identity frame B:** one face-and-hair reference for Lead B.
4. **Scene frame, when needed:** a location or wardrobe reference. It may change from scene to scene and must not replace the style frame.

*Rule:* never let a scene frame silently become a style frame.

---

## Step 2: Write the Vocabulary Lock

Write the chosen look and its nearby failure modes before you run a new tool:

1. Name the medium and finish in plain physical terms: camera realism, surface texture, edge behavior, depth of field and color grade.
2. Add the drift words to the negative list. For a photographic lock this may include `painterly`, `watercolor`, `oil painting`, `brush strokes`, `cel shading`, `flat illustration` and `plastic skin`.
3. Do not add a generic style name that conflicts with the chosen frame. The lock is the record, not the taste of the adapter.

---

## Step 3: Enforce the Spatial Magnet and Laterality Constraints

Most tools park two people a step apart. Break that habit.

1. **Mandate Head Tilt:** write `"both subjects lean in close to each other, their heads tilted slightly toward one another in the upper third of the vertical frame"`.
2. **Mandate Tactile Contact:** write `"their hands meet in the lower foreground, knuckles lightly brushing across the aged leather handle"`.
3. **Enforce Laterality Overrides:** say what must not be there. If an anchor shows a watch on the wrong wrist, write: `"Lead A's right wrist is completely bare (no watch, bare wrist, white linen shirt cuff exposed)"`.

Obey [intrinsic anatomical laterality](../3-reference/INTRINSIC-VS-SCREEN-SPACE-LATERALITY.md).

---

## Step 4: Run the Jev 5-Point Quality Gate (Maintainer / Legacy)

This is a maintainer-only legacy JEV tool. It is separate from the supported provider-neutral relator image-check workflow. Product repos should use their pinned `image-check-contract.v1` evaluator and choose a provider or human review there.

Do not let the tool grade its own work ([Second checker](../4-explanation/concepts/SECOND-CHECKER.md)). Run the check through Jev System One:

```bash
node scripts/jev-art-eval.mjs --panel path/to/sample.png
```

Each point passes or fails on its own:

- **Q1 (Edges):** soft painted edges pass. Hard black ink fails.
- **Q2 (Proximity):** the pair lean in. A stiff gap fails.
- **Q3 (Materiality):** you can see the cloth weave. A flat fill fails.
- **Q4 (Laterality):** props sit on the right wrist.
- **Q5 (Biometrics):** face, hair and skin tone match the anchor cards.

---

## Step 5: Dial Physical Materiality Tokens

If the output looks too smooth or too digital:

1. Name the cloth. Use `"tactile heavy wool herringbone overcoat"`, `"soft ribbed cashmere knit"` or `"aged patinated full-grain leather"`.
2. Name the light. Use `"warm chiaroscuro window lighting, shallow depth of field, glittering ambient bokeh discs"`.
3. Save the prompt as the recipe for that scene. Any tool that runs the recipe gives you a panel on model.
