# Decisions from Jarret

Read this when you pull. Newest first. Each entry says what was decided and
what to do; nothing here needs a reply.

## 2026-12-24: the photo-build process, from the app (J12)

Jarret asked for what the sled taught (versions 5 to 8) to be part of the
app's model generation. The app had none: Claude sessions build the models.
Chosen by Claude, open to change:

- **J12a, the steps live in the builds repo** (`photo-build.md`), so every
  photo build follows them however it was started, and they can improve
  without an app release.
- **J12b, the app starts the build by link:** New model from photos makes the
  draft; Build with Claude opens a Claude Code session with the task filled
  in, not sent. No Claude key in the app, and J11f's confirmation stays.
- **J12c, `brick measure`:** camera and unknown sizes from picked corners.
  Sizes come before parts, which covers the first half of J11d.
- **J12d, `brick compare`** lists the worst spots, cuts close-ups (`--crop`)
  and ranks candidate versions (`--try`), the scoring half of J11e. Proposing
  the candidates is still Claude's job.
- **J12e, `brick check --minifigs`:** collisions of minifig parts, for a
  look; the gate is unchanged.
- Still to do from J11: the test set (J11g), so the process has so far been
  proven on one model, the sled.

## 2026-12-23: building from photos (J11)

From the sled photo build (AlphaBrick-Builds models/sled-presents): three
versions came out about 1.5x too big because nothing fixed the scale, parts
were named by eye from a low-resolution screenshot, no version had a score,
and the camera fit, colour masks and shape search were throwaway scripts.
`brick render --camera` (6d6a0e6) is the first piece. All seven approved:

- **J11a, capture guide in the app:** adding photos to a model asks for
  three views (front, side, top), the original-resolution file, and a known
  part in frame as a ruler (a minifig, a 2 x 4 brick). It is a request, not
  a gate: one or two photos, or a screenshot, still go ahead; the build
  notes which views were missing and what that leaves unknown.
- **J11b, `brick fit-camera <model> <photo>`:** fits the camera to the
  photo from the model's outline and edges, using known sizes as rulers
  (stud pitch 20 LDU, minifig head, 1 x 1 rounds), and writes
  `refs/camera.txt` (the `--camera` spec plus the photo it belongs to).
- **J11c, `brick compare <model>`, a photo score:** renders at
  `refs/camera.txt` and reports outline overlap per colour and the mean
  edge distance. L5 gets a number in `check.json`; it stays advisory (no
  gate) until J11g shows what a good score is.
- **J11d, rough shapes first, then parts:** fit simple blocks to the photo
  for the proportions (length, wall height, width) before choosing parts;
  then place parts by colour region (project each grid cell into the photo).
- **J11e, part recognition by rendering:** render the likely parts at the
  fitted camera and compare them with the photo, from a short list of
  common techniques (sideways walls, round-corner fronts, curved slopes),
  rather than naming parts from memory.
- **J11f, confirm before building:** for a photo build Claude first lists
  the parts it sees and what it is guessing about the hidden structure;
  Jarret confirms, then the build starts (builds repo CLAUDE.md, rule 4).
- **J11g, a photo-build test set:** OMR models rendered from random cameras
  as synthetic photos, the pipeline run on them, and scored on parts found,
  placement error and overlap; some held out, as for the checker.
- **Order:** J11b and J11c first (most of the code exists as prototypes),
  then J11a, then J11g for a baseline, then J11d and J11e measured against it.

## 2026-12-15: after held-out 4 (J10)

- **J10a, J8a reworded:** fix the data on whichever side the geometry shows
  is off. The 4033 frame fix (5c5fa25, frame holes drawn at radius 2.5, data
  said 4) stands; changing the pane would have unpaired it from 6556.
- **J10b, minifig arms (J8c) on the shared torso subfile: approved.** The
  second socket pair on s/973s01 at +-15.5 8 0 (LeoCAD Minifig Wizard,
  2009-2019) covers every torso that uses it; listing torso prints one by
  one adds risk, not control. Arms placed exactly that far off now pass.
