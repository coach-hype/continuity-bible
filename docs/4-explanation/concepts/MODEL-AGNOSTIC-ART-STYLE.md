---
title: Model-agnostic art style
doc_id: concept-model-agnostic-art-style
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/concepts/MODEL-AGNOSTIC-ART-STYLE.md
status: active
last_reviewed: 2026-11-06
canonical: true
---

# Model-agnostic art style

*Also called:* style transfer invariant, universal prompt architecture, generator independence, model portability, cross-model visual fidelity

**What it is:** A way to describe an art style. Any image tool can then make the exact same look.

**Why it matters:** Generative tools change fast. So lock the style to physical facts, not to one vendor. Then you never lose your visual world.

**The rule here:** The recipe belongs to you. The image tool is only the stove. If the recipe is exact, any stove bakes the same bread.

**How to use it:** Let the creator choose one approved style frame, describe the look in physical terms, separate style from identity and scene references, then check every new picture against the lock.

## The creator chooses the look

The framework does not choose between photorealism, painterly work, animation, collage, or any other visual language. The creator chooses an approved style frame and names what must stay stable. The framework turns that choice into a portable record:

```json
{
  "style_anchor": "assets/style/approved-frame.png",
  "style_positive": "photorealistic cinematic light, natural skin texture, real cloth weave",
  "style_negative": "painterly brush strokes, watercolor, oil paint, cel shading, plastic skin",
  "style_checks": ["medium", "light", "materials", "complexion", "depth"]
}
```

The picture is evidence of the chosen look. The words make the choice portable. The checks make drift visible. A story may use a different lock, but every story has one active lock at a time.

**Next step:** Read the reference standard in `docs/3-reference/MODEL-AGNOSTIC-ART-STYLE-TRANSFER-SSOT.md`.

## The stove and the recipe

When you bake bread, you do not write a recipe for one brand of oven. You write down the exact flour, water, yeast, salt, proofing time, and baking heat. A gas stove can then bake the loaf. So can an electric oven. So can a wood hearth. All three bake the same loaf when the recipe is exact.

Early artificial intelligence art did the opposite. Teams tuned prompts to the quirks of one tool. That model changed or shut down. Then the entire visual look broke.

The style locks the recipe in plain physical facts. Here are four of them:

1. **Medium and finish:** Photographic, painted, drawn, collaged, or another chosen finish. Name it once and keep it stable.
2. **Light and room:** The warmth of the lamp, the dark shadows, and the blur of the room.
3. **Real stuff you can touch:** Heavy wool weave, soft cashmere knit, aged patinated leather, and clear glass.
4. **People and framing:** State the camera distance, depth of field, and the spatial relation between people.
5. **Banned drift:** Name the nearby looks that are not allowed, such as painterly brushwork, flat cel shading, or plastic skin when the chosen lock is photographic.

## How it connects

This idea builds on [two masters](TWO-MASTERS.md). The general art machine lives here in the framework. Each book applies it with its own cast. A [golden set](GOLDEN-SET.md) gives the visual targets. Those targets prove a new generator matches the old one. An [on-model check](ON-MODEL-CHECK.md) checks that facial bones and skin tones stay true across shots. A [second checker](SECOND-CHECKER.md) uses a separate tool. One example is Jev System One. That tool inspects the render objectively. The style record is the one home for the creator's choice; adapters for any picture tool read it but never redefine it.

## The no-memory handoff

Someone with no memory can open the style record and act because it names four things: the chosen frame, the physical look, the forbidden drift, and the next check. The prompt compiler reads the record. The maker receives the positive and negative vocabulary. The judge checks the same fields. A failed picture stays in the ledger and gets a [fresh render](FRESH-RENDER-NOT-A-PATCH.md); it does not silently become the new style anchor.

**Source:** Levinson, S. C. (2003), *Space in Language and Cognition: Explorations in Cognitive Diversity*, Cambridge University Press. Also the IEEE Standard for Learning Object Metadata (IEEE 1484.12.1-2020). It covers portable content definitions.

All terms: [concept index](../../3-reference/CONCEPT-INDEX.md).

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "DefinedTerm",
  "name": "Model-agnostic art style",
  "alternateName": [
    "style transfer invariant",
    "universal prompt architecture",
    "generator independence",
    "model portability",
    "cross-model visual fidelity"
  ],
  "description": "A way to describe an art style so any image generator can make the exact same look.",
  "inDefinedTermSet": {
    "@type": "DefinedTermSet",
    "name": "Continuity bible concepts"
  }
}
</script>
