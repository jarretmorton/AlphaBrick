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
- Test record (DECISIONS J9d): for each set it triages, the checker session
  updates that set's `models/<slug>/verdicts.yaml` in AlphaBrick-Builds as the
  last step: a run with the new blocking count, an entry for each new failure,
  and the verdicts the triage settled (format: `templates/verdicts.yaml` there).

## Decisions (each found on a real model)

| Rule | Why | Found on |
|---|---|---|
| Inset 0.5 LDU kept | 889-1 and 1621-1 clean at 0.5; 1621-1 gains 2 false collisions at 1.0 | sweep 0.5 / 0.75 / 1.0 |
| Shrink each triangle on its own (inward by the inset, edges pulled in by the inset), not welded vertices | vertex shrinking pushed long faces at T-junctions the wrong way: 2412b's grille bar into the studs below (lane C, serpent-island) | 2412b on 3033; 7140-1, 10174-1 |
| Own triangle test: coplanar faces facing each other are contact; facing the same way with shared area is overlap | three-mesh-bvh's test reported coplanar, non-overlapping stud sides of stacked plates as hits | 889-1, 1621-1 |
| Rotation: ortho error ≤ 0.002 pass, ≤ 0.06 warn (`rotation-rounded`), else block; L2/L3 use the orthonormalised pose | real models carry 2–3-decimal rounded matrices (up to 0.053) | 10174-1 |
| Mirrored matrices warn (not block) for flexible parts and stickers | hose segments are placed mirrored | 7140-1 (755/756) |
| A piece an LDCad path file repeats along its path (`PATH_SKIN` `donPart`) may be stretched there, except chain and tread links | cables and rubber bands are drawn from stretched pieces | 8868-1 (993, a drawn band) |
| Flexible parts (tyre, rubber, flexible hose, string, sticker, wire, flex cable) and minifig parts exempt from L2 | they deform or interpenetrate by design | 7140-1, 10174-1 |
| Clips, towball sockets and control sticks tested at a 2 LDU inset | they flex around bars | 10174-1 |
| Female square (S) holes accept any male shape; bars fit axle holes | studs into square holes; 3959 in 3960 | 889-1 |
| Finger (FGR) runs centred on `pos` | hinge fingers never overlapped | 1621-1 |
| Parts with no snap data, or only GEN snaps, connect by contact (≤ 0.5 LDU) with a warning | e.g. tyres on wheel shortcuts | 889-1 |
| Main model may hold separate whole-submodel instances (info) | sets ship a vehicle and a minifig side by side | 7140-1 |
| Such an instance must stay put under gravity (J20): on the ground, or on level faces below it with its weight over them; a touch or a clash does not count | a lifted minifig brushing the steering stand passed | catch test, breaks 4 and 12 |
| One to three loose items (food, tools, weapons, animals, gems, by name; since J35 also small tiles printed as food, letters, maps or phones, and complete bicycles and carts) warn instead of blocking, unless they touch a minifig hand or lie within 5 LDU of a joint they could make (J26) | tools and fruit a set leaves loose | held-out 5; shaped on the held-out sets, so it needs a fresh set to measure; J35 clears 6 more flags (10185-1 4, 7641-1 2) |
| Library-first resolution | packed OMR files embed old part versions | all |
| `data/shadow-extra/` supplements (CC BY-SA 4.0) | 3023 bottom, 4871 hole missing in the Shadow library | 1621-1 |

## Result: target met (calibrate Action, official library, inset 0.5)

Run on commit 38f79a9 (2026-12-12): current LDraw official library (with
LDConfig, so the L1 color check is active), Shadow library, per-triangle
shrink:

| Set | Technic | Parts | Result | Time |
|---|---|---|---|---|
| 889-1 Radar Truck | | 35 | **PASS**, 0 blocking | 87 ms |
| 1621-1 Lunar MPV | | 104 | **PASS**, 0 blocking | 156 ms |
| 8260-1 Tractor | yes | 104 | **PASS**, 0 blocking | 175 ms |
| 8256-1 Go-Kart | yes | 139 | **PASS**, 0 blocking | 219 ms |
| 8259-1 Mini Bulldozer | yes | 165 | FAIL: 13 collisions | 160 ms |
| 1972-1 Go-Cart | yes | 228 | FAIL: 128 skewed rotations, 335 floating | 221 ms |
| 7140-1 X-wing | | 340 | FAIL: 6 collisions, 12 floating | 0.6 s |
| 10174-1 AT-ST UCS | | 1216 | FAIL: 36 collisions, 60 floating | 1.3 s |

Before the per-triangle shrink (f06b4ba): collisions were 16 / 2 / 11 / 57
on the four failing sets.

