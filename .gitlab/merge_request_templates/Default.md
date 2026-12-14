<!--
What this is: the default text every merge request in this repository starts with.
Why it exists: a reviewer must be able to see, without opening the diff, what changed in the framework and what changed
in the example story, and which record proves each. Those are the two masters.
How to use it: gitlab fills this in when a merge request is opened. Fill in every heading. Where there is no change to
one master, write "none — no framework change" or "none — no example story change" and the reason, rather than deleting
the heading.
Next step: after the merge, read the merge request once more and check the verification block matches what CI printed.
-->

# <what changed, in one line>

## What this does

<two or three sentences: the change, and the problem it closes>

## Two masters

Master 1 (framework):
<the framework change, or "none — no framework change" and why>

Master 2 (example story):
<the example story change, or "none — no example story change" and why>

## Verification

<paste the exact tail of `npm run verify`, including the gate count and the SKIP count; say "0 SKIP" plainly>

## Records

<the tickets, decisions and evidence files this rests on, one per line>
