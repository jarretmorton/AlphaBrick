# Triage of blocking issues (Dec 12)

Every blocking issue in the failing calibration sets, the held-out sets and
Serpent Island is sorted into one of three causes:

- **model**: the file is wrong: an overlap, or a part placed off its connection.
- **checker**: the model is right but the checker judges it wrongly (a rule, a
  tolerance or a bug).
- **data**: missing data: a Studio-only part or colour, or connection data
  absent from (or wrong in) the Shadow library.

No checker rule was changed for this. The evidence comes from
`scripts/triage.ts`, which runs the checker unchanged and then measures each
group:

- **clears at**: the smallest inset at which a colliding pair stops colliding.
  This is the overlap depth.
- **gap**: the mesh distance from a floating group to the rest of the model.
- **nearest snap pair**: the closest pair of connection points that did not
  connect, and the test it failed. The tests are lateral offset, axis angle,
  axial overlap and section shape.
- **matrix**: a skewed matrix's axis lengths and cosines.

Raw output:
- `tests/calibration/triage/<set>.txt`, from the holdout Action on the current
  official library and Shadow library.
- Serpent Island: `triage/serpent-island.txt` on AlphaBrick-Builds branch
  `claude/relaxed-bohr-re40er`, run by its triage workflow on the same
  libraries.

The calibration sets were checked library-first, as `calibrate.ts` does.
The held-out sets and Serpent Island were checked embedded-first, as
`brick check` does. The blocking counts match the published runs exactly.

A "group" is one cause. "×N" counts the blocking reports it accounts for. A
floating group is reported once for the main model and again for each
submodel that contains it, and N includes those repeats. Confidence:
**H** (high: measured and unambiguous), **M** (medium: consistent pattern,
not checked against geometry), **L** (low: best reading of the evidence).

## Totals

| Set | Blocking | model | checker | data |
|---|---|---|---|---|
| 7140-1 | 18 | 6 | 4 | 8 |
| 10174-1 | 96 | 37 | 10 | 49 |
| 8259-1 (Technic) | 13 | 0 | 13 | 0 |
| 1972-1 (Technic) | 463 | 0 | 459 | 4 |
| held-out 8258-1 (Technic) | 654 | 23 | 606 | 25 |
| held-out 374-1 | 29 | 0 | 27 | 2 |
| held-out 928-1 | 16 | 4 | 10 | 2 |
| Serpent Island | 158 | 83 | 61 | 14 |
| **all** | **1447** | **153** | **1190** | **104** |

989 of the 1190 checker errors are one cause: flexible tubing built from
scaled or mirrored segments (1972-1, 8258-1). Repeated reports of the same
floating group make up 348 of the 1447.

## 8259-1 Mini Bulldozer (13)

- checker ×12 H: 4019 Gear 16 × 3873 chain tread links, clears at 1–1.5 LDU. A sprocket's teeth sit inside the tread; LDraw draws meshing teeth interpenetrating.
- checker ×1 H: 3647 Gear 8 × 4716 worm gear, clears at 0.75. Meshing teeth.

## 1972-1 Go-Cart (463)

- checker ×128 H: L1 "not a rotation". Every one is 71533k03 "Technic Pneumatic Tube Segment", axis lengths 1 / 3.991 / 1, cosines 0: a segment stretched along its length, which is how LDraw draws a hose. Not skewed.
- checker ×328 H: L3 floating single segments of 71533k03 (120 groups plus 208 repeats), gaps of 1.05–1.87 LDU to the next segment. The segments have no connection data and chain only by contact (≤ 0.5 LDU).
- checker ×2 H: L3 71533k01 tube ends, 2.49 LDU from the first segment. Same cause.
- checker ×1 M: L3 wheel submodel. Two 3482 rims are held together only by the axle in the parent model, so the submodel on its own has two bodies (the nearest snap pair is two coaxial female axle holes, "same gender F").
- data ×4 M: L3 3651 connector plus hose (2 groups plus 2 repeats). The connector's stud sits 14.14 LDU, half a stud diagonally, from 3034's anti-studs: it is in the tube under a 2-wide plate, which the Shadow data does not model.

## 7140-1 X-wing Fighter (18)

