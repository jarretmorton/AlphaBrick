# Catch test: proposed breaks (J10h, for Jarret to choose)

Run on 2026-12-24 with 13 breaks: results in [catch/README.md](catch/README.md).
Below is the proposal as Jarret chose from it. J10h approves the
catch test before held-out 5: passing models broken on purpose, each
expected to be flagged, with the catch rate reported beside the false-alarm
rate. Jarret picks the breaks; then they are made and run once.

## The models

The four locked reference sets pass L1–L3 today (0 blocking at AlphaBrick
8363de9): 889-1 Radar Truck (35 parts, System), 1621-1 Lunar MPV Vehicle
(104, System), 8256-1 Go-Kart (139, Technic) and 8260-1 Tractor (104,
Technic). Parts are named as `check.json` names them, `"<file>:<line>"`,
with the line counted in the whole `model.mpd`.

## How it would run (so no locked model is edited)

- Each break is one edit, written as data (`tests/calibration/catch/breaks.yaml`:
  set, line, the new line or "delete"), applied by a script to a temporary
  copy of the model. The locked models in AlphaBrick-Builds stay unchanged
  (rule 3; J2), and nothing is committed to Builds.
- Each broken copy is checked once with `brick check --json --no-write` at
  the pinned CLI.
- **Caught**: a blocking issue (a warning for a Step or L4 break) names the
  broken part, at the expected level or any other blocking level. **Missed**:
  nothing names it. **Collateral**: any other new issue, listed so a break
  that also trips something unrelated is visible.
- Catch rate = caught / breaks run, reported beside held-out 5's
  false-alarm rate.

## Proposed breaks (12)

| # | Set | Part | Change | Should catch | What it tests |
|---|---|---|---|---|---|
| 1 | 889-1 | 3021 plate, `889 - Truck.ldr:35` | y 8 → 4: sunk half a plate into the 3795 plate above it (`:28`, at y 0) | L2 collision (4 LDU, far past the 0.5 inset); L3 likely too (studs no longer seated) | a plain overlap between bricks |
| 2 | 889-1 | 3956 bracket, `889 - Truck.ldr:49` | x 0 → 1: one LDU off the stud grid | L3 floating (lateral 1.0, past the 0.6 limit), with whatever it carries; L2 possible (1 LDU into a neighbour) | the tolerance edge: a small misplacement that still looks right in a render |
| 3 | 889-1 | 3022 plate in the radar dish, `889 - Truck - Radar dish.ldr:66` | line duplicated, same pose | L1 duplicate (and L2 full overlap) | a copy-paste error |
| 4 | 889-1 | the minifig sub-assembly, `889 - Rader Truck.ldr:15` | y 0 → −24: lifted off its seat | L3: one floating group, the whole minifig; nothing at L2 | a sub-assembly floated as a unit |
| 5 | 1621-1 | 3022 plate, `1621 - Vehicle - Front.ldr:24` | matrix x row scaled to 1.05 | L1 rotation (not a rotation) | a stretched part |
| 6 | 1621-1 | 3749 axle pin, `1621 - Vehicle - Wheel 1.ldr:60` | deleted | L3 floating: the 3482 wheel (`:70`) and its 2346 tyre (`:71`), if the pin is their only link (not checked) | a removed connector |
| 7 | 1621-1 | 6141 round plate, `1621 - Vehicle - Front.ldr:30` | colour 36 → 9999 (no such colour) | L1 colour | a bad colour code |
| 8 | 8256-1 | 3705 axle, `8256 - main.ldr:18` | y 0 → 2: 2 LDU across its own axis (it runs along z), out of line with its holes | L2 collision (no longer joined, so compared at 0.5, not the 2 LDU fit inset) and L3 floating (lateral 2) | that the J4 #3 fit rule does not hide a misplaced axle |
| 9 | 8256-1 | 4019 gear, `8256 - main.ldr:30` | turned half a tooth (11.25°) about its own axle, so its teeth sit on its partner's teeth | L2 collision if tooth-on-tooth overlap passes the 2 LDU drive-part inset (J4 #2); possibly missed | the edge of the accepted gear blind spot: whether a clearly wrong mesh still shows |
| 10 | 8256-1 | 44294 axle, `8256 - main.ldr:16` | one matrix row negated (mirrored) | L1 mirrored | a mirrored part (harmless on a symmetric axle, so a pure L1 test) |
| 11 | 8260-1 | 32524 beam, `8260 - Tractor.ldr:26` | x 40 → 10: moved sideways into the 32524 at `:8` (x 0), half its width deep | L2 collision (deep, beam into beam) and L3 floating (its pins leave their holes) | two Technic beams overlapped |
| 12 | 8260-1 | `8260 - subModel-3.ldr` placed at `8260 - Tractor.ldr:34` | y −40 → −48: lifted 8 LDU (one hole pitch is 20) | L3 floating group: the sub-model's parts | a Technic sub-assembly floated off its pins |

Spread: L1 ×4 (3, 5, 7, 10), L2 first ×4 (1, 8, 9, 11), L3 first ×4
(2, 4, 6, 12). Breaks 2 and 9 sit at known edges (the 0.6 lateral limit,
the gear blind spot): a miss there is information, not a surprise.

## Also possible (not in the 12)

- **Step (warn):** in 8260-1, move the `0 STEP` before a supporting beam to
  after the part it holds, so one cumulative step has a floating part. A
  warning-level catch.
- **L4 (warn):** recolour a part to a colour it was never produced in. Needs
  the part/colour data L4 uses; a warning-level catch.
- **L1 part:** rename a part to a number that does not exist (e.g. 3039p05
  → 3039p99 in 1621-1). Very likely caught; adds little beside break 7.
