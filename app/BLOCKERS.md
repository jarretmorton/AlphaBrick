# Blockers and open items (lane B: app/ and deploy.yml)

Each entry: what is blocked or assumed, why, and what unblocks it. Newest first.

## Open

- **J3 loose review: check.json does not carry recommendations yet.** The
  Check tab shows Approve / Leave on any floating issue that has them (app
  0.8.0, built against the fixture in `test/loose.test.ts`). Fields the app
  reads, per floating issue, beside `parts`: `recommendation` (`"loose"` or
  `"mistake"`, or `{verdict, reason}`) and `reason` (one line). Approve writes
  `loose_ok:` in the builds repo's format (lane C, `templates/build.yaml`):
  `group: ["<file>:<line>", ...]` (every part of the group, from the issue's
  part refs, or from a `group` list if the checker gives one), `reason`,
  `approved: YYYY-MM-DD`. Groups the checker then reports as
  `severity: "info"` show as approved when their parts match an entry. Needs
  lane A (checker); the app needs no change if the fields arrive as above.
- **Serpent Island: 7 parts missing from `packed.mpd`** (shown as boxes):
  `bl_2431pb848`, `bl_3626cpb1004`, `bl_28621pb0171`, `3626cpb2145`, `4790b`,
  `bl_14769pb640`, `bl_973pb4839`. The checker now checks them as plain LDraw
  parts with a warning (J2, J4 #10); from app 0.7.0 each L1 issue opens the
  Alternates picker with the checker's stand-in first, so Jarret can swap
  them and save a `serpent-island-v2` if it is imported.

## Resolved

- 2026-12-13 (DECISIONS J5): real-phone open time measured: Serpent Island
  opens fine on Jarret's phone, 1621-1 in 393 ms at v0.4.1. Closed.
- 2026-12-13 (DECISIONS J5): smaller packed files (gzip): not now. The
  emulated 6.7 s for Serpent Island is fetch on a throttled link; the real
  phone is fine.
- 2026-12-13 (DECISIONS): live-site check closed.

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