- model ×6 L: L2 3298 slope and 30364 hinge bricks × 30360 cylinder (both wings), clears at 0.75–1. Overlap under 1 LDU, with no rounded rotations in the file.
- checker ×1 H: L3 cascade. 105 of the 109 parts of the support vehicle are reported floating because 4 of its parts float. Without them it is not a whole submodel, so the separate-model rule no longer applies.
- data ×2 M: L3 landing gear bow (3665 and 4 more). 3665's stud is 14.14 LDU from 2445's anti-studs, in the tube under a 2-wide plate (as in 1972-1).
- checker ×3 L: L3 two 3003 bricks on their side inside 4854's open centre (axis |cos| 0 to every neighbour, gap 0). A friction fit with no connector, which the checker cannot model.
- data ×6 M: L3 4593 control sticks in 4592 bases, finger axes 2.00 LDU apart. Each stick is tilted 8°, and the Shadow file puts the finger snap at the part origin. If the pivot sits about 14 LDU from the origin, the tilt moves the origin 14 × sin 8° ≈ 2 LDU, so the snap is not at the pivot.

## 10174-1 Imperial AT-ST UCS (96)

- model ×17 M: L2 plates, wings, bricks and axles in the angled armour and leg submodels (44, 50, 56, 57, 60, 66, 77) overlapping, clears at 0.75–3. The file has 403 rounded-rotation warnings, so positions drift.
- model ×2 H: L2 3009 / 3010 bricks × 3020 plate (root line 433), clears at 8 and > 8: a real misplacement.
- model ×7 L: L2 41749 / 41750 slopes × 2817 (×4), 2445 × 3068b, and 42445 × 3937 / 3023, clears at 0.75. Overlaps under 1 LDU.
- checker ×10 M: L2 axle or bar inside its own hole: 32271 × 32073 ×4, 3895 × 6587, 3941 × 3707, 32013 × 4519, 4095 × 4589 ×3, clears at 0.75–1. LDraw draws these nominal fits touching or overlapping.
- data ×7 M: L3 wings under 6134 Hinge 2x2 Top (groups 1, 18, 19). 6134 has studs on top but no anti-stud snaps underneath, only the hollows of its studs.
- data ×14 M: L3 wings and brackets on 41239 beams through 4274 half pins (groups 3, 4, 5). Every instance is 4.00 LDU short along the axis: the Shadow stud-end position on 4274 looks offset.
- data ×21 M: L3 4740 dish on 6141 round plate (8 instances plus repeats). 6141 sits 14.14 LDU, half a stud diagonally, from 44728's studs: the round 1×1 between four studs, not in the Shadow data.
- data ×3 L: L3 2412b / 43722 under 32064a. Its stud-blocker underside has no anti-stud snaps (axial −4.00).
- data ×4 M: L3 30516 turntable base (no stud or anti-stud snaps, only six R4 bars) and the embedded turntable top `10174 - 30658.dat`.
- model ×3 M: L3 submodel 19 (2817, 3660 and others) 0.66–1.05 LDU off the stud grid: rounded rotations.
- model ×8 L: L3 wings in submodels 60 / 66, axial offsets of −3.88 / −4.02 / −12 to neighbouring plates (not exact multiples): rotation drift.

## held-out 8258-1 Crane Truck (654)

- checker ×531 H: L1 mirrored, scaled references to `8258 - ls70.dat` ×491, `ls41.dat` ×38 and `ls40.dat` ×2. The file defines these hose segments itself (no description); determinants run from −1.7 to −10.9, i.e. stretched and mirrored segments.
- model ×1 L: L1 3713 bush mirrored (det −1). The bush is symmetric, so this is harmless but not a real part.
- model ×2 H: L1 32062 and 2853 sheared: axis lengths 1, but two axes at cosine 0.122 (7°).
- checker ×46 H: L2 meshing drive parts (gears 4019, 6542a, 6589, 32269, 32270, 3647, 3648b, 76019, rack 64781, differential 62821, driving rings 6539 / 32187 / 6641), clears at 0.75–1.5.
- checker ×29 M: L2 axle or pin inside its own hole (cross blocks 32184 / 6536, liftarms, beams, 2817, turntables 48168 / 48452, joiners, universal joint), clears at 0.75–1.5.
- model ×6 M: L2 Technic beams overlapping beams (32524 × 32278 / 41239 / 64179 / 62462), clears at 1.5–3.
- model ×4 L: L2 3957a antenna × 64681 / 64393 fairings, and 44294 × 4519 axles end to end, clears at 0.75–1.
- data ×16 M: L3 axles through 61904, and pins in rack 64781 (groups 1–4, 23–25, 35). Each is exactly 10.00 LDU (half a hole pitch) from the hole axis: the hole positions in their connection data look offset.
- data ×4 L: L3 4519 axle into 6536 cross block, lateral 10.00. Same pattern.
- data ×3 L: L3 32524 beam against 32278, whose data has a 280 LDU square male section (S10×280).
- data ×2 L: L3 6539 driving ring on an axle ("section shapes incompatible"): its real partner, 32187, has no matching A10 profile.
- model ×10 M: L3 pins and axles 1.00–4.00 LDU off their holes (2780 at 1.74, 4519 at 1.00, 3749 at 4.00, 6558 at 1.00).

