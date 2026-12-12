# Blockers and open items (lane B: app/ and deploy.yml)

Each entry: what is blocked or assumed, why, and what unblocks it. Newest first.

## Open

- **Pages cannot deploy until `main` exists.** `deploy.yml` deploys only from
  pushes to `main` (plan D4, kickoff prompt). The AlphaBrick repo has no
  `main` branch yet; its default branch is `claude/relaxed-bohr-re40er`. Until
  `main` exists and the `github-pages` environment allows it, the workflow
  only builds and tests. Unblock: create `main` (Jarret or lane A), merge
  `claude/peaceful-euler-5jnp2a`, then check Settings → Environments →
  github-pages → deployment branches includes `main`.
- **Real-phone open time not measured yet.** Needs Jarret's phone, a token and
  a real `packed.mpd`. The emulated numbers are in the session report and
  `npm run perf -w app` reproduces them. Unblock: open a model on the phone and
  read the “Opened in …” line on the 3D tab.
- **`check.json` schema is not fixed (lane A, packages/check).** The Check tab
  reads it tolerantly but expects this shape first; please confirm or tell me
  the real one:
  ```json
  {
    "model": "spike-rover", "commit": "<sha>", "date": "<ISO 8601>", "ok": true,
    "levels": {
      "L1": { "status": "pass|fail|warn|skip", "issues": [
        { "severity": "error|warning|info", "message": "…", "file": "model.ldr", "line": 12, "part": "3001.dat", "step": 3 } ] },
      "L2": {…}, "L3": {…}, "L4": {…}, "step": {…}, "pool": {…}
    }
  }
  ```
  Also accepted: top-level `L1`…`pool` keys, `levels` as an array with `id`,
  `pass`/`ok` booleans, `errors`/`warnings`/`floating`/`overage` arrays, and
  top-level `warnings` tagged with `level`. Fixture:
  `test-fixtures/small-cart.check.json`.
- **`packed.mpd` layout is assumed (lane A, `brick pack`).** The viewer expects:
  optional `0 !COLOUR` preamble (LDConfig lines) before the first `0 FILE`; the
  model and its submodels first, main model first; then every library file as
  `0 FILE parts/<name>.dat`, `0 FILE parts/s/<name>.dat`, `0 FILE p/<name>.dat`
  (bare names also resolve). `scripts/make-fixtures.ts` writes exactly this.
  If `brick pack` differs, tell me and I will adapt the loader.
- **Suggestion (not blocking): smaller packed files.** The contents API does
  not gzip raw file responses (checked: full `Content-Length`, no
  `Content-Encoding`), so transfer time scales with `packed.mpd` size: the
  rover-sized fixture is 777 KB (132 KB gzipped), about 0.9 s of the 2.3 s
  open time at 9 Mbit/s. If open time is tight on the real phone, the Action
  could also write `packed.mpd.gz` and the viewer would read it with
  `DecompressionStream`. Needs lane A (pack) and lane C (Action); the viewer
  side is small.
- **`data/part-map.json` is not built yet (lane A).** Until it exists,
  BrickLink IDs fall back to LDraw IDs and colours to a built-in table, and the
  Parts tab flags every such row. The viewer bundles the map at build time,
  and `deploy.yml` redeploys when it changes.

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

- Token expiry is entered by hand (browsers cannot read it from GitHub); the
  app warns from 7 days out and on the day (R6).
- The diff reads `model.mpd` at each commit for part placements (the
  generated `packed.mpd` lags the model commit by one bot commit) and borrows
  part geometry from `packed.mpd` at both commits and at the branch head.
- Demo models are hand-written with box stand-ins so the public repo carries
  no LDraw library data; real-part fixtures are generated locally and
  gitignored.
