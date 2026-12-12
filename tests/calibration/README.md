# Checker calibration (Plan Section 8)

Goal: before the checker gates anything, 3 real set models from the LDraw
Official Model Repository pass L1–L3 with 0 blocking failures, one of them
Technic. Start inset 0.5 LDU (0.2 mm).

- Sets: `scripts/omr-sets.json` (fetched into the cache, never committed).
- Run: `node scripts/fetch-ldraw.ts && node scripts/fetch-shadow.ts && node scripts/fetch-omr.ts && node scripts/calibrate.ts --inset 0.5`
- The `calibrate` Action runs this against the current official library on
  every checker change and commits `report.json` here. That report is the
  authoritative result; numbers below from the dev sandbox used a January 2023
  library mirror.

## Decisions (each found on a real model)

| Rule | Why | Found on |
|---|---|---|
| Inset 0.5 LDU kept | 889-1 and 1621-1 clean at 0.5; 1621-1 gains 2 false collisions at 1.0 | sweep 0.5 / 0.75 / 1.0 |
| Shrink limited to 0.45 × local thickness | thin walls shrank through themselves and *raised* collisions as inset grew | 7140-1 |
| Rotation: ortho error ≤ 0.002 pass, ≤ 0.06 warn (`rotation-rounded`), else block; L2/L3 use the orthonormalised pose | real models carry 2–3-decimal rounded matrices (up to 0.053) | 10174-1 |
| Mirrored matrices warn (not block) for flexible parts and stickers | hose segments are placed mirrored | 7140-1 (755/756) |
| Flexible parts (tyre, rubber, flexible hose, string, sticker, wire, flex cable) and minifig parts exempt from L2 | they deform or interpenetrate by design | 7140-1, 10174-1 |
| Clips, towball sockets and control sticks tested at a 2 LDU inset | they flex around bars | 10174-1 |
| Female square (S) holes accept any male shape; bars fit axle holes | studs into square holes; 3959 in 3960 | 889-1 |
| Finger (FGR) runs centred on `pos` | hinge fingers never overlapped | 1621-1 |
| Parts with no snap data, or only GEN snaps, connect by contact (≤ 0.5 LDU) with a warning | e.g. tyres on wheel shortcuts | 889-1 |
| Main model may hold separate whole-submodel instances (info) | sets ship a vehicle and a minifig side by side | 7140-1 |
| Library-first resolution | packed OMR files embed old part versions | all |
| `data/shadow-extra/` supplements (CC BY-SA 4.0) | 3023 bottom, 4871 hole missing in the Shadow library | 1621-1 |

## Results so far (sandbox, inset 0.5)

| Set | Parts | Result |
|---|---|---|
| 889-1 Radar Truck | 35 | PASS, 0 blocking (171 ms) |
| 1621-1 Lunar MPV | 104 | PASS, 0 blocking (383 ms) |
| 7140-1 X-wing | 340 | FAIL: 11 collisions, 12 floating (1.4 s) |
| 10174-1 AT-ST UCS | 1216 | FAIL: 57 collisions, 36 floating (3.6 s) |
| Technic set | – | not yet chosen (OMR discovery in the `data` Action) |
