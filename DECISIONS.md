# Decisions from Jarret

Read this when you pull. Newest first. Each entry says what was decided and
what to do; nothing here needs a reply.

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
- **Pending, don't act yet:** J2 (Studio-only parts in Serpent Island), J3
  (floating parts inside imported submodels; accepted-loose parts such as
  treasure in a chest), J4 (lane A's ten proposed checker changes). Jarret is
  reviewing them.
- **Feature request (v2 candidate): help identifying parts.** When a model is
  built from photos, or an imported model has parts the checker can't place,
  list each uncertain part with the top 2–3 candidate parts (number, name,
  picture) so Jarret can pick the right one, instead of a single guess.
  Possibly also "what part is this?" from a photo.
