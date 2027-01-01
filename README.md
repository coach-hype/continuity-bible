# Story Bibler: keep the same face in every AI picture.

**What this is:** a continuity bible for AI stories. One file says who each person is. Every prompt and picture is checked against that file. If the face drifts, the check fails and you redraw until it matches.
**Why it exists:** AI picture tools drift. A coat loses its hood. A phone faces the wrong way. The same person grows a new face between page 2 and page 3.
**How to use it:** paste one message into an AI coding assistant. It clones this repo, runs the helper, and walks you through the first character.
**Next step:** copy the message in [Start here](#start-here). The first win takes about ten minutes.

<picture>
  <source media="(max-width: 600px)" srcset="visual/show/hero-phone.webp">
  <img src="visual/hero.png" width="100%" alt="Coach Hype character turnaround lineup: front, three-quarter, side, and back on black — same face, same gold-trimmed robe, every angle locked.">
</picture>

**Free, open-source. Built for ADHD brains and long stories.** MIT license. Node 18 or newer. Mac, Linux, and Windows.

[![Start here](visual/button-start.svg)](#start-here)
[![Show me the code](visual/button-code.svg)](#for-developers)

**Credit:** previously named Continuity Bible, and before that Narrative Token SSOT. "Continuity bible" is still the trade's word for the living record a production keeps so a series does not drift. Why this product is called Story Bibler: [Naming](docs/3-reference/NAMING.md).

## See it work

The demo is a full loop, not a slideshow. Open [`examples/demo-earned/`](examples/demo-earned/) in the desktop viewer (`apps/viewer`). Press **1 Story → 2 Cast → 3 World → 4 Checks**. Coach Hype is the teaching lock. The empty angles and the broken file are intentional.

### 1. Lock the face once

Write the person in the registry. Attach a turnaround: front, three-quarter, side, back. Add expressions and hands. Scenes never type the name — they write `{{coach-hype}}`.

<img src="visual/show/coach-signature.webp" width="49%" alt="Coach Hype signature front: gold-trimmed robe, calm stance, locked face."> <img src="visual/show/lineup.webp" width="49%" alt="Full Coach Hype turnaround lineup plate: every angle on one sheet.">

<img src="visual/show/turnaround-orbit.webp" width="100%" alt="Coach Hype signature turnaround on black: front, three-quarter front, side, and back — same face, every angle.">

<img src="visual/show/expressions.webp" width="100%" alt="Coach Hype expression row: neutral, joy, anger, sadness, surprise, fear.">

<img src="visual/show/hands.webp" width="100%" alt="Coach Hype hands lock plate.">

### 2. Cast turns the lock into a dial

Press **2**. The Cast tab reads `spine.reference_pack` and shows each angle. Spin the dial. Filled angles prove the lock. Empty right-side three-quarters stay empty on purpose.

<img src="visual/show/4-cast.webp" width="100%" alt="Story Bibler viewer, Cast tab: Coach Hype turnaround dial with locked angles.">

<img src="visual/show/5-cast-empty-angle.webp" width="100%" alt="Cast dial on an empty three-quarter-right angle — the gap the Checks tab will name.">

### 3. Checks names the debt

Press **4**. Checks lists every empty angle still owed and every approved picture whose bytes no longer match. The gate and the window share one record.

<img src="visual/show/7-checks.webp" width="100%" alt="Story Bibler viewer, Checks tab listing empty turnaround angles still owed.">

### 4. Approve a plate — then break it

Press **1**, approve a locked plate. The viewer writes the sha256 into `pictures.json`. Change one byte of that file, or edit the scene live, or cut the scene file in half. Checks fails. Put the bytes back. Checks passes.

<img src="visual/show/1-story.webp" width="100%" alt="Story Bibler viewer: Coach Hype signature scene open, Approve ready.">

<img src="visual/show/3-approved.webp" width="100%" alt="Story Bibler viewer after Approve on a locked plate.">

<img src="visual/show/8-live-edit.webp" width="100%" alt="Live edit: scene title changed while the viewer watched; the window shows the new text.">

<img src="visual/show/9-broken-file.webp" width="100%" alt="Broken scene file: half the JSON deleted; the viewer keeps the last good frame and names the break.">

<img src="visual/show/check-pass-fail.webp" width="100%" alt="One picture changed. The check caught it: pass before the edit, fail after one byte changed in an approved picture.">

<details>
<summary><b>What the name checker prints</b></summary>

```text
$ node scripts/check.mjs
check: fail
  scene-02.md: typed name "June" — write {{june-okafor}} instead
```

When the registry and the scene agree, it prints `check: pass` and you paste the rendered prompt.

</details>

### 5. Same lock, more faces and rooms

Wardrobe changes. Identity does not. World lists the places the story walks into. The wireframe loft is the fourth-wall break.

<img src="visual/show/cast-glam.webp" width="100%" alt="Five locked fronts: Coach Hype, Aleksandr leather crop, Milo pack, Soren pack, Vesper pack.">

<img src="visual/show/cast-glam-looks.webp" width="100%" alt="More locked looks: Aleksandr sequin evening, Aleksandr pink sequin signature, Milo trench, Soren burgundy.">

<img src="visual/show/glam-leather-crop.webp" width="49%" alt="Aleksandr L02B leather crop look lock."> <img src="visual/show/glam-sequin-evening.webp" width="49%" alt="Aleksandr L06 sequin evening look lock.">

<img src="visual/show/look-contact.webp" width="100%" alt="Aleksandr L01 look contact sheet: front, three-quarter, side, and back.">

<img src="visual/show/glam-pack-anxious.webp" width="24%" alt="Milo pack front."> <img src="visual/show/glam-pack-dismissive.webp" width="24%" alt="Soren pack front."> <img src="visual/show/glam-pack-fearful.webp" width="24%" alt="Vesper pack front."> <img src="visual/show/glam-signature-sequin.webp" width="24%" alt="Aleksandr pink sequin signature.">

<img src="visual/show/6-world.webp" width="100%" alt="Story Bibler viewer, World tab listing earned places.">

<img src="visual/show/set-plates-contact.webp" width="100%" alt="Contact sheet of twelve earned music-video set plates E01 through E12.">

<img src="visual/show/set-plates-row.webp" width="100%" alt="Four standout set plates: courtyard, casino, Fifth Avenue, neon wireframe loft.">

<img src="visual/show/set-plate-wireframe.webp" width="49%" alt="E11 neon wireframe loft set plate."> <img src="visual/show/set-plate-casino.webp" width="49%" alt="E06 Mayfair casino set plate.">

<img src="visual/show/scene-fourth-wall.webp" width="100%" alt="Scene still: Aleksandr in the wireframe loft as miniature Manhattan orbits her hand.">

More gate diagrams: [the showcase](docs/SHOWCASE.md). Peacock media: [`visual/art/set-plates/`](visual/art/set-plates/), [`visual/art/turnarounds/`](visual/art/turnarounds/). Walk script: [`examples/demo-earned/README.md`](examples/demo-earned/README.md).

## How a story stays straight

<img src="visual/show/lineup-second.webp" width="100%" alt="Second character turnaround lineup from the same lock system — proof the method is not one face only.">

<img src="visual/show/6-world.webp" width="100%" alt="Story Bibler viewer, World tab: places from the story folder, kept live as files change.">

You can wander. You can stop. The facts wait in the registry, not in the chat.

<details>
<summary><b>The whole thing in one paragraph</b></summary>

You describe each character once and lock a turnaround: front, three-quarter, side, back, hands, expressions. Scenes use tokens like `{{june-okafor}}` instead of typing the name again. A render step turns tokens into the same look words every time. A check fails if you type a bare name, invent a look, or drop a locked trait. Picture tools stay plug-in: any browser chatbot works. Story Bibler owns the record and the gate, not the pixels. The viewer shows Story, Cast, World and Checks so you see the same facts the gate uses.

</details>

## Who wrecked your last character sheet?

It's page 14. The heroine's coat changed color twice, her phone faces the camera while she stares at the blank back, and nobody can find which prompt was "correct." So who was driving?

Everybody hits all six of these. This is about which one grabs the wheel.

<details>
<summary><b>The same thing in words</b></summary>

| Who has the wheel | What it does | What Story Bibler does |
|---|---|---|
| The Melting Mask | A new face every generate | One character card; on-model check against that card |
| The Lost Hood | Layers vanish between shots | Wardrobe continuity gate |
| The Backwards Phone | Screen faces the camera | Affordance check on the prompt and the picture |
| The Round Watch | A locked prop becomes the usual shape | Prop continuity + negative tokens |
| The Wig Swap | Hair color drifts | Canon tags on the registry entry |
| The Extra Hand | Anatomy and extras invent themselves | Fresh-render rule + second checker |

</details>

**You will forget this page exists.** A star is a bookmark: press **Star** at the top, and this waits in [your stars](https://github.com/stars) for the day the face drifts again.

<img src="visual/voice-line.svg" width="800" alt="A voice drawn in rainbow bars, settling to gold">

## Start here

Pick your assistant. Copy its message. Paste it in. That is your whole first step.

On your phone? This runs on a computer. Send yourself the link.

**Claude**

```text
Set up Story Bibler for me.
It is here: https://github.com/coach-hype/continuity-bible
Read AGENTS.md and docs/1-tutorials/START-HERE.md first.
Then run node scripts/new-character.mjs for me.
Ask me its questions one at a time.
When the registry exists, help me write scene-01.md with tokens and run node scripts/check.mjs then node scripts/render.mjs scene-01.md.
If you can't run programs or keep files, tell me and stop.
```

**Cursor / Codex / any coding agent**

```text
Set up Story Bibler for me.
It is here: https://github.com/coach-hype/continuity-bible
Read AGENTS.md and docs/1-tutorials/START-HERE.md first.
Then run node scripts/new-character.mjs for me.
Ask me its questions one at a time.
When the registry exists, help me write scene-01.md with tokens and run node scripts/check.mjs then node scripts/render.mjs scene-01.md.
If you can't run programs or keep files, tell me and stop.
```

<details>
<summary><b>No coding agent — do it by hand</b></summary>

1. Download the ZIP from [the project page](https://github.com/coach-hype/continuity-bible) (product name Story Bibler; GitHub folder still `continuity-bible` until the rename lands).
2. Open a terminal in that folder. Run `node --version` (need 18+).
3. `mkdir my-story && cd my-story`
4. `node ../scripts/new-character.mjs` and answer each question.
5. Write `scene-01.md` with `{{your-id}}` tokens. Examples are in [START-HERE](docs/1-tutorials/START-HERE.md).
6. `node ../scripts/check.mjs` then `node ../scripts/render.mjs scene-01.md`
7. Paste the picture-prompt lines into any image chatbot.

Full walkthrough: [Start here (about an hour)](docs/1-tutorials/START-HERE.md) · [Work from a browser chatbot](docs/2-how-to/HOW-TO-WORK-FROM-A-BROWSER-CHATBOT.md)

</details>

## Queer on purpose, built for everybody

We're queer, and we put the rainbow on the front door. It's a welcome mat. Wipe your feet and come in, whoever you are.

If your story has two boyfriends and a garden, the registry saves those exact words. A wife, three kids and a bass boat? Same. Married, single, trans, straight, a parent of four, or back in your mom's spare room at 41: you get the same tools, and you get to be the one who writes the characters.

You show up loud and uneven, and you still get a gate that does not shame you for stopping mid-scene.

None of the helpers ask your gender. Pronouns live on each character card, as tokens, so the story can hold whoever you put in it.

## Is it safe?

**It's yours.** The license is MIT: free to use, copy and change, as long as you keep the credits. The pictures have [their own terms](visual/LICENSE-ART.md).

This repo is public and structure-only. It holds schemas, checks, docs, and made-up demo stories. It never holds the owner's personal projects. `npm run verify` runs the publication gate and fails on home-folder paths and private words.

Skills your assistant may load live under `skills/`. The master skill is [story-bibler-toolkit](skills/story-bibler-toolkit/SKILL.md). The old name `continuity-bible` still points there so nothing breaks.

## What it's built on

A little record, kept up, beats a long prompt you can't hold. That's the idea here, and nothing depends on you remembering the coat color.

- A **continuity bible** is the living record film and TV keep so a series does not drift. Story Bibler automates that record for AI picture stories. ([Naming](docs/3-reference/NAMING.md))
- **One home for each fact.** Names, looks, and pronouns live in `character-registry.json`. Scenes point at them with tokens. ([SSOT](ssot/README.md))
- **Two masters.** Master 1 is your story. Master 2 is this framework. The framework never rewrites your plot. ([PRODUCT.md](PRODUCT.md))
- **Any vendor.** Rules name roles (maker, judge), not one company or model.

This is an adaptation of production continuity practice for AI art. It is not a studio product and not a picture generator.

## Who it is for

Adults making illustrated stories with AI who are tired of faces that morph. Built for ADHD brains first: one next step, no dead taps, nothing to hold only in your head. First public package under the Story Bibler name: 2026-12-31.

It is not therapy, and it is not for a crisis. If you are in danger or thinking about hurting yourself in the US, call or text 988.

## More from Coach Hype

Four other things from the same maker. Each one is separate. None of them is a part of Story Bibler, and you don't need any of them to use it.

<table>
  <tr>
    <td width="50%" valign="top"><a href="https://coachhype.com?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler"><img src="visual/more/coach-hype.webp" width="100%" alt="Coach Hype's site: a coach in a gold-trimmed black robe floats in a golden observatory"></a><br><b><a href="https://coachhype.com?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler">Coach Hype</a></b><br>ADHD coaching, a free four-minute readout, and a focus tool you keep.<br><sub>coachhype.com</sub></td>
    <td width="50%" valign="top"><a href="https://github.com/coach-hype/get-what-you-want?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler"><img src="visual/more/get-what-you-want.webp" width="100%" alt="Get What You Want: a daily voice check-in that keeps your place"></a><br><b><a href="https://github.com/coach-hype/get-what-you-want?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler">Get What You Want</a></b><br>A New Year's plan that talks back and keeps your exact words.<br><sub>free, on GitHub</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="https://rel8r.me?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler"><img src="visual/more/rel8r.webp" width="100%" alt="Rel8r's site: two dolls in a hot-pink convertible under a neon sign that says Triggered"></a><br><b><a href="https://rel8r.me?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler">Rel8r</a></b><br>Left on read at 2 AM? Find your pattern and get one clear move.<br><sub>rel8r.me</sub></td>
    <td width="50%" valign="top"><a href="https://sloppyxbaby.com?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler"><img src="visual/more/antidote-kit.webp" width="100%" alt="Antidote Kit's site: Stop pasting your rules into every chat"></a><br><b><a href="https://sloppyxbaby.com?utm_source=github&utm_medium=readme-more&utm_campaign=story-bibler">Antidote Kit</a></b><br>Your AI coder forgets your rules. This keeps them in the project.<br><sub>sloppyxbaby.com</sub></td>
  </tr>
</table>

## Made to be easy on your brain

**Come back three days late, and the registry is still there.** You can skip a scene. You can stop mid-prompt. The gate does not lecture you.

Nothing on this page moves. Every picture has its words written out for a screen reader.

We measure contrast where the viewer UI ships. [What we checked, and what we haven't](ACCESSIBILITY.md).

## Privacy

Your story files stay on your computer, in a folder you choose. This project sends them nowhere. The AI assistant and picture tool you pick will see what you paste, so check their own privacy pages. What we share here is the empty system: the schemas and the checks, never anyone's story.

## For developers

**The AI can forget. The registry cannot.** Lose the chat, open a new one, and the look words still come from one file.

![The AI can forget. The registry cannot. The picture below says the same thing.](visual/memory.svg)

| The AI forgets | The program | Read the code |
|---|---|---|
| Who the character is | One registry entry | [character-registry.json](./character-registry.json) |
| The look line | Token render | [scripts/render.mjs](./scripts/render.mjs) |
| A typed-out name | Check fails on purpose | [scripts/check.mjs](./scripts/check.mjs) |
| Wardrobe between shots | Continuity gates | [scripts/gates/](./scripts/gates/) |

<details>
<summary><b>The longer version, in the words of the trade</b></summary>

Story Bibler is a story-agnostic continuity framework. A character registry is the single source of truth for names, pronouns, looks and locked tags. Scenes reference characters through mustache tokens. Deterministic scripts render tokens, refuse bare names, and run affordance, wardrobe, prop and on-model gates. Art origin, panel contracts and progressive continuity schemas live here once; story repos pin copies by hash. An Open Design plugin and desktop viewer ship in-tree under `plugins/story-bibler` and `apps/viewer`. The CLI binary is `story-bibler`; `continuity-bible` remains an alias.

</details>

**Make it yours.** Fork it, change [character-registry.json](character-registry.json), and run `npm run verify`. Keep the credits on your copy.

Start with a picture: [before and after](docs/SHOWCASE.md), or [the decisions](docs/4-explanation/decisions/). Then [the one home for every value](ssot/README.md) and [PRODUCT.md](PRODUCT.md).

### Commands that matter

```bash
npm run verify          # every gate
npm run check           # name / token gate
npm run check:story     # story gates
node scripts/new-character.mjs
node scripts/render.mjs scene-01.md
```

## How this repo is built

We assume nobody knows anything, and we have no ego about it. We also hold a high bar. Both are on purpose.

- **Four plain rules.** Say what you assume. Keep it simple. Change only what you came to change. Set a goal you can check. The rules come from [Forrest Chang's repo](https://github.com/forrestchang/andrej-karpathy-skills), which is based on Andrej Karpathy's posts about where AI coders go wrong. Karpathy did not write them and has no link to this project.
- **Docs with one place for each page.** Tutorials, how-tos, reference and explanation live under `docs/`. [Docs map](docs/README.md).
- **Free to use.** The license is MIT, held by Coach Hype LLC, 2026. See [LICENSE](LICENSE). The pictures in `visual/` have their own terms: [visual/LICENSE-ART.md](visual/LICENSE-ART.md).
- **Checks you can run.** `npm run verify` is the gate. [CONTRIBUTING.md](CONTRIBUTING.md) has the commands to run them yourself.
- **One name.** Product and repo intent: Story Bibler. GitHub may still show `continuity-bible` until the owner renames it; the old address redirects. The CLI accepts both `story-bibler` and `continuity-bible`.

Want to help? Start with [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? Read [SECURITY.md](SECURITY.md). What changed lately is in [CHANGELOG.md](CHANGELOG.md).

<img src="visual/voice-line.svg" width="800" alt="A voice drawn in rainbow bars, settling to gold">

Still here? That's the hard part done. [Start here](#start-here), or press **Star** so you can find your way back.