## held-out 374-1 Fire Station (29)

- checker ×6 M: L3 minifig tools (3837 shovel, 3835 handaxe, 3841 pickaxe), 0.62 LDU from the 3820 hand clip axis. The lateral limit is 0.6.
- checker ×3 M: L3 the three minifigs reported floating without their tool (a cascade of the line above).
- checker ×2 H: L3 3022 plate on a 3062b stud. 3022's centre socket is "S16" (square, radius 16), and `compatible()` compares radii before shape, so a square socket never takes a round stud. Bug.
- checker ×8 M: L3 3854 panes in 3853 windows, finger axes 1.00–1.41 LDU apart.
- checker ×8 M: L3 3644 doors in 3581 shutter holders, finger axes 1.00 LDU apart. Panes, doors and the Serpent Island chest lid all show the same 1.00 offset, in files from three authors: a fingers (FGR) placement or tolerance problem, not 16 model errors.
- data ×2 L: L3 3144 antenna, 14.14 LDU from 3030's studs: the round base between four studs.

## held-out 928-1 Space Cruiser and Moonbase (16)

- model ×2 L: L2 3020 / 3034 plates × 3940 support, clears at 1.
- model ×2 L: L3 that 3940, 10.00 LDU (half a stud) off the plates' anti-studs. Most likely misplaced. The other reading is stud holders the data lacks.
- checker ×1 H: L3 cascade. 88 of the 90 parts of the base and space buggy are reported floating because of the two groups below.
- checker ×9 M: L3 minifig torch / radio in the hand clip, 0.61–0.62 LDU (groups 6–8 plus repeats), and the two minifigs reported without them (groups 2, 3).
- data ×2 M: L3 3062b round brick, 14.14 LDU from 3032's studs: between four studs.

## Serpent Island (158; AlphaBrick-Builds models/serpent-island, built in Studio)

- data ×5 H: L1 unresolved Studio-only printed parts: bl_2431pb848, bl_3626cpb1004, bl_28621pb0171, bl_14769pb640, bl_973pb4839.
- data ×1 H: L1 unresolved 3626cpb2145, a printed head that is not in the LDraw library.
- data ×1 M: L1 unresolved 4790b, a BrickLink-style number with no LDraw file of that name.
- data ×1 H: L1 colour 100167, a Studio colour code on 24866 that is not in LDConfig.
- model ×6 H: L2 68013 half cylinder × 87087 / 3005 / 85080 on the dock, clears at 3–4: a real overlap.
- model ×8 M: L2 decorations resting inside each other (arch × spines, barrel × fish, chest × tile and gem, slope × crab, 87087 × 95188, fish × fish, chest × fish), clears at 0.75–1.5. 95188's library file is marked "Needs Work".
- model ×2 M: L3 62-part group, tilted 45° to its neighbours (|cos| 0.707): it rests on studs without a hinge.
- model ×3 M: L3 hinge-plate and clip assemblies 1.46 LDU off the grid (29 parts), and 3023 / 3020 slopes 4.00 LDU (half a plate) high (10 parts).
- data ×6 M: L3 helmets and hair on 76382 heads, all exactly 12.00 LDU off the head stud axially (3 heads). The head data looks offset.
- model ×64 M: L3 loose or posed decorations and accessories not attached in the file: gems in goblets, fish, snakes, swords out of their clip, items inside barrels and chests, posed minifig arms and heads 1.9–4.6 LDU apart, a dog, a tile, a round brick and hips 1.0–1.2 LDU off.
- checker ×5 M: L3 4738a / 4739 chest lid, finger axes 1.00 LDU apart (as in 374-1).
- checker ×10 M: L3 64647 / 37775 flames in 85861 / 64644 open studs, "section shapes incompatible". The bar end (R4) should fit the open stud (R4); the section pairing looks wrong.
- checker ×2 H: L3 3068b tile centre socket "S16" on a stud: the same square-socket bug as 374-1.
- checker ×44 M: L3 groups that float only inside their own submodel and are connected in the full model (72 parts: sand bottom, sand top, ruin floor, cave, cargo, beach…). Studio submodels here are areas, not sub-assemblies, so the per-submodel connectivity rule misreads them.

