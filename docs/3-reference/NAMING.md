---
title: Naming, availability and the parked domain decision
doc_id: ref-naming
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/NAMING.md
status: active
last_reviewed: 2027-01-01
canonical: true
what: The record of the project name, what was rejected, and the parked domain.
why: A name choice made in a chat dies with the chat, so nobody can check it later.
how: Read the decision and the do-not-redo list before you propose a name.
next: Read "Parked: the domain" before you register continuitybible.com.
---

# Naming, availability and the parked domain decision

**What this is:** the record of what this project is called and why. It lists what was rejected and what is still free. It says what to do about a domain if that day ever comes. It exists so nobody re-runs the research.

**Why it lives here:** a name decision made in a chat dies with the chat. In the repo it survives. It sits at a predictable path. So it outlasts sessions, context loss and new agents.

**How to use it:** read the decision. Then read the "do not redo" list. If you are about to propose a name, check the rejected list first.

**One next step:** if the project ever needs a web site, read "Parked: the domain" first. That part was written for the old name.

---

## The decision

- **Repository and product name: Story Bibler.** Chosen 2026-12-31. The reasons for one name and one repo are in [ADR-033](../4-explanation/decisions/ADR-033-one-repo-one-name-story-bibler.md).
- **Before that:** Continuity Bible, from 2026-10-23, and Narrative Token [SSOT](../4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md).
- **GitHub:** `coach-hype/story-bibler` (renamed 2027-01-01 from `coach-hype/continuity-bible`; the old address redirects).
- **Checked 2026-12-30:** the US trademark list has no "storybibler". No GitHub project has the name. The npm name was free. This is not legal advice. I did not check state or foreign lists.
- **Why not "Story Bible":** it is an everyday term, and other writing tools already use it.

The rest of this page is about the name we chose in October. We still use "continuity bible" as a search term. It is the trade's word for the record itself.

## Why we still use the term "continuity bible"

"Continuity bible" is the *existing trade term* for the artifact this project automates. That artifact is the living document a production keeps. It stops a series from drifting out of its own facts.

- **Film.** The script supervisor builds it at breakdown: props, wardrobe state, story day, per scene. ([filmandpen.com](https://filmandpen.com/behind-the-scenes/script-supervisor-film-continuity-guide))
- **Episodic television.** The script coordinator maintains "a comprehensive continuity bible, which tracks all established show facts across episodes and seasons." ([climbtheladder.com](https://climbtheladder.com/what-is-a-script-coordinator-in-tv-production/))
- **Vertical drama.** "The continuity bible is the document that prevents drift. Not by imposing creative restrictions but by making the established facts of the series' universe accessible at the moment any production decision is made." ([axisaistudios.com](https://www.axisaistudios.com/blog/how-to-build-a-vertical-drama-continuity-bible-tracking-70-episodes-without-drift))
- **Comics.** A publisher's shared universe "tangentially linked by a continuity bible, which it calls the Platinum Macroverse." ([tcj.com](https://www.tcj.com/scott-rosenbergs-platinum-pipeline-to-hollywood/))

The name explains the product to anyone inside narrative production. Outside it, the name needs no explanation. It also picks up search demand that is already there. It does not fight for a word nobody looks for.

## The trade-off, stated plainly

Descriptive names cannot be owned. A trademark office would call "continuity bible" merely descriptive for this kind of software. So it is a **category name, not a moat**. Use it freely. Do not expect to shut others out of it. If a moat is ever wanted, a coined mark sits on top later. "Continuity Bible" would be the thing. An invented word would be the company.

## Availability, as measured

Method: RDAP against the authoritative `.com` registry (`rdap.verisign.com`), 2026-10-23. We did not use DNS. A DNS-only check wrongly reported `threadline.io` as free. That domain is registered and parked.

**Unregistered on 2026-10-23:**

```
continuitybible.com      panelcanon.com
canonfile.com            narrativecanon.com
canontracker.com         canonregistry.com
seriescanon.com          continuityregistry.com
narrativeledger.com
```

**Registered (do not waste time re-checking):**

```
canonledger  continuityledger  storyledger  storyregistry  narrativecontinuity
canonkeeper  storycanon        continuityengine  canonengine  storyengine
narrativeengine  storyspine    storyweft    canonbible    canonindex
narrativeindex  storythread    canonthread  continuitysupervisor
scriptsupervisor  continuitydesk  canondesk  canonhouse  continuityrecord
continuitytracker  storycontinuity  canonvault  throughline.*  threadline.*
```

## Rejected names, with reasons — do not re-propose

| Name | Why it is out |
|---|---|
| **Throughline** | US trademark **Reg. 6604863**, owner **National Public Radio, Inc.**, registered 2022-01-04. Also NPR's Peabody-winning podcast, plus a consultancy at throughlinegroup.com. Every domain taken (`.com .co .app .io .studio`), npm and PyPI both taken. Unwinnable search, real legal risk. |
| **Threadline** | US trademark **Reg. 5767233**, **Threadline LLC**, registered 2019-06-04 — for *marketing strategy services that utilize narrative psychology... storytelling, behavioral economics and consumer psychology*. That is this project's own category. Also Threadline Systems (SaaS, class 42), a fashion-resale platform, a Japanese bag brand, and `threadlinestrategies.com` live. `threadline.io` is registered (Cloudflare, 2025-11-22, parked, serves nothing); `.com .co .app` taken. |
| **Story spine / story bible / series bible** | Taken as `.com` and, for "story spine", already a named Pixar-derived framework. |

## Parked: the domain

**Decision 2026-10-23: no domain purchase.** The owner declined to buy. The GitHub name was the live need. Nothing here blocks that decision. A public repo does not need a `.com`.

If the day comes:

1. `continuitybible.com` was unregistered as of 2026-10-23. Re-check before assuming: `curl -s -o /dev/null -w "%{http_code}" https://rdap.verisign.com/com/v1/domain/continuitybible.com` (404 = available).
2. Buy at cost through Cloudflare Registrar (about $10/year) if the account is already on Cloudflare, otherwise any registrar.
3. Point it at this repo's showcase, not at a new site. The product page already exists.
4. Chase no other name on the free list unless this one goes.

## Open items this record does not close

- **`package.json` name: closed.** The package is `story-bibler`. The CLI alias `continuity-bible` still runs the same binary. Older name `narrative-token-ssot` is gone.
- **README headline: closed.** The page now opens with "Story Bibler" and names Continuity Bible once, as history.
- **npm publication status unverified.** `npm view narrative-token-ssot` returned nothing on 2026-10-23; treat as unpublished until confirmed.
- **The `-launch` folder** (`~/narrative-token-ssot-launch`) is not a git repository; it is unattached working material and still carries the old name in its path.