- **J10c, the 92910 ball joint's hollow centre (8110, 2 open):** the usual
  geometry check; an override only if the data is off.
- **J10d, held-out 4:** clusters 2 (missing data, 16) and 3 (3856 shutters in
  3853, 4) go through the usual procedure; the 3069bp03 tile held in a
  minifig hand is a known limit, like J8d.
- **J10e, test records:** refresh every verdicts.yaml mechanically now: add
  the latest run, add each unrecorded failure as `open` ("not triaged
  yet"). Verdicts change only in triage.
- **J10f, success measure (plan Sections 8 and 11 amended):** score false
  alarms, the share of a fresh held-out set's blocking flags whose verdict is
  `checker-fixed`, `data-fixed` or `known-limit` (the checker's fault, not
  the model's); `open` flags are reported beside it, not counted. Held-out 4
  is at 19% (23 of 123). Target: under 10% on a fresh set. Report it per set
  from verdicts.yaml.
- **J10g, the 93 open verdicts:** one cleanup pass in the next checker
  round, from the triage notes and evidence; anything still unclear stays
  open with the reason.
- **J10h, deliberately broken models (the catch test): approved, before
  held-out 5.** Passing models broken on purpose (a part moved, a pin
  removed, bricks overlapped, a sub-assembly floated), each expected to be
  flagged; the catch rate is reported beside the false-alarm rate. Jarret
  picks the breaks with Claude before anything runs.

## 2026-12-15: the test record in the app (J9)

- **J9a, where:** a `verdicts.yaml` beside each test model in the builds repo
  (`models/<slug>/verdicts.yaml`, held-out and reference sets), so the app
  reads it with the model.
- **J9b, what:** one entry per failure the checker has ever reported for that
  set, keyed so it can be matched to `check.json` (code, parts as
  `"<file>:<line>"`, message), with a verdict: `checker-fixed`, `data-fixed`,
  `model-error`, `known-limit` or `open`; a one-line note; the decision it
  came from (e.g. J8a) or the commit; and the date. Plus each official run's
  blocking count, so the score history is kept.
- **J9c, what you see:** the Held-out folder shows each set's score history
  (e.g. "119 → 3, all model errors"); the Check tab shows a verdict badge on
  each issue, and failures fixed since are listed below as history.
- **J9d, who writes it:** the checker session, as the last step of every
  triage; backfilled from `tests/calibration/triage.md` for held-out 1-3 and
  the reference sets.

## 2026-12-15: held-out 3 and the cluster 5 joint types (J8)

- **J8a, window glass in frames (held-out 3 cluster 4, 12): fix the data.**
  Per pane family (3855b in 4033 first), after a geometry check, override
  the pane's finger radius to the frame's. No change to the fingers radius
  rule. Same principle as J4 #8.
- **J8b, joint types (cluster 5 proposal, Dec 14):** approved: ball joints
  (a pair joined by a ball-and-socket snap, compared at 2 LDU; clears 4 in
  8110) and wheel hubs in rims (a hub joined to a rim by its pin or axle
  snap, at 2 LDU; clears 4). Declined for now: turntable teeth with a gear
  (it widens the gear blind spot for one issue).
- **J8c, minifig arms 0.97-0.99 LDU off the torso (cluster 2, 18; 22 with
  10020):** if the geometry and history check shows the offset comes from the
  library's earlier drawing or a common modelling tool's convention, accept
  it as a second position, per part, dated and documented, as for redrawn
  parts (Dec 13). If neither, they stay blocking as model errors.
- **J8d, a tile handle on a tow-ball hook (8270, 1): leave blocking**, noted
  as a known limit.
- **Data clusters 1, 3 and 5 (monorail track, 2619 motor box, flower stems,
  seats over the monorail base, the 3581 door): the usual procedure**, a
  geometry check, then an override only where the data is off. Go ahead.

## 2026-12-15: folders and model management (J7)

- **J7a, deleting models: real delete for any unlocked model, by Jarret in
  the app.** Guards: the dialog asks for the model's name; a locked model
  can't be deleted (the builds check still blocks removing one); a model that
  another model names in `sources:` can't be deleted while that copy exists
  (the dialog names it). The commit message says what was deleted; history
  keeps it. Agents still never delete a model (builds CLAUDE.md "Never" stays,
  reworded to say the app may, for Jarret). Changes D5/D7's never-delete rule.
- **J7b, folders: a `folder:` line in each model's build.yaml**, not
  directories, so paths, links, history and checks don't change. A folder's
  one-line description lives in a `folders.yaml` at the builds repo root.
  The app groups the model list by folder, and can move a model between
  folders (an ordinary commit to build.yaml).
- **J7c, starting folders:** My builds (Alphy, the rocket, Serpent Island and
  its v2, the rover), Reference (the four locked OMR sets), Evals (t01–t06),
  Held-out (batches 1–3 imported as drafts, unchanged, one folder per batch
  or a batch tag; this starts the in-app test record).
- **J7d, the demo cart:** hidden once a builds repo is connected; a Settings
  switch shows the demos again.

## 2026-12-15: separate models must stand on something

- **L3, submodel instances (Jarret: take lane A's fix over here).** A group
  of whole submodel instances in a set's main file is a separate model (info)
  only if it stands on something: its lowest point within 5 LDU of the
  model's floor (vehicles and minifigs stand at a baseplate's top surface
  beside it), or touching another part within 1 LDU from any side (a pirate
  hanging in rigging). Otherwise it floats, and the message gives its height
  above the floor and the nearest other part. Catches a sub-assembly hovering
  over another (the rocket's plume); keeps minifigs and second vehicles
  passing. Calibration: unchanged except 10174-1, 35 to 36, a real hover.
- **87580 jumper: centre stud only** (lane A, 9837aef), merged with it.

## 2026-12-13 (late night): colour edits

- **J6, change a part's colour in the app: approved, data option A.** A
  Colour tool in the part edit card (lane D, app 0.10.0): "Match a part"
  copies another part's colour by tapping it in 3D, or pick from a grouped,
  searchable colour list with the colours that part was produced in first.
  Scope is this one or all of the same part and colour. Colour edits use the
  existing undo stack and save; locked or imported models save as `-v2`.
  Warn before changing a part in a submodel used more than once, and before
  replacing colour 16 (inherit). Produced colours come from a compact
  part→colours list that AlphaBrick CI builds from the Rebrickable dump,
  loaded lazily by the app. The Rebrickable key never goes into the app.

## 2026-12-13 (late night): lane A's report and held-out 2 triage

- **Parts the LDraw library redrew: accept both positions (A).** Where the
  library itself moved a part's drawing, keep the old Shadow position as a
  legacy connection next to the current one, as done for 3820 and 4592. Only
  per part, in `data/shadow-extra/`, each with the date and reason, after a
  geometry check that shows the library moved. Never a general tolerance.
  The 3820 hand clip and the 4592/4593 pivot are approved as they stand.
- **Triage cluster 4, soft parts: approved.** Compare pairs with a soft part
  at the compliant inset (2 LDU), matched by description (pneumatic tube end,
  rigging, string, rope, sail); a tube end may join its hose run (#1).
  Everything else stays at 0.5.
- **Triage cluster 5, every connected joint at 2 LDU: declined.** It would
  cover stud joints and weaken L2 everywhere. Keep the compliant inset to the
  fits approved in J4 #3. Propose specific joint types by name where they
  recur (ball joints, hub in rim, turntable with a gear), each with counts and
  risk, for a separate decision.
- **Triage cluster 10, stickers: approved.** A part described "Sticker"
  counts as attached to the face it lies on within 2 LDU.
- **Gear blind spot: accepted as a known limit for now.** Document it in the
  check docs: overlapping thin gears may pass L2 at insets of 1.5 LDU and up.
  Revisit with a gear-spacing check (axle positions and pitch radii) if the
  SPIKE rover uses gear trains.
- **Alphy's control sticks: move them to the current 4592 pivot.** Alphy is a
  draft built against today's library, so he shouldn't rely on the legacy
  position. Edit `models/alphy/model.mpd` in the builds repo, nothing else.
- **Triage cluster 2, embedded copies of official parts: approved with a
  condition.** Use the official part's Shadow data and description when the
  embedded file is named for an official part and both bounding boxes agree
  within 0.5 LDU. List every part matched this way as an info line in
  `check.json`, so it stays visible. Otherwise warn "embedded part without
  connection data".
- **Clusters 6–9 (data gaps, finger/clip offsets, minifig arms, 4092a/4093c
  pairing):** covered by existing procedures (geometry check, override only
  where the data is off; fix the pairing bug if that's what it is). Go ahead.

## 2026-12-13 (night)

- **J4 #8, fingers 1 LDU off: fix the data, not a tolerance (B).** For each
  affected part family (doors in shutter holders, panes, chest lids), check
  the part geometry against the Shadow FGR positions. Where the data is off,
  add a corrected override in `data/shadow-extra/`, one commit per family,
  with a full calibration re-run. Where the geometry shows the data is right,
  write no override, leave the issues blocking, and report the part. No FGR
  tolerance.

## 2026-12-13 (later)

- **J2, Studio-only parts: approved as lane A's #10 plus a picker.** The
  checker and viewer map Studio-only parts and colours to their plain LDraw
  part with a warning, leaving the imported file untouched. In the app, each
  unresolved part lists 2–3 suggested replacements; Jarret picks one. Saving a
  change to an imported model never overwrites it: the app offers to save a
  new version as a new draft model folder (`<slug>-v2`, `sources:` pointing
  at the original).
- **J3, loose parts: manual approval with recommendations.** The checker
  marks each floating group with a recommendation (likely loose by design,
  e.g. coins, cargo, held accessories; or likely a mistake) and a reason.
  Jarret approves groups in the app; approved groups go into `loose_ok:` in
  `build.yaml` with the reason, and the checker reports them as info, not
  blocking. Highlighting from the Check tab already works.
- **J4, lane A's checker proposals:** approved #1 (flexible runs; report each
  as a warning), #2 (meshing drive parts at 2 LDU), #3 (nominal fits at
  2 LDU), #4 (report each cause once), #5 (square-socket bug), #6 (fix the
  3820 hand-clip data rather than a tolerance), #7 (submodel floating warns
  for Studio files), #9 (connection-data overrides, one commit per family),
  #10 (see J2). #8 (fingers 1 LDU off): investigate first, no change. Each
  change is its own commit with a full calibration re-run; because #2, #3
  and #6 used held-out sets, pick 3 new held-out sets afterwards and run them
  once, unchanged.
- **Reference photos:** shown in the app per model. Any image in `refs/`
  over 1600 px on the long side or over 400 KB is resized (JPEG quality 85)
  by the check Action; the original is not kept in the repo.
- **Write-capable token: approved (plan D16 amended).** Jarret's device tokens
  now have Contents read and write on AlphaBrick-Builds only. The app saves
  part picks, loose approvals and new model versions as commits under his
  name. Keep the "this token is read-only" message for older tokens.

## 2026-12-13

- **J1, lock guard (D5): keep it as is.** No branch protection or ruleset on
  `main`: the after-push guard plus `git revert` is enough for a personal
  repo. Close the BLOCKERS item.
- **J5, gzip for packed models: not now.** Serpent Island opens fine on
  Jarret's real phone; the 6.7 s figure was the emulated phone. Revisit only
  if a real-phone open goes over 3 s.
- **Closed:** real-phone open time (1621-1 Lunar MPV opened in 393 ms on
  Jarret's phone, app v0.4.1) and the live-site check (he has used it on
  desktop and phone).
- J2, J3 and J4: decided, see the later entry above.
- **Feature request (v2 candidate): help identifying parts.** When a model is
  built from photos, or an imported model has parts the checker can't place,
  list each uncertain part with the top 2–3 candidate parts (number, name,
  picture) so Jarret can pick the right one, instead of a single guess.
  Possibly also "what part is this?" from a photo.
