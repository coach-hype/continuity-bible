# Viewer shots

**What this is:** PNG captures of the real Electron viewer on a story folder.
**Why it exists:** README peacock needs the live UI, not a mock.
**How to use it:** regenerate from `apps/viewer` after `npm install`, then compress picks into `visual/show/*.webp`.
**Next step:** run the command below on a **copy** of `examples/demo-earned` (the tool edits the scenes file, then restores it).

```bash
npx electron tools/shots.mjs /path/to/examples/demo-earned-copy ../../visual/show/viewer-shots
```

The tool reads `story.layout.json` for the scenes path (`story/viewer-scenes.json` in this demo). Shots `5-cast-empty-angle`, `8-live-edit`, and `9-broken-file` are the teaching beats for empty dial → live edit → broken file.