4 sets pass L1–L3 with 0 blocking failures, 2 of them Technic (Plan
Section 11 asks for 3, one Technic). The failing sets stay in the list as
the tuning backlog (Plan Section 10, days 6–7); each failure still needs to
be sorted into model error or checker error before any rule changes.

Re-run on the current checker (5a94cc4, calibrate Action dispatched
2026-12-12, report.json from commit 3591c61): identical to the table above
for all 8 sets (same blocking counts, same issue codes).

## Held-out result (Dec 12)

The checker changed after calibration (per-triangle shrink, own triangle
test), so it is tested once on OMR sets never used before. Chosen before any
of them was checked, from the OMR set list (`holdout` Action, discovery run),
and not used for tuning:

| Set | OMR set:model | Why |
|---|---|---|
| 8258-1 Crane Truck | 847:964 | Technic, large (well over 300 parts) |
| 374-1 Fire Station | 1171:1451 | System, Classic Town (a theme not in calibration) |
| 928-1 Space Cruiser and Moonbase | 715:784 | System, Classic Space, a large base set |

Method: the `holdout` Action downloads each model, records its sha256, and
runs `brick check <file> --all` once on the current official library and
Shadow library. Note: `brick check` resolves parts embedded in the file first
(as for any user model), whereas `calibrate.ts` resolves from the library
first. Raw outputs: `tests/calibration/holdout/<set>.txt` and `.json`.

