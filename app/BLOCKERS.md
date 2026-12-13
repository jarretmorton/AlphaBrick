# Blockers and open items (lane B: app/ and deploy.yml)

Each entry: what is blocked or assumed, why, and what unblocks it. Newest first.

## Open

- **Real-phone open time not measured yet.** Needs Jarret's phone, a token and
  a real `packed.mpd` in the builds repo. Emulated numbers are in the session
  report; `npm run perf -w app` reproduces them. Unblock: open a model on the
  phone and read the “Opened in …” line on the 3D tab.
- **Serpent Island opens in 6.7 s on the emulated phone (target ≤3 s).**
  Real `packed.mpd` from builds main 1f10ece: 4,171 KB, 1,293 parts, 186k
  triangles. Pixel 7, 4× CPU, 150 ms / 9 Mbit/s, median of 3: fetch 4,152,
  parse 551, meshes 713, first frame 1,079 → warm 6,661 ms, cold 7,621 ms
  (unthrottled desktop: 1.55 s). The fetch is the cost: gzip takes the file
  to 716 KB (6×), which would save about 3.5 s. See the suggestion below; it
  is no longer optional for models this size.
- **Serpent Island: 7 parts missing from `packed.mpd`** (shown as boxes):
  `bl_2431pb848`, `bl_3626cpb1004`, `bl_28621pb0171`, `3626cpb2145`, `4790b`,
  `bl_14769pb640`, `bl_973pb4839`. The `bl_` names are BrickLink Studio's own
  printed-part IDs. They are 7 of the 8 L1 issues in its check.json (the 8th
  is colour 100167, not in LDConfig).
  Needs lane C (import) or lane A (name map); nothing to do in the viewer.
- **Live site not seen from the cloud session.** `deploy` succeeds on main,
  but the session's proxy blocks github.io, so nobody has looked at the
  deployed page yet. Unblock: open https://jarretmorton.github.io/AlphaBrick/
  once (the demo models need no token).
- **Suggestion: smaller packed files.** The contents API does
  not gzip raw file responses (checked: full `Content-Length`, no
  `Content-Encoding`), so transfer time scales with `packed.mpd` size: a
  rover-sized model packs to ~770 KB (132 KB gzipped), about 0.9 s of the
  2.3 s emulated open time at 9 Mbit/s. If open time is tight on the real
  phone, the Action could also write `packed.mpd.gz` and the viewer would read
  it with `DecompressionStream`. Needs lane A (pack) and lane C (Action).

## Resolved

- 2026-12-12: `main` exists; `deploy.yml` deploys from it (first deploy at
  cc3b06f, then 4578997).
- 2026-12-12: `check.json` schema fixed by packages/check (`report.ts`,
  version 1). The Check tab reads it, including issue part refs (matched by
  flatten id; all 514 refs of a real report on a 140-part model matched).
- 2026-12-12: `packed.mpd` layout confirmed against `brick pack` output
  (colours after the main header, models first, library files under canonical
  names such as `3001.dat`, `s/…`, `48/…`); the viewer opens it unchanged.
- 2026-12-12: `data/part-map.json` is built; the Parts tab bundles it as a
  lazy chunk (122 KB gzipped, loaded only on that tab) and its BrickLink colour
  IDs agree with the built-in fallback table for the colours checked.

## Notes for lane A (no action needed now)

- `partMesh` in packages/core does not emit edge lines (type 2), so the viewer
  walks them itself (`src/viewer/partgeom.ts`, `partEdges`). If core gains an
  edge emitter, the viewer can switch to it.
- The part-level diff lives in `src/lib/diff.ts` (matching: same place →
  recoloured → nearest same part and colour → added/removed). If `brick diff`
  should give the same answers, it could move to packages/core and both use it.
- Mesh building for the rover-sized fixture takes ~145 ms unthrottled
  (partMesh 71 ms, crease normals 48 ms, edges 24 ms); `partMesh` builds plain
  arrays and allocates per vertex, so it is the first place to look if mesh
  time matters on the phone.

## Decisions taken inside the lane (plan does not cover them)

- `scripts/make-fixtures.ts` predates `brick pack`; for real-format fixtures
  run `brick pack` and `brick check` on a model folder (with
  `ALPHABRICK_LIBRARY_URL` pointing at a library mirror) and copy
  `packed.mpd` and `check.json` into `test-fixtures/packed/` as
  `<name>.mpd` and `<name>.check.json`.
- Token expiry is entered by hand (browsers cannot read it from GitHub); the
  app warns from 7 days out and on the day (R6).
- The diff reads `model.mpd` at each commit for part placements (the
  generated `packed.mpd` lags the model commit by one bot commit) and borrows
  part geometry from `packed.mpd` at both commits and at the branch head.
- Demo models are hand-written with box stand-ins so the public repo carries
  no LDraw library data; real-part fixtures are generated locally and
  gitignored.
