---
title: How to check spatial shots
doc_id: how-to-check-spatial-shots
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-CHECK-SPATIAL-SHOTS.md
last_reviewed: 2026-12-15
canonical: true
status: active
what: Check where people and things are in each shot.
why: A view can hide a chair while the action still makes sense.
how: Add a spatial scene to the shot sheet, then run the carry check.
next: Run node --test test/shot-spatial.test.mjs.
---

# How to check spatial shots

Start with the scene in `examples/continuity/spatial-scene.json`.
The shape is in `schemas/shot-spatial.v1.schema.json`.

## Set the scene

Give each person and thing a point on the floor. Use metres.
Mark fixed things as fixed. Name the two people on the line of action.
Pick the side of the line used for the usual view.

## Set each shot

A sheet with spatial data uses `schemas/shot-sheet.v2.schema.json`. A sheet without it still uses v1.

List shots in the same order as the shot sheet. Use the same shot ids.
Set the camera point and the point it looks toward.
For a point of view, name the person and say why the view crosses the line.
The next shot must return to the usual side.

Set the action and what the viewer should see. Use `requires` for facts
that must be true first. Use `during` for changes seen in this shot.
Use `effects` for changes that carry into the next shot.

For each link, name the two things and how they relate.
Mark what the camera can see. A required link must be visible.
A hidden link can carry forward without being shown.

## Check the picture

Use the same shot record for the prompt and the check.
A separate reader must inspect the file. Save its answer with the file hash
and the scene hash. A hash is a short code made from the file contents.
A missing or unclear answer cannot pass.

The floor points help check the plan. They cannot prove what a picture shows.
Use the Inspector port to check the actual image.
