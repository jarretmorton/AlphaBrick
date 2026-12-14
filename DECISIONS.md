# Decisions from Jarret

Read this when you pull. Newest first. Each entry says what was decided and
what to do; nothing here needs a reply.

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