Result, recorded unchanged (holdout Action on main 62606dc, checker 0.1.0
from 5a94cc4 + workflow only; raw output in `tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 8258-1 Crane Truck | yes | 2196 | FAIL: 654 blocking | L1 mirrored 532, L1 rotation 2, L2 collision 85, L3 floating 35 | 5.7 s |
| 374-1 Fire Station | | 363 | FAIL: 29 blocking | L3 floating 29 | 0.5 s |
| 928-1 Space Cruiser and Moonbase | | 368 | FAIL: 16 blocking | L2 collision 2, L3 floating 14 | 0.5 s |

0 of 3 held-out sets pass L1–L3. On 374-1 and 928-1, L1 and (for 374-1)
L2 are clean; every block there is L3 floating. 8258-1's L1 count is 531
mirrored references to three files embedded in the model (`8258 - ls70.dat`
×491, `ls41.dat` ×38, `ls40.dat` ×2: the flexible-hose segments the file
defines itself) plus 3713 ×1, and 2 skewed matrices (32062, 2853). Sorting
these into model error, checker error and missing data: `triage.md`.

The Dec 12 sets (8258-1, 374-1, 928-1) are tuning data since the J4
changes (#2, #3 and #6 drew on them); they now run in calibration.

## Held-out result 2 (Dec 13, after the J4 changes)

Chosen before any of them was checked, from an OMR discovery run on
candidate sets named in advance (`tests/calibration/holdout/discover.txt`).
Not used for tuning. Pirates and 9V Train are themes not in calibration.

| Set | OMR set:model | Why |
|---|---|---|
| 8110-1 Mercedes-Benz Unimog U400 | 1097:1464 | Technic, large (well over 300 parts), pneumatic hoses |
| 6285-1 Black Seas Barracuda | 1209:1512 | System, Pirates, over 300 parts |
| 10020-1 Santa Fe Super Chief | 1419:1755 | System, 9V Train |

Method as for the Dec 12 run: the `holdout` Action on main, once per set,
result recorded unchanged below.

Result, recorded unchanged (holdout Action on main 63dbb24, after J4 #1–#7
and #9–#10; raw output in `tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 8110-1 Mercedes-Benz Unimog U400 | yes | 4040 | FAIL: 48 blocking | L1 duplicate 1, L2 collision 33, L3 floating 14 | 18.5 s |
| 6285-1 Black Seas Barracuda | | 1002 | FAIL: 106 blocking | L2 collision 40, L3 floating 66 | 3.2 s |
| 10020-1 Santa Fe Super Chief | | 444 | FAIL: 28 blocking | L2 collision 13, L3 floating 15 | 1.6 s |

0 of 3 held-out sets pass L1–L3. No L1 rotation or mirror blocks: 8110-1's
4 hose runs and 6285-1's 1 run were checked as flexible runs (warnings).
L2 compared 2636 axle/pin/bar fits and 45 meshing drive pairs on 8110-1 at
2 LDU. Not triaged yet.

## Held-out result 3 (Dec 14, after the held-out 2 fixes)

Chosen before any of them was checked, from an OMR discovery run
(`tests/calibration/holdout/discover.txt`, commit a262ad6). None was used in
calibration or held-out 1–2, and none will be used for tuning in the session
that runs it. Held-out 2 (8110-1, 6285-1, 10020-1) is tuning data since the
Dec 13 late-night decisions.

| Set | OMR set:model | Why |
|---|---|---|
| 6399-1 Airport Shuttle | 382:414 | System, Classic Town with monorail track and a powered shuttle: long rails and train-like couplings |
| 8270-1 Rough Terrain Crane | 1149:1416 | Technic, large, studless beams and a crane boom (2007; held-out 1's crane was 2009 and studded) |
| 6080-1 King's Castle | 1034:1233 | System, minifig-heavy (Castle: knights, horses, weapons in hands), a theme not used before |

Method as for held-out 1–2: the `holdout` Action on main, once, result
recorded unchanged below.

Result, recorded unchanged (holdout Action on main d7ff990, which carries the
held-out 2 fixes; raw output in `tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 6399-1 Airport Shuttle | | 788 | FAIL: 119 blocking | L1 duplicate 1, L2 collision 40, L3 floating 78 | 1.0 s |
| 8270-1 Rough Terrain Crane | yes | 105 | FAIL: 2 blocking | L3 floating 2 | 0.4 s |
| 6080-1 King's Castle | | 741 | FAIL: 2 blocking | L3 floating 2 | 1.1 s |

0 of 3 pass L1–L3. Model 1416 of 8270-1 has 105 parts, smaller than expected
for the set (the OMR lists two models; the first was used, as chosen).
Triage: `triage.md`, "Triage of held-out 3".

The held-out 3 sets (6399-1, 8270-1, 6080-1) are tuning data since J8
(Dec 15); they now run in calibration, embedded first as `brick check` ran
them (same bytes as the held-out run: 119, 2 and 2 blocking before any J8
change).

## Held-out result 4 (Dec 15, after the J8 changes)

Chosen before any of them was checked, from the OMR discovery runs
(`tests/calibration/omr-discover.txt` for Technic; `holdout/discover.txt`,
commit a262ad6, for the other two). None was used in calibration or
held-out 1–3, and none will be used for tuning in the session that runs it.

| Set | OMR set:model | Why |
|---|---|---|
| 8081-1 Extreme Cruiser | 1143:1409 | Technic, 2011 studless off-roader with steering, suspension and a piston engine; no Technic set from 2011 except 8110-1, and none with this body style |
| 6397-1 Gas N' Wash Express | 602:663 | System, Classic Town 1992: a building (car wash with rollers, fuel pumps) and vehicles, a model type held-out 1–3 had only as a fire station |
| 6769-1 Fort Legoredo | 296:324 | System, minifig-heavy (Western: soldiers, bandits, horses, guns in hands, hats), a theme not used before |

Method as for held-out 1–3: the `holdout` Action on main, once, result
recorded unchanged below. The first model of each set is used, as chosen.

Result, recorded unchanged (holdout Action on main eb26924, which carries the
J8 changes; raw output in `tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 8081-1 Extreme Cruiser | yes | 590 | FAIL: 7 blocking | L1 rotation 2, L2 collision 5 | 0.9 s |
| 6397-1 Gas N' Wash Express | | 1076 | FAIL: 28 blocking | L1 rotation 4, L2 collision 4, L3 floating 20 | 3.2 s |
| 6769-1 Fort Legoredo | | 740 | FAIL: 88 blocking | L2 collision 56, L3 floating 32 | 1.6 s |

0 of 3 pass L1–L3. 8081-1 lists two models on the OMR (1409 and the 1449
alternate); 1409 was used, as chosen. Triage: `triage.md`, "Triage of
held-out 4".

## Held-out result 5 (Dec 24, after J17b and J20)

Chosen before any of them was checked or downloaded, from the full OMR set
list (1501 sets, read Dec 24) and the chosen sets' OMR pages (author, notes,
model ids). None was used in calibration, held-out 1–4 or the catch test, and
none will be used for tuning in the session that runs it.

| Set | OMR set:model | Why |
|---|---|---|
| 42122-1 Jeep Wrangler | 1361:1675 | Technic, 2021: a modern studless steered vehicle, the nearest to the rover; every Technic set so far was 2011 or older |
| 10185-1 Green Grocer | 867:999 | System, Modular Buildings 2008: a large detailed building, a theme not used before |
| 6195-1 Neptune Discovery Lab | 5818:1873 | System, Aquazone 1995: minifigs with gear, domes and small vehicles, a theme not used before |

Three authors, none of them the author of a held-out 3 or 4 set. The Harry
Potter sets were considered for the third place and passed over because
their OMR notes say the minifigs are missing. Each page lists one model. The
OMR notes for 10185-1 and 6195-1 say some parts are missing from the file.

Method as for held-out 1–4: the `holdout` Action on main, once, result
recorded unchanged below. The checker is c2f670c, the one AlphaBrick-Builds
pins; only `report.json` and this file have changed since.

Result, recorded unchanged (holdout Action on main 50e0949, which carries
checker c2f670c; raw output in `tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 42122-1 Jeep Wrangler | yes | 668 | FAIL: 7 blocking | L1 duplicate 2, L2 collision 4, L3 floating 1 | 0.8 s |
| 10185-1 Green Grocer | | 2405 | FAIL: 119 blocking | L1 rotation 20, L2 collision 43, L3 floating 56 | 1.7 s |
| 6195-1 Neptune Discovery Lab | | 501 | FAIL: 39 blocking | L2 collision 12, L3 floating 27 | 1.0 s |

0 of 3 pass L1–L3. 10185-1's file history shows a later edit by the author of
held-out 3's 6399-1 and held-out 4's 6397-1. Triage: `triage.md`, "Triage of
held-out 5".

**False alarms: 57 of 165 (34.5%), with 3 unsettled. Over the 10% target.**

| Set | Flags | False alarms | Model errors | Unsettled |
|---|---|---|---|---|
| 42122-1 | 7 | 0 (0%) | 7 | 0 |
| 10185-1 | 119 | 46 (39%) | 72 | 1 |
| 6195-1 | 39 | 11 (28%) | 26 | 2 |
| **all** | **165** | **57 (34.5%)** | **105** | **3** |

- 33 of the 57 are items the set leaves loose on purpose (fruit in crates,
  tools, letters). The model is right, so they count as false alarms
  (`known-limit`, J21), though blocking them until approved is by design. The
  choice was made after the run: it was first reported as 24 of 165 (14.5%) with
  36 unsettled.
- The other 24 (14.5%) are connection data that is missing or too narrow; none
  is a wrong checker rule. They were fixed after the run (7bf8bb6,
  `triage.md`, "Held-out 5 data fixes"), so held-out 5 is tuning data now and
  this rate is not measured again.
- 10 of the 24 are one cause, window panes and glass in the 60594 frame.
- The 3 unsettled are low-confidence calls (J17a). With all 3 against the
  checker, the rate would be 60 of 165 (36.4%).

## Held-out 6: the choice (Dec 25, before any download)

Drawn, not picked, so the choice can't favour the checker. From the OMR set list
(1501 sets, read Dec 24), without any set used before (calibration, held-out 1-5,
catch test), ordered by the SHA-256 of `held-out-6 <set number>`, the first of each group that
has at least 300 pieces and whose OMR page reports no missing parts:

| Group | Set | OMR set:model | Passed over |
|---|---|---|---|
| Technic, 2012 or later | 42022-1 Hot Rod (2014) | 331:357 | none |
| A theme not used before, 2010 or later | 21020-1 Trevi Fountain (Architecture, 2014) | 82:88 | none |
| A theme not used before, before 2010 | 7641-1 City Corner (City, 2009) | 1077:1278 | 612-1, 8150-1, 261-1: about 23, 55 and 164 pieces |

Themes counted as used: Technic, Star Wars, Town, Space, Pirates, Train, Castle,
Western, Modular Buildings, Aquazone, Airport; Duplo, Fabuland and figure themes
(Bionicle, Hero Factory, Belville) were left out. Three authors; two of them also made
earlier test sets (1621-1; 8081-1 and 8270-1).

The checker is b5ee6b2: J26 and the Dec 25 data checks. Method as for held-out 1-5:
the `holdout` Action on main, once, result recorded unchanged. A flag is a false alarm
when its cause is the checker, the data or a known limit (J10f), loose items
included (J21); a low-confidence call is unsettled (J17a). J26 warnings do not
block, so they are not flags, but they are counted beside the rate.

## Held-out result 6

Recorded unchanged (holdout Action on main c55c939, checker b5ee6b2; raw output in
`tests/calibration/holdout/`):

| Set | Technic | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|---|
| 42022-1 Hot Rod | yes | 414 | FAIL: 5 blocking | L2 collision 4, L3 floating 1 | 0.8 s |
| 21020-1 Trevi Fountain | | 730 | **PASS** | none | 0.6 s |
| 7641-1 City Corner | | 506 | FAIL: 12 blocking | L2 collision 1, L3 floating 11 | 1.1 s |

21020-1 is the first held-out set to pass L1-L3. No J26 warning came up in any of the three.

**False alarms: 5 of 17 (29.4%), none unsettled. Over the 10% target.**

| Set | Flags | False alarms | Model errors |
|---|---|---|---|
| 42022-1 | 5 | 2 | 3 |
| 21020-1 | 0 | 0 | 0 |
| 7641-1 | 12 | 3 | 9 |
| **all** | **17** | **5 (29.4%)** | **12** |

- 17 flags is a small sample (held-out 5 had 165): one flag moves the rate by 6
  points, and a 95% interval runs from about 13% to 53%. It can't show that the checker got
  better or worse than 34.5%, but the target is outside it.
- In flags per 1000 parts, false alarms went from 16 (57 in 3574 parts) to 3 (5 in
  1650). The sets differ, so this too is only an indication.
- Two are loose items J26 does not know by name: a pizza (a printed tile) and a
  bicycle standing beside the shop. Two are the same roof corner, left and right, where
  exactly joined parts overlap by a hair. One is missing data: a round 1 x 1
  brick between the four studs of a 6143.
- 7 of the 12 model errors are medium-confidence calls on parts 0.7 to 1 LDU off a joint
  (6) or out of a hand (1). The session that ran the set also judged it.
- Since Dec 25 (a9fabf4) set 6 is tuning data: the gap between four studs is on every
  unprinted brick, so the 3062b joins and 7641-1 has 11 blocking flags, not 12. The
  result above stays as recorded; the next fair measurement needs new sets. Triage: `triage.md`, "Triage of held-out 6".

## Held-out 7: the choice (Dec 29, before any download)

Drawn as held-out 6 was, with five sets instead of three for a steadier number. From
the same OMR set list (1501 sets, read Dec 24), without any set used before, ordered by
the SHA-256 of `held-out-7 <set number>`, the first of each group that has at least 300
pieces and whose OMR page reports no missing parts:

| Group | Set | OMR set:model | Passed over |
|---|---|---|---|
| Technic, 2012 or later | 42060-1 Roadwork Crew (2017) | 337:368 | none |
| Technic, before 2012 | 8865-1 Test Car (1988) | 1040:1241 | none |
| A theme not used before, 2010 or later | 3315-1 Olivia's House (Friends, 2012) | 314:1100 | 41615-1: 180 pieces |
| A theme not used before, before 2010 | 8156-1 Ferrari FXX 1:17 (Racers, 2008) | 1184:1466 | none |
| A theme used before, not Technic, any year | 6990-1 Monorail Transport System (Space, 1988) | 294:322 | 6428-1 and 4491-1: about 18 and 100 pieces |

Themes used before now include Architecture and City; Duplo, Fabuland and figure themes
stay out. Four authors; Philo made two of them. 6990-1 shares its monorail track and
train with 6399-1 (held-out 3), whose data gaps are fixed, so it is less fresh than the others.

The checker is e32697f (J34 and J35 in; the later commits change only the app). Method as for held-out 1-6:
the `holdout` Action on main, once, result recorded unchanged. A flag is a false alarm
when its cause is the checker, the data or a known limit (J10f), loose items
included (J21); a low-confidence call is unsettled (J17a). Loose-item warnings do not
block, so they are not flags, but they are counted beside the rate.

## Held-out result 7

Recorded unchanged (holdout Action on main fc32834, checker e32697f; raw output in
`tests/calibration/holdout/`):

| Set | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|
| 42060-1 Roadwork Crew | 365 | FAIL: 14 blocking | L2 collision 10, L3 floating 4 | 0.7 s |
| 8865-1 Test Car | 910 | FAIL: 23 blocking | L2 collision 20, L3 floating 3 | 1.3 s |
| 3315-1 Olivia's House | 728 | FAIL: 18 blocking | L2 collision 4, L3 floating 14 | 0.8 s |
| 8156-1 Ferrari FXX | 624 | FAIL: 22 blocking | L2 collision 22 | 0.7 s |
| 6990-1 Monorail Transport System | 1141 | FAIL: 60 blocking | L1 mirrored 41, L2 collision 4, L3 floating 15 | 3.1 s |

**False alarms: 85 of 137 (62.0%), none unsettled. Far over the 10% target.** 39 of
the 85 are one cable in 6990-1; without them it would be 46 of 98 (46.9%).

| Set | Flags | False alarms | Model errors |
|---|---|---|---|
| 42060-1 | 14 | 3 (21%) | 11 |
| 8865-1 | 23 | 4 (17%) | 19 |
| 3315-1 | 18 | 15 (83%) | 3 |
| 8156-1 | 22 | 6 (27%) | 16 |
| 6990-1 | 60 | 57 (95%) | 3 |
| **all** | **137** | **85 (62.0%)** | **52** |

| Cause of the false alarms | Flags |
|---|---|
| One cable, drawn as 39 stretched, mirrored pieces (993): the flexible list has "Electric Wire", not "Electric Cable" | 39 |
| Missing connection data: 2428 rack and 2426c01 winder (7), round parts between four studs (7), 4218b door rods (2), 97784 cupcake case (2) | 18 |
| Loose on purpose, not covered by J26 or J35: lift-off containers, a vehicle, a lawnmower, cutlery, a baking dish, food in a blender | 10 |
| Exact joints whose drawings overlap by a hair: 50967 slopes (6), wheel hub and suspension arm (4), two dishes (1) | 11 |
| Gears on a rack or track the drive-part list does not know (3), a chain tread round its sprockets (3), Friends hair on a head (1) | 7 |

- The rate is worse than sets 4-6. 72 of the 85 are in the monorail
  and the Friends house, mostly from kinds of part no earlier fix covered: cables, racks,
  containers, mini-doll kitchen items. The three vehicles alone give 13 of 59 (22.0%), also over the target.
- Per 1000 parts: 22.6 false alarms (12.2 without the cable), against 3.0 in held-out 6.
- 5 loose items warned instead of blocking (J26): 2 in 42060-1, 3 in 3315-1. None is a model error.
- 15 of the model errors and 11 of the false alarms are medium-confidence calls; none is low. The session that ran the
  set also judged it.
- In `verdicts.yaml` a false alarm that a rule or data change could still fix is `open` with "false alarm" in its
  note, as in held-out 6; those count as false alarms here.
- Since Dec 29 (16e4f6e) set 7 is tuning data: the cable, missing connection data, gear and figure-hair causes are
  fixed for the whole parts library, which clears 61 of the 85 false alarms and none of the 52 model errors
  (3315-1 18 to 9, 6990-1 60 to 8). The result above stays as recorded; the next fair measurement needs new sets.
- The same change clears 6 flags elsewhere: 3 in held-out 2 (10020-1, 6285-1) that had been judged model errors
  were missing undersides, 1 in held-out 5 (6195-1) had been left unsettled, and 2 are in a tuning model.
  Their recorded rates are not recounted. Triage: `triage.md`, "Triage of held-out 7".

## Held-out 8: the choice (Dec 29, before any download)

Drawn as held-out 7 was, with ten sets instead of five, because one odd model swung that
rate (Jarret's go-ahead, Dec 29; held-out runs pause after this one). From the same OMR set
list (1501 sets, read Dec 24), without any set used before, ordered by the SHA-256 of
`held-out-8 <set number>`: the first two of each group that have at least 300 pieces and
whose OMR page reports no missing parts. Where a page has several models, its first.

| Group | Set | OMR set:model | Passed over |
|---|---|---|---|
| Technic, 2012 or later | 42123-1 McLaren Senna GTR (2021) | 1363:1678 | none |
| | 42043-1 Mercedes-Benz Arocs 3245 (2015) | 53:57 | 42071-1, 42044-1: 171 and 113 pieces |
| Technic, before 2012 | 8868-1 Airtech Claw Rig (1992) | 335:1411 | 8826-1: 95 pieces |
| | 8274-1 Combine Harvester (2007) | 850:969 | none |
| A theme not used before, 2010 or later | 31313-1 Mindstorms EV3, Spike3r (2013) | 1018:1215 | 41605-1, 41634-1, 41594-1, 40782-1 (299), 41493-1, 75892-1, 30542-1, 6911-1, 40273-1, 41502-1: under 300 pieces; 75953-1: missing parts |
| | 31038-1 Changing Seasons (Creator, 2015) | 204:1391 | 40195-1, 41072-1: under 300 pieces; 21302-1: missing parts |
| A theme not used before, before 2010 | 733-1 Universal Building Set, Factory and Truck (1980) | 1453:1820 | 4838-1, 1869-1, 4019-1: under 300 pieces |
| | 4955-1 Big Rig (Creator, 2007) | 1394:1724 | none |
| A theme used before, not Technic, any year | 6389-1 Fire Control Center (Town, 1990) | 376:409 | 3740-1, 6035-1, 30103-1, 2846-1, 60101-1, 3931-1: under 300 pieces |
| | 60216-1 Downtown Fire Brigade (City, 2019) | 1115:1323 | none |

Themes used before now include Friends and Racers. Piece counts are from set databases and,
for the small sets passed over, partly from memory of them. Four of the ten are by Philo.

The checker is 16e4f6e (J42 in). Method as for held-out 1-7: the `holdout` Action on main,
once, result recorded unchanged. A flag is a false alarm when its cause is the checker, the
data or a known limit (J10f), loose items included (J21); a low-confidence call is unsettled
(J17a).

## Held-out result 8

Recorded unchanged (holdout Action on main 9b33f1f, checker 16e4f6e; raw output in
`tests/calibration/holdout/`):

| Set | Parts | Result | Blocking by code | Time |
|---|---|---|---|---|
| 42123-1 McLaren Senna GTR | 825 | FAIL: 8 blocking | L2 collision 5, L3 floating 3 | 1.2 s |
| 42043-1 Mercedes-Benz Arocs 3245 | 7324 | FAIL: 70 blocking | L1 duplicate 2, L2 collision 57, L3 floating 11 | 29.5 s |
| 8868-1 Airtech Claw Rig | 3354 | FAIL: 426 blocking | L1 rotation 401, L2 collision 23, L3 floating 2 | 11.5 s |
| 8274-1 Combine Harvester | 1140 | FAIL: 21 blocking | L2 collision 17, L3 floating 4 | 1.7 s |
| 31313-1 Mindstorms EV3, Spike3r | 3360 | FAIL: 13 blocking | L2 collision 5, L3 floating 8 | 29.3 s |
| 31038-1 Changing Seasons | 545 | FAIL: 3 blocking | L2 collision 1, L3 floating 2 | 1.0 s |
| 733-1 Universal Building Set, Factory and Truck | 363 | FAIL: 15 blocking | L3 floating 15 | 0.9 s |
| 4955-1 Big Rig | 548 | FAIL: 7 blocking | L2 collision 7 | 1.1 s |
| 6389-1 Fire Control Center | 639 | FAIL: 112 blocking | L2 collision 59, L3 floating 53 | 1.7 s |
| 60216-1 Downtown Fire Brigade | 1403 | FAIL: 42 blocking | L1 duplicate 1, L2 collision 4, L3 floating 37 | 6.4 s |

**False alarms: 481 of 717 (67.1%), 6 unsettled. Far over the 10% target.** 401 of the
481 are the drawn cable and two rubber bands of 8868-1; without them it would be 80 of 316 (25.3%).

| Set | Flags | False alarms | Model errors | Unsettled |
|---|---|---|---|---|
| 42123-1 | 8 | 2 (25%) | 6 |  |
| 42043-1 | 70 | 12 (17%) | 54 | 4 |
| 8868-1 | 426 | 402 (94%) | 24 |  |
| 8274-1 | 21 | 2 (10%) | 19 |  |
| 31313-1 | 13 | 6 (46%) | 7 |  |
| 31038-1 | 3 | 2 (67%) | 1 |  |
| 733-1 | 15 | 3 (20%) | 12 |  |
| 4955-1 | 7 | 6 (86%) | 1 |  |
| 6389-1 | 112 | 9 (8%) | 101 | 2 |
| 60216-1 | 42 | 37 (88%) | 5 |  |
| **all** | **717** | **481 (67.1%)** | **230** | **6** |

| Cause of the false alarms | Flags |
|---|---|
| A cable (122) and two rubber bands (279) in 8868-1, drawn as stretched pieces: J42 taught the checker that such a cable may be mirrored, not that it may be stretched | 401 |
| Loose on purpose, not covered by J26 or J35: water shots (14), flame dishes (5), sliding flames (3), balls in a magazine (3), hoppers (2), vehicles, a crane on rails, a remote control, a letter and others (8) | 35 |
| Missing connection data: flames in a dish's hollow studs (10), roller door slats in grooved bricks (9), shock absorbers (3), pneumatic cylinders (2), an EV3 motor hub (1), a pin stud in a plate's tube (1) | 26 |
| Exact joints whose drawings overlap by a hair: shock absorbers (6), 50967 slopes (4), 30360 cylinders (2), dishes on a valve wheel (2), two cross blocks (1) | 15 |
| Joined in the whole model, loose only in its sub-model | 3 |
| A gear on a turntable (J8b) | 1 |

- Without the stretched pieces, the share falls from 46.9% in set 7 (without its cable) to 25.3%, and false alarms
  per 1000 parts from 12.2 to 4.1. The models differ too, so this is a hint that J42 carried over, not proof.
- The three models with the most real mistakes, 6389-1 (101), 42043-1 (54) and 8868-1 (24), give 179 of the 230 model errors.
- Per 1000 parts: 24.7 false alarms and 11.8 model errors. The part counts of 42043-1, 8868-1 and 31313-1 include
  the pieces of their hoses and cables, which lowers both.
- 24 of the false alarms and 63 of the model errors are medium-confidence calls. The 6 unsettled are two hub caps
  (6389-1) and four overlaps at the cabin roof (42043-1). The session that ran the set also judged it.
- In `verdicts.yaml` a false alarm that a rule or data change could still fix is `open` with "false alarm" in its
  note, as in held-out 6 and 7; those count as false alarms here.
- Since Dec 29 (2c998cf) set 8 is tuning data: the stretched pieces (401) and the missing connection data (26, and 4 hairline
  overlaps that go with it) are fixed (`triage.md`, "Held-out 8 fixes"). The rates above stay as run. Held-out runs pause here (Jarret, Dec 29).

## False alarms per 1000 parts (J32, Dec 25)

The share of flags depends on how many real mistakes a model has: a clean model has
few flags, so one false alarm weighs more. From held-out 6 on, both numbers
are quoted: the share, which keeps its 10% target, and false alarms per 1000 parts,
which has no target.

| Held-out | Parts | Flags | False alarms | Share | False alarms per 1000 parts | Model errors per 1000 parts |
|---|---|---|---|---|---|---|
| 1 | 2927 | 699 | 613 | 87.7% | 209.4 | 25.3 |
| 2 | 5486 | 182 | 66 | 36.3% | 12.0 | 18.8 |
| 3 | 1634 | 123 | 37 | 30.1% | 22.6 | 52.6 |
| 4 | 2406 | 123 | 17 | 13.8% | 7.1 | 44.1 |
| 5 | 3574 | 165 | 57 | 34.5% | 15.9 | 29.4 |
| 6 | 1650 | 17 | 5 | 29.4% | 3.0 | 7.3 |
| 7 | 3768 | 137 | 85 | 62.0% | 22.6 | 13.8 |
| 8 | 19501 | 717 | 481 | 67.1% | 24.7 | 11.8 |

Parts and flags are those of each official run; verdicts are as of Dec 25 (J21
applied). Unsettled flags are not counted as false alarms: 12, 13, 0, 13 (low
confidence, counted as model errors here), 3, 0, 0 and 6. Sets 1-5 are the checker as it was
then, before their fixes. Set 6's models also have far fewer mistakes, so its low
number is partly the models, not only the checker.

## False alarms per held-out set (J10f, Dec 16)

**Since this table (J21, Dec 24):** items a set leaves loose on purpose count as
false alarms. Re-judging sets 1–4 moved 7 flags from model error: held-out 4's
6769-1 6 (a barrel on its side, three round bricks in its mouth, two rifles
leaning on a door) and held-out 2's 6285-1 1 (a musket lying in the jolly boat).
With the 2 flags J17b cleared, held-out 4 is 17 of 123 (13.8%), over the
target, not the 7.3% below. Its 13 low-confidence model calls (J17a) still count
as model errors here; with them against the checker it would be 24.4%.

The share of a held-out run's blocking flags whose verdict is
`checker-fixed`, `data-fixed` or `known-limit`: the checker's fault, not the
model's. `open` flags are shown beside, not counted. Each flag of the
official run (`tests/calibration/holdout/<set>.json`) is matched to its
entry in AlphaBrick-Builds `models/<slug>/verdicts.yaml` by code and parts,
as the app does. The verdicts are as of the J10g cleanup pass (Dec 16,
AlphaBrick-Builds 6ec3a9e); every flag matched an entry.

| Held-out | Set | Flags | False alarms | Model errors | Open |
|---|---|---|---|---|---|
| 1 (Dec 12) | 8258-1 | 654 | 588 (90%) | 54 | 12 |
| | 374-1 | 29 | 13 (45%) | 16 | 0 |
| | 928-1 | 16 | 12 (75%) | 4 | 0 |
| | **all** | **699** | **613 (87.7%)** | **74** | **12** |
| 2 (Dec 13) | 8110-1 | 48 | 18 (38%) | 30 | 0 |
| | 6285-1 | 106 | 25 (24%) | 52 | 29 |
| | 10020-1 | 28 | 6 (21%) | 22 | 0 |
| | **all** | **182** | **49 (26.9%)** | **104** | **29** |
| 3 (Dec 14) | 6399-1 | 119 | 36 (30%) | 83 | 0 |
| | 8270-1 | 2 | 1 (50%) | 1 | 0 |
| | 6080-1 | 2 | 0 (0%) | 2 | 0 |
| | **all** | **123** | **37 (30.1%)** | **86** | **0** |
| 4 (Dec 15) | 8081-1 | 7 | 0 (0%) | 7 | 0 |
| | 6397-1 | 28 | 8 (29%) | 18 | 2 |
| | 6769-1 | 88 | 1 (1%) | 87 | 0 |
| | **all** | **123** | **9 (7.3%)** | **112** | **2** |

By kind, false alarms: held-out 1 596 checker-fixed (588 of them the
8258-1 hose segments) and 17 data-fixed; held-out 2 22 checker-fixed, 26
data-fixed and 1 known limit; held-out 3 36 data-fixed and 1 known limit;
held-out 4 8 data-fixed and 1 known limit.

Held-out 4 is at 7.3%, under the 10% target, not the 19% (23 of 123) in
J10f. That figure counted triage's data and checker causes; the data checks
then found 2400's doors (4) and 3856's shutters (4) to be the model's, and
the cleanup pass settled the 2 toggle joints in 8081-1 as model. Only
held-out 4 was scored fresh: sets 1–3 were tuned on before their verdicts
were written, so their rates are a record, not the measure. The 43 flags
still open (37 entries) would move the rates by at most 1.7 points (held-out
1), 15.9 (held-out 2) and 1.6 (held-out 4) if all went to the checker.