## Proposed checker changes, ranked (not made; for Jarret)

Ranked by blocking reports removed, then by risk. "Removes" is an estimate
from the evidence above, not a measured run. Two caveats:
- Changes 2, 3 and 6 rest partly on held-out sets (8258-1, 374-1, 928-1). If
  any of them is adopted, those sets become tuning data, and a new held-out
  set is needed.
- Every change below is a rule change. Each needs its own commit and a full
  calibration re-run.

1. **Flexible segment chains (L1, L3).** Allow scaled and mirrored
   placements of flexible-segment parts: description "Pneumatic Tube
   Segment", "Hose", "Rubber Band", or segment files a file defines for
   itself and places scaled (`8258 - ls70.dat`). Treat a run of such
   segments as one flexible body whose ends must connect, rather than
   checking each segment against its neighbour.
   - Removes about 989 (1972-1: 458, 8258-1: 531).
   - Risk: a broken hose still passes if its ends connect.
2. **Meshing drive parts (L2).** Compare gear, rack, worm, tread, clutch and
   driving-ring pairs at the compliant inset (2 LDU) instead of 0.5.
   - Removes about 59 (8259-1: 13, 8258-1: 46).
   - Risk: low. Real gear clashes are deeper than 2 LDU.
3. **Nominal fits (L2).** Compare pairs that L3 finds connected (axle in an
   axle hole, pin in a pin hole, bar in a bar hole) at the compliant inset.
   - Removes about 39 (10174-1: 10, 8258-1: 29).
   - Risk: low. It needs L3's edges before L2, so L2 and L3 run in the other
     order.
4. **Report each cause once (counting only, pass/fail unchanged).**
   - Drop the submodel-level report of a group already reported for the main
     model (348 repeats across these sets).
   - When a separate model is whole except for its floating parts, report
     only those parts. This covers the 105-, 88- and minifig-sized cascades.
   - Risk: none to correctness.
5. **Square-socket bug in `compatible()` (L3).** A square (S) female should
   take any male that fits inside it. Today the radius check runs before the
   shape check, so S16 never matches a round stud. Also check the section
   pairing for multi-section males: the flame-in-open-stud cases.
   - Removes 4 for certain, and probably 10 more (374-1, Serpent Island).
   - Risk: low. It is a bug fix.
6. **Hand clip lateral tolerance (L3).** Every OMR minifig tool sits 0.61–0.62
   LDU from the 3820 clip axis. Either give clips a lateral tolerance of 0.75,
   or correct the clip position in a `connections/` override for 3820.
   - Removes about 18 (374-1, 928-1; includes cascades).
   - Risk: low. Prefer the override if the 0.62 comes from the data.
7. **Submodel connectivity for imported models (L3; changes a plan rule).** A
   group that floats only inside its own submodel and is connected in the
   full model would warn instead of block, at least for Studio files (author
   "Studio"). The plan's "one connected body per model and submodel" assumes
   submodels are sub-assemblies.
   - Removes 44 on Serpent Island.
   - Jarret's decision: it changes D-level behaviour.
8. **Fingers (FGR) 1.00 LDU offsets (investigate first).** Doors, panes and
   chest lids from three authors all show 1.00–1.41 LDU between finger
   axes. Compare the parts' geometry with the Shadow FGR positions before
   choosing between a tolerance and data overrides.
   - About 21 (374-1: 16, Serpent Island: 5).
9. **Connection data overrides (data, not rules).** Add `connections/`
   override files (CC BY-SA, like the spike set) for:
   - studs into the tubes under 2-wide plates (6 reports);
   - round 1×1 parts between four studs (25);
   - 6134 / 2817 / 32064a undersides (10);
   - 4274 stud end (14);
   - 30516 turntable (4);
   - 76382 heads (6);
   - the 4593 control-stick pivot (6);
   - 61904 / 64781 / 6536 hole positions (20).
   Each needs a geometry check before it is written. About 91.
10. **Studio names and colours (data).** Map Studio-only parts (bl_*, Studio
    prints) to their base LDraw part with a warning, and Studio colour codes
    to the nearest LDConfig colour with a warning.
    - Removes 8 on Serpent Island. The model stays draft.

What the model errors say about the target: after changes 1–6, the
remaining blocks in the calibration and held-out sets would be mostly
sub-1 LDU overlaps and offsets from rounded matrices (10174-1), plus missing
connection data. Whether a 1 LDU inset should hide sub-1 LDU overlaps is a
separate tuning decision, and no change is proposed for it here.
