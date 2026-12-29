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

# Triage of held-out 2 (Dec 14)

Held-out 2 is 8110-1, 6285-1 and 10020-1 (pre-registered in `README.md`). It
is triaged the same way as above: no rule changed, evidence from
`scripts/triage.ts` in `tests/calibration/triage/<set>.txt` (holdout Action,
commit 02ab7c6, current official and Shadow libraries, embedded first). The
counts match the published held-out 2 result. Nothing below is fixed yet.

## Totals

| Set | Blocking | model | checker | data |
|---|---|---|---|---|
| 8110-1 Unimog (Technic) | 48 | 14 | 24 | 10 |
| 6285-1 Black Seas Barracuda | 106 | 48 | 18 | 40 |
| 10020-1 Santa Fe Super Chief | 28 | 15 | 2 | 11 |
| **all** | **182** | **77** | **44** | **61** |

A new cause dominates the data column: 36 of the 61 come from part files a
model embeds under its own name (`6285 - 2540.dat`, `8110 - 3941.dat`). The
Shadow library is looked up by file name, so these copies of official parts
get no connection data and no description.

## 8110-1 Mercedes-Benz Unimog U 400 (48)

- model ×2 H: 58120 PF medium motor placed twice at the same spot (L1 duplicate, and L2 clears at 8).
- model ×5 M: 3749 axle pins 0.63–2.20 LDU off their holes in 6536 / 32014 (3 L3), and the same pins overlapping 6536 (2 L2, clears at 0.75–1).
- model ×7 L: L2 panels 64391 / 64683 × 3021 / 41239 (×3), 63869 × 32271 (×2, 1.9 LDU thin), L3 32278 0.70 off 87083 and 3021 2.00 off the stud grid on 4282.
- checker ×4 M: L2 92909 portal hub inside 44772 rim (×4), clears at 0.75. The hub is pinned into the rim; LDraw draws them touching.
- checker ×5 M: L2 Technic nominal fits the #3 rule does not cover (32316 × 3713, 32316 × 55013, 47223a-f1 × 32013, 3673 × 32278, 4519 × 59443), clears at 0.75–1.5.
- checker ×4 M: L2 ball joints: 6628 towball in 2739a steering link (×2), 62520 / 4519 in 92910 ball joint. Ball snaps are not cylinders, so #3 never treats them as fits.
- checker ×1 M: L2 48168 turntable top × 3647 gear: meshing teeth, but "Turntable" is not in the drive-part list.
- checker ×8 M: 165 pneumatic tube ends overlapping each other and their ports (2444, 99021, 47224) (7 L2, clears at 0.75–1), and one tube end 11 LDU from the next (L3). Tube ends are not segments, so #1 does not cover them.
- checker ×2 M: L3 stickers 4622303c / d, 0.90 and 1.60 LDU off the 64782 panel. Stickers have no connection data and are too far for contact.
- data ×6 H: embedded copies `8110 - 33299.dat` (×2 L2 with 6536), `8110 - 32269.dat` (×2 L2 with 62821 differential: meshing, but no description, so not a drive part), `8110 - 3941.dat` (×2 L3: 2654 dish 14.14 LDU off, nearest snaps are the copy's primitive-derived ones).
- data ×4 L: L3 CV joint 32494 / 92906 (no aligned snap pair), 59443 1.00 off the 47223a-f1 valve axle, 32013 next to 32526 with only female snaps, and the 2947a pneumatic cylinder 1.15 off its axle.

## 6285-1 Black Seas Barracuda (106)

- model ×28 M: 3062b round bricks on the 3633 fence rails tilted 21–32° to each other (|cos| 0.848 / 0.934): 20 L3 floating, 8 L2 (clears at 0.75–1). The author bent a straight row into a curve; real bricks cannot sit like that.
- model ×8 H: deep L2 overlaps: 3935 / 3936 wings × 4475 (clears at 6), 4070 × 3040b (6), 3710 × 2538a mast top (3), and the 3040b slope misplaced against 3008 / 3455 (×3 L2, clears at 0.75–1, and 1 L3, axial −4.00).
- model ×12 M: L2 4287a × 4475 (×2), 3023 × hinge plates 4504 / 4507 (×2), 4589 cones sunk 1 LDU into 3666 (×2 L2, ×2 L3); L3 3048a 4.00 off, 3460 gap 2.43, a pirate minifig 1.00 off the 3036 studs, and a 3068bp30 map tile held in a hand (no clip on a tile).
- checker ×14 M: soft parts. Sails `6285 - u9494p01c01 / u9495p01c01 / u9496p01c01` (unofficial cloth, embedded, no description) × 3184 towball plates and each other (×9, clears at 0.75, one at 4); 2541 rubber rigging × 4286 / 2539 / 3023 (×4, 0.75); embedded rope × 4208 winch (×1, 2).
- checker ×4 M: L2 nominal fits of non-cylinder or long joints: 4738b / 4739 chest lid fingers (×2, clears at 2), 2537 mast in 4844b base (×2, 1.5).
- data ×30 H: embedded copies with no connection data: `6285 - 2540.dat` handles that 2335 flags clip onto (11, including 2 groups with a 3031), `6285 - 3937.dat` hinge bases (8: 7 L3, 1 L2 with 3938), `6285 - 4865a.dat` panels (4), `6285 - 3660a.dat` slopes (4, "same gender M": only primitive-derived studs), `6285 - 2551.dat` jolly boat (2: oar and antenna), `6285 - 2532.dat` (1).
- data ×10 L: 3062b on the cannon 2533c01 (4, one group plus 3 repeats), 6141 on 4032a (3, axial 0.00), 4728 on the 4070 headlight hole (2, axial 0.00), 2541 rigging 1.00 off the 2539 clip axis (1).

## 10020-1 Santa Fe Super Chief (28)

- model ×12 H: one arch section placed 2.00 LDU off the stud grid: 3023 / 3795 / 3021 / 6005 / 3068b overlapping (11 L2, clears at 1–1.5) and the 6-part group it forms (1 L3, lateral 2.00).
- model ×3 H: 2412a grille tile sunk into the 4093c train base (L2, clears at 4), overlapping 2434 (L2, clears at 1) and 9.98 off its stud (L3).
- data ×4 M: 73092 magnet couplings in 2920 train bogies, finger axes 1.27 LDU apart (two 22- and 12-part cascades plus the two couplings). Same pattern as J4 #8: check 2920 / 73092 geometry against the Shadow FGR first.
- data ×4 M: 3818 / 3819 arms (with 3820 hands) 0.99 LDU off the 973p82 torso arm sockets, all four arms of both minifigs alike. Like the 3820 hand, a torso or arm reshape in the library may have moved the sockets.
- data ×3 L: 112 (R4.5 / R4 pin) in the 2555 clip, 2.24 off (one 59-part cascade plus 2).
- checker ×2 M: 4092a wheel holder in 4093c train base, "section shapes/radii incompatible" (male R6x8 L6.5x2 into female R6x8 R8x4).

## Clusters, ranked (held-out 2; not fixed, for Jarret)

Ranked by count. Counts are from the evidence above, not measured runs.
Adopting any fix makes held-out 2 tuning data; the next held-out set runs
after the approved fixes are in.

1. **Model errors other than the tilted rail (model, 49).** 10020 15, 6285 20,
   8110 14: a section 2 LDU off the grid, deep overlaps (clears at 3–8), a
   duplicated motor, axle pins 1–2 LDU off, and sub-1 LDU overlaps.
   - Fix: none; these block correctly.
2. **Embedded copies of official parts (data, 36).** 6285 30, 8110 6. Shadow
   data and descriptions are looked up by file name; `6285 - 2540.dat` is
   not `2540.dat`.
   - Fix: when an embedded file is named `<model> - <n>.dat` (or `s/…`) and
     `<n>` is an official part, use `<n>`'s Shadow data and description,
     only if both meshes' bounding boxes agree within 0.5 LDU; otherwise
     warn "embedded part without connection data".
   - Risk: medium. An embedded copy usually exists because it differs from
     the official part; the box check catches size changes but not moved
     connections.
3. **Tilted round bricks on the 6285 rail (model, 28).**
   - Fix: none. If Jarret wants such posed decorations accepted, that is a
     `loose_ok` matter for Builds models, not a checker change.
4. **Soft parts beyond hose segments (checker, 22).** Pneumatic tube ends,
   cloth sails, rubber rigging, rope.
   - Fix: compare pairs with a soft part at the compliant inset (2), by
     description ("Pneumatic Tube End", "Rigging", "String", "Rope",
     "Sail"), and let a tube end join its hose run (#1). The embedded sails
     have no description and stay blocked unless fix 2 applies (they are
     unofficial, so it does not).
   - Removes about 13 (8 tube ends, 4 rigging, 1 rope).
   - Risk: medium: a soft part can hide a real overlap of up to 2 LDU.
   - **Needs Jarret's decision**: it adds a class of parts exempt from the
     0.5 inset, beyond the approved #1 and #2.
5. **Nominal fits that are not cylinder pairs (checker, 18).** Ball joints,
   a hub pinned into a rim, finger hinges (chest lid), a mast in its base,
   Technic fits whose snaps differ from the #3 pattern, and a turntable
   meshing with a gear.
   - Fix: compare any pair that L3 connects (any snap kind) at the compliant
     inset, not only cylinder fits; add "Turntable" to the drive-part list.
   - Risk: medium. Any connected pair could hide up to 2 LDU of real
     overlap; today only axle/pin/bar fits can.
   - **Needs Jarret's decision**: it widens the approved #3 rule from one
     joint type to all.
6. **Other single-part data gaps (data, 16).** 3062b on a cannon, 6141 on
   4032a, 4728 in a headlight hole, the 112 pin in a clip, a CV joint, a
   valve axle, a pneumatic cylinder.
   - Fix: geometry check per part, then a `data/shadow-extra` override where
     the data is off (J4 #9 procedure). Low risk; small yield.
7. **Finger and clip offsets of 1.00–1.27 LDU (data, 5).** 2920 / 73092
   train couplings (4), 2541 rigging in the 2539 clip (1).
   - Fix: the J4 #8 procedure: check geometry against the Shadow positions,
     override only where the data is off, no tolerance.
8. **Minifig arms 0.99 off the torso (data, 4).** 10020 only, all four arms.
   - Fix: check the 973 torso arm sockets and 3818 / 3819 against current
     geometry; an override (or a legacy position like the 3820 clip) only if
     the library moved them.
9. **4092a in 4093c section pairing (checker, 2).**
   - Fix: inspect `compatible()` for an L (lateral) section against an R8
     female ring. Low risk; likely a section-pairing bug like the square
     socket one.
10. **Stickers (checker, 2).** Stickers carry no connection data and sit
    0.9–1.6 LDU off their panel.
    - Fix: treat a part described "Sticker" as attached to the face it lies
      on within 2 LDU.
    - Risk: low.
    - **Needs Jarret's decision**: it exempts a part class from the
      connectivity rule.

## Cluster 5 by joint type (proposal, for a separate decision)

Cluster 5 as written (every connected pair at the compliant inset) was
declined on Dec 13. Below are the three joint types that recur, each as its
own rule, so each can be approved or declined alone. Counts are the
held-out 2 blocks each would clear (triage evidence above, not a measured
run). Nothing here is implemented. Held-out 2 is tuning data now, so
held-out 3 is the fair measure of any of them.

| Joint type | Rule | Clears | Risk |
|---|---|---|---|
| Ball joints | a pair L3 joins by a ball-and-socket snap (towball 6628 in 2739a steering link; 62520 / 4519 in the 92910 ball joint) is compared at 2 LDU | 4 (8110) | low–medium: a ball is held all round, so a misplaced ball is usually off by more than 2 LDU and still blocks; hides up to 2 LDU of real overlap at the socket rim |
| Hub in rim | a wheel hub L3 joins to a rim by its pin or axle snap (92909 portal hub in 44772) is compared at 2 LDU | 4 (8110) | low: LDraw draws hub and rim touching; one hub type in one set so far, so the yield is small and the rule is narrow |
| Turntable with a gear | "Turntable" joins the drive-part list (J4 #2), so its teeth mesh with a gear at 2 LDU (48168 × 3647) | 1 (8110) | medium: it widens the accepted gear blind spot (overlapping thin gears may pass at 1.5 LDU and up) to turntable teeth |

Left blocking, no rule proposed: chest lid fingers 4738b / 4739 (2, 6285;
clears at 2), the 2537 mast in its 4844b base (2, 6285; clears at 1.5), and
the five other Technic fits (8110) whose snaps differ from the #3 pattern;
each is a single part pair, better fixed in data than by a rule.

## Clusters 6–9 after the geometry checks (Dec 14)

Each pair was checked against the current part geometry and Shadow data
(`tests/diagnose/pair-{10020,6285,8110}-1-*.txt`). An override was added only
where the data is off; no legacy position was needed (the library did not
move any of these drawings).

| Cluster | Pair | Finding | Action |
|---|---|---|---|
| 9 | 4092a pin in 4093c | not a pairing bug: the R6 collar (4-4cyli, y 0 to −8) that fills the base's R6 hole had no snap; only the pin above it did | `shadow-extra/parts/4092a.dat` (2 blocks) |
| 6 | 6141 on 4032a | R8 bottom ring between the four studs, around the axle hole; no snap | `shadow-extra/parts/4032a.dat` (`gaps`, 3 blocks counting repeats) |
| 7 | 73092 magnet in 2920 coupling | the drawn seat is y 4, z −31.5 to −32.5 (radius 2.5); Shadow is at (0, 4, −32). 10020 places the magnet at z −33.25, 0.25 past the seat's play. The 2020 edit narrowed the entry gap, not the seat | none: model (4) |
| 7 | 2541 rigging in the 2539 clip | clip3 draws the clip at y 2, Shadow at (0, 2, 0); the rigging bars are drawn at y 0, as in Shadow; the model has the rigging 1 LDU off | none: model (1) |
| 8 | 3818 / 3819 arms on 973p82 | the torso draws the shoulder stub face at (±15.528, 8.881); Shadow is at (±15.552, 9). 10020 places every arm at y 8.01; the shoulder was not moved (2018 edit: polish only) | none: model (4) |
| 6 | 112 horn in the 2555 clip | clip drawn at (0, −6, 0 ± 4), as in Shadow; the horn is 1 LDU off in x and 2 in y | none: model (3) |
| 6 | 32013 next to 32526 | two coaxial holes, nothing through them | none: model (1) |
| 6 | 4728 on the 4070 headlight, CV joint 32494 / 92906, 59443 on the 47223a-f1 valve axle, 2947a cylinder, 3062b on the 2533c01 cannon | not resolved this session (composite parts or two female snaps; need a closer geometry read) | none yet |

# Triage of held-out 3 (Dec 14)

Held-out 3 is 6399-1, 8270-1 and 6080-1 (chosen in `README.md` before any
check). Result recorded unchanged by the holdout Action on main d7ff990;
evidence from `scripts/triage.ts` in `tests/calibration/triage/<set>.txt`
(the same bytes, embedded first). Nothing below is fixed, and nothing will
be tuned on it in this session. Counts are from the evidence, not runs.

## Totals

| Set | Blocking | model | checker | data |
|---|---|---|---|---|
| 6399-1 Airport Shuttle | 119 | 16 | 12 | 91 |
| 8270-1 Rough Terrain Crane (model 1416: 105 parts) | 2 | 1 | 1 | 0 |
| 6080-1 King's Castle | 2 | 1 | 0 | 1 |
| **all** | **123** | **18** | **13** | **92** |

The data column is provisional: the two largest clusters (monorail track,
minifig arms) are not geometry-checked yet.

## 6399-1 Airport Shuttle (119)

- data ×45 M: monorail track (2670 / 2671 / 2672 / 2677 / 2678, 2680 / 2681 stanchions) and the 3710 plates under its joints: 28 L2 (clears at 0.75–1.5, two at 4) and 17 single-part L3 groups. Every track joint fails the same way, so the track's own snaps or drawing are the likely cause; not checked.
- data ×18 M: 3818 / 3819 arms 0.97–0.99 LDU off nine different 973 torsos (L3). The same offset as 10020-1 (cluster 8), from a different author, which weakens the Dec 14 finding that cluster 8 is a model error; the torso and arm history before 2018 needs a check.
- data ×18 M: 2619 monorail motor box: 2412b / 2431 tiles 1–2 LDU off its studs (10 L3), overlaps with them and with 2684c01 (7 L2, clears at 0.75–1.5), and the motor group (1 L3).
- checker ×12 M: 3855b window glass in 4033 frames: finger runs R2 against R4 ("section shapes/radii incompatible"); same as the fingers rule's radius check (`snapsConnect`), not a placement error.
- data ×6 M: 3741c01 / 3741ac01 flower stems on the 309p04 baseplate: same gender M (4), 14.14 off (2).
- data ×4 L: 4079 seats 4 LDU above the 2687 monorail base studs (axial −4).
- model ×4 M: 2348b glass 2 LDU off the 2349a roof hinge (2 L3, 2 L2 clears at 1.5).
- model ×9 L: 2620 windscreen 1 LDU off 4315 (2), 6141 1 LDU off 4070 (2), 3665 groups on 3024 (2), 4762 switch 16 above its 3035 (1), 4761 × 4760 (L2, clears at 4), 3666 × 3176 (L2, 0.75).
- model ×2 H: 2362b placed twice at the same spot (L1 duplicate, L2).
- model ×1 L: the 138-part station 2 group (baseplate 309p04 with its buildings) joins the rest only by a minifig standing 1 LDU off the 3816 / 3029 studs (lateral 1.00).

## 8270-1 Rough Terrain Crane (2)

- model ×1 M: a 40-part chassis group held by a 43093 axle pin 1.00 LDU off the 32498 double bevel gear's axle hole.
- checker ×1 M: 2432 tile with handle hung on the 30395 towball hook (with its 3702): a handle on a hook has no snap pair (bar R4 against the R4 towball socket, 22 apart).

## 6080-1 King's Castle (2)

- data ×1 M: 3644 door in the 3581 hinge brick: both finger runs are male (the 3581 family from J4 #9, where the override was reverted).
- model ×1 L: the prison bar group (4162 tile, 3023 plates) next to the same 3581 hinge, 8 LDU from any snap.

## Clusters, ranked (held-out 3; not fixed, for Jarret)

1. **Monorail track joints (data?, 45).** Geometry check of the track ends and the 3710 joiners first (the J4 #9 procedure).
2. **Minifig arms 1 LDU off the torso (data?, 18; 22 with 10020).** Two authors, eleven minifigs, the same 0.97–0.99. Check the torso shoulder and arm pivot history; a legacy position (per part, dated) only if the library moved the drawing.
3. **2619 monorail motor box studs (data?, 18).** Geometry check.
4. **Window glass in frame fingers, R2 against R4 (checker, 12).** Inspect the finger radius rule for glass panes (3855b in 4033); low risk if the panes' Shadow radius is a pane thickness rather than a pin.
5. **Single-part data gaps (data, 11):** flower stems on a baseplate (6), seats over the monorail base (4), 3581 hinge brick with a door (1).
6. **Handle on a hook (checker, 1)** and model errors (18): no change.

## Separate models that rest on nothing (Dec 15)

The L3 rule for separate models in a set's main file now requires them to
stand on something: within 5 LDU of the model's floor, or touching another
part within 1 LDU from any side (DECISIONS: Dec 15). Measured across the
calibration sets, one group fails it:

- model ×1 L: 10174-1 `10174 - submodel-82.ldr` hangs 9.73 LDU above the
  floor with no other part within 20 LDU. A placement error in the model;
  it stays blocking (10174-1: 35 to 36).


## Held-out 3 data checks (Dec 15, J8)

Each family was checked against the current part geometry and Shadow data
(evidence in `tests/diagnose/`), and an override written only where the data
is off (DECISIONS J8, the J4 #9 procedure). Held-out 3 is tuning data from
here on.

| Cluster | Parts | Finding | Action |
|---|---|---|---|
| 1 | monorail track 2670 / 2671 / 2672 / 2677 / 2678 and the 3710 joiners (45) | the side studs and end holes come from the drawn end subpart `s/2670s01.dat` (`stud2`), so data and drawing agree by construction; where 6399-1 places pieces on grid they line up to 0.00 LDU (12 joints, 22 joiners: station tracks, main.ldr 18–32, 44–45, 53–56). Every block is a placement: track ends 0.5–2.02 LDU apart (34↔37 axial 2.02, 37↔50 lateral 2.02, 873↔72 lateral 1.5, 74↔75 axial 1.0, 50↔53 and 56↔59 0.5), joiners 0.3–2.1 LDU off (35/36 by 8–10), ramp joiners 79–82 tilted 20.0° and 23.0° against the ramp's drawn 23.66°, and the upper loop (curve 74, ramp 60) 1 LDU off its 2680 / 2681 stanchions (`tests/diagnose/track-6399-1.txt`) | none: model (45); tests pin the joint |
| 3 | 2619 motor box, its 2412b / 2431 tiles and the 2684c01 motor (18) | the box's top, side and underside snaps are where it is drawn (side `stud2` at y 10 / 30 / 50, z ±32; collar face y 12). The tiles sit 2.00 LDU low and 1 LDU into the wall on −z, 1.00 LDU low on +z (one tile 1 LDU proud): placements (16). The box is 2 LDU low on the motor: its collar goes through the 2683 case top (y −2), the L2 that clears at 1.5. The motor group floats because the cars' 2687 coupling nubs (x 217) are 3.7 LDU outside the 2685 clip dimples (x 36.295) at both ends; both drawn where Shadow puts them, the trains are spaced 320 LDU. Found on the way: 2683 inherited a second stud layer 1.75–2.25 LDU inside the case from its stretched `stug2-2x2` groups, which would let a box up to ~4 LDU low connect | `shadow-extra/parts/2683.dat` (clears the inherited layer; no count change in 6399-1: a box 2 LDU low still overlaps the real studs and collides); the 18 stay model |
| 5 | 3741c01 flower stems on the 309p04 baseplate, station 1 (4) | 3741c01 uses the obsolete 3741 drawing (base y 0 to 16, hollow from below, radius 6 inside, 8 outside), which has no Shadow file: its only snap was the top stud, so the stems met the baseplate studs "same gender M". The stems sit on studs, bases on the plate top. The redrawn 3741a (12 LDU base) has Shadow data for the same features | `shadow-extra/parts/3741.dat` (socket at y 16, R8 bottom ring y 11 to 16, as 3741a's moved to the taller base): 4 blocks |
| 5 | 3741ac01 flower stems on the 309p04 baseplate, station 2 (2) | the stems stand between four refuge studs (14.14 LDU from each), which the redrawn 3741a's Shadow data provides for: an R8 ring on the bottom 5 LDU of its base. 309p04 has no Shadow file and no gap data. The stems are placed 1 LDU above the plate (y −13 where −12 rests on it), within a stud joint's overlap | `shadow-extra/parts/309p04.dat` (generated gaps, 381 positions from its stud snaps): 2 blocks |
| 5 | 4079 seats over the 2687 monorail base, train C (4) | 2687 draws studs at y 0 across its middle rows (`stug-4x4`; the raised 2 x 2 at x −120 has them at −8); 4079's holes are where it is drawn, unchanged since 2004 (later edits BFC and winding only), and the model's nine other 4079 seats connect. Train C places all four seats one plate up (bottoms at −8) on the middle rows, where its 1 x 6 / 1 x 8 plates do not reach (they are on the outer rows) | none: model (4); tests pin the seat height |
| 5 | 3644 door in the 3581 shutter holder, 6080-1 (1) | rechecked after the Dec 14 revert: 3581's lugs span z −10 to −16 with the Shadow hole at −13; the door draws its hinge edge as radius-2 half-rounds at its x 0, z 0 (y 0–46, 52–92, 98–136), where its inherited run is. Neither part's drawing has moved since 2003. 6080-1 hangs the door at −12 (1 LDU toward the brick), 374-1 at −14 (1 LDU away): the two authors are off in opposite directions, so no earlier drawing explains them. "Both runs male" in the triage line is the finger `genderOfs`; fingers pair regardless | none: model (1); tests pin −13 and both offsets |
| 4 | 3855b glass in 4033 train window frames (12), J8a | the pane's run is its pivot axis (origin moved there in 2016) through two bumps on its side edges, drawn 2.25 x 2 (Shadow R2). 4033 draws the side holes for them at radius 2.5 (since 2008, "added side holes"), but its Shadow run has radius 4; the group's other frame, 6556, draws r 2 holes with Shadow R2. So the frame's data is the outlier, not the pane's: J8a said set the pane to the frame's radius, which would have unpaired 3855b from 6556 (tested). The override sets 4033's run to the drawn 2.5 instead (same principle, no rule change) | `shadow-extra/parts/4033.dat`: 12 blocks (needs Jarret's nod: frame changed, not pane) |
| 2 | 3818 / 3819 arms on nine 973 torsos in 6399-1 (18) and the 973p82 torsos in 10020-1 (4, Dec 14 cluster 8), J8c | the torso and arms have not moved: `s/973s01` (the torso, with the Shadow arm sockets at ±15.552 9 0) is unchanged since 2009, the arm pivot since 2002 (3818's later edits are the hand hole and a subfile split), and both arm files say "Place at ±15.552 9 0 relative to torso". The offset is a tool's: LeoCAD's Minifig Wizard placed arms at ±15.5 8 0 (0.62, −0.32 in its old units) from at least 0.75 (2009) until 2019-11-07 ("Improved alignment of minifig arms", in 21.01 on, now ±15.552 8.88). Both models carry its signature: arms at ±15.5, y +8, the tilt rounded to 0.99 / 0.17; 6399-1 has `!LEOCAD` metas, 10020-1 old LeoCAD's upper-case `.DAT` names. That puts the arm axis 0.99 LDU from the socket. MLCad's and LDCad's generators were not checked (closed source, not reachable from here) | `shadow-extra/parts/s/973s01.dat`: a second socket pair at ±15.5 8 0 (J8c legacy position, per part, dated): 22 blocks (18 + 4); an arm 2 LDU off still floats |

### J8b joint types (Dec 15)

- **Ball joints.** A pair L3 joins by two sphere-bounded `SNAP_GEN` snaps (LDCad's ball joint: towballs, Technic ball joints, any group) is a nominal fit, compared at 2 LDU (`isBallJoint` in `l3.ts`). L3 joins a ball only when its centre is within 1 LDU of the socket's, so a misplaced ball gets no edge and stays at 0.5. Calibration: no change. The four 8110 issues the proposal counted are not seated balls: the two 6628 towballs are 4.3 and 5.3 LDU from the 2739a socket centres (both drawings match their Shadow data: ball r8 at 6628's x −10, socket at `s/2739as01`'s origin), so they stay blocking as model errors; 62520 and 4519 overlap the 92910 ball because the drive shaft runs through it (62520's centre is the ball's), which is not a ball-and-socket pair (open: 92910's bore has no snap).
- **Hubs in rims.** No new rule: a hub pinned into a rim pairs pin with peghole, which J4 #3 already compares at 2 LDU. The 8110 hubs blocked because 44772 had no peghole data (next commit).

# Triage of held-out 4 (Dec 15)

Held-out 4 is 8081-1, 6397-1 and 6769-1 (chosen in `README.md` before any
check). Result recorded unchanged by the holdout Action on main eb26924;
evidence from `scripts/triage.ts` in `tests/calibration/triage/<set>.txt`
(the same bytes, embedded first; sha256 rechecked). Nothing below is fixed,
and nothing will be tuned on it in this session. Where a cause was read off
the raw file or the snap data, the bullet says so; the rest is from the
evidence alone.

## Totals

| Set | Blocking | model | checker | data |
|---|---|---|---|---|
| 8081-1 Extreme Cruiser (model 1409: 590 parts) | 7 | 5 | 2 | 0 |
| 6397-1 Gas N' Wash Express | 28 | 16 | 0 | 12 |
| 6769-1 Fort Legoredo | 88 | 79 | 1 | 8 |
| **all** | **123** | **100** | **3** | **20** |

## 8081-1 Extreme Cruiser (7)

- model ×3 H: a 3705 axle scaled to 0.935 of its length (L1 rotation ×2, the two instances of `body28.ldr`), and the same axle overlapping its 32126 toggle joint (L2, clears at 0.75).
- model ×1 M: 3713 bush 2 LDU into the 6536 cross block face (L2, clears at 1); both are female on one axis with nothing through them.
- model ×1 L: 2780 pin 20 LDU from the nearest 87080 fairing hole, through the panel (L2, clears at 1).
- checker ×2 L: 32126 toggle joint against the end of a 32278 beam 15 (L2 ×2, clears at 0.75); the file has rounded rotations (0.019 tilt), and no snap joins the two, so the J4 #3 fit rule does not apply. A closer geometry read could make these model.

## 6397-1 Gas N' Wash Express (28)

Same author as 6399-1 (Robert Paciorek, LeoCAD).

- model ×4 H: L1 scaled or skewed parts: two 3742 flowers (axis 1.027–1.036), the 2475 brush holder (1.033) and a 3127a hook plate (1.047).
- data ×6 M: 3742 flowers on the obsolete 3741 stem (L3 ×6). The obsolete stem's flower pins have no snaps (no Shadow file; the Dec 15 `shadow-extra/parts/3741.dat` adds only its base), so the flowers' R2 sockets pair with nothing.
- data ×4 M: 2498 car wash brushes on 2497 axles in the 2475 brush holders (L3 ×3), and one holder (L3 ×1). 2475 has no Shadow file; its axle holes are 12.4–13 LDU from the nearest snap.
- data ×2 M: 3828 steering wheels on 3829a stands: both Shadow snaps are male R4 (same gender M).
- model ×4 M: 3821 / 3822 doors × the 4212b car base (L2 ×2, clears at 1.5); 3068bp06 tile and 3023 plate × a 4865a panel (L2 ×2, clears at 1.5).
- model ×8 L: the cart's wheel group and its 2655 plate 1 LDU off their 3020 (L3 ×2), the 3068bp06 / 3023 pair floating (×1), a 4213 roof hinge group 0.75 off a 3823 windscreen (×1), the 4627 / 4628 jack 1.12 off its 4629 finger run (×2), a 3070b tile and a 4626 bucket 1 LDU off (×2).

## 6769-1 Fort Legoredo (88)

- model ×42 H: plates and log courses 2 LDU into each other, in two wings (L2, all clear at 1.5). Read from the file: in `6769 - west.ldr` the 3036 / 3033 plates have their tops at y −152, and one course of 30137 logs and 3005 bricks sits at −174 (bottom −150) beside a course at −176 that rests on them; in `6769 - est.ldr` the bricks' tops are at −144 and the 3029 / 3035 / 3021 plates above them at −150 (bottoms at −142). One author, one consistent offset.
- model ×5 H: the fireplace bricks inside the 6083 rock panel (L2, clears at 3–8).
- model ×5 M: 3009 sign bricks × 4282 (L2 ×2, clears at 1), 6231 corners × 4276b / 4275b hinge plates (L2 ×2, 1–1.5), a 30139 barrel lying through the 3857 baseplate (L2, 0.75).
- model ×4 L: 2546 parrots on log walls and bricks (L2, clears at 0.75): the parrot's pin overlapping the log's top. Not checked against geometry.
- data ×4 M: 2400 doors in 3581 shutter holders (L3 ×4). 2400 has no Shadow file, so its hinge pins have no snaps.
- data ×4 L: 3856 shutters in the 3853 window frame, finger runs 2.24 LDU apart (L3 ×4: two shutters, each reported in two scopes). All four alike, so the data may be off, as with 4033 (J8a); not checked.
- model ×23 M: loose or posed accessories and parts: 30141 rifles leaning on walls, doors and a cannon, or 4.67 LDU off a hand clip (6); 87695 horns 2 LDU off their 2555 clip (2: one group, two scopes); 6126a flames on 2555 clips 1 LDU off their 4070 (2); three 3062b round bricks tilted by the barrel (3); the bar-room hinge groups 2 LDU off (2); a treasure group 4 LDU above its stud and a 3795 28 LDU above (2); a 4611 barred door 1.41 off its 4071 frame (1); a minifig arm at a different tilt from its 973pw2 torso socket (|cos| 0.988, 1); two minifig legs swung or 6.21 off the hips (2); the trapdoor mechanism's 3680 turntable base 12 LDU from its plate (1).
- checker ×1 L: a 3069bp03 dynamite tile held in a minifig hand: holding a tile by its edge has no snap pair (like the J8d handle on a hook).

## Clusters, ranked (held-out 4; not fixed, for Jarret)

1. **Plates and courses 2 LDU into each other (model, 42).** One file, one offset, read from the raw lines. No change.
2. **Parts with no Shadow data, or none where it matters (data, 16):** the obsolete 3741 stem's flower pins (6), 2475 brush holder (4), 2400 door (4), 3828 / 3829a steering wheel (both male, 2). The usual procedure (geometry check, then shadow-extra) would apply to each.
3. **3856 shutters 2.24 off the 3853 frame (data?, 4).** Geometry check first; if the frame's finger run is off, as with 4033, an override.
4. **Scaled parts (model, 6: L1 ×6 in 8081-1 and 6397-1).** No change.
5. **Technic contact without a snap (checker?, 2)** and a tile held in a hand (checker, 1, the J8d family). Low yield.
6. Loose and posed accessories and other placements (model, 52): no change.

Held-out 4 score: 0 of 3 pass L1–L3 (7, 28 and 88 blocking). By cause:
100 model, 20 data, 3 checker.

## Held-out 4 data checks (Dec 16, J10)

Each family was checked against the current part geometry and Shadow data,
and an override written only where the data is off (DECISIONS J10a, J10c,
J10d; the J4 #9 procedure). Held-out 4 is tuning data from here on.
Counts are `brick check` on the AlphaBrick-Builds model files (embedded
first, as check.json), before and after.

| Cluster | Parts | Finding | Action |
|---|---|---|---|
| J10c | 92910 ball joint frame with the 62520 / 4519 drive shaft through its ball (8110-1, 2) | the ball is an open hollow shell (inside r 18.1) on the frame's z axis, then an r 10 bore (z −6 to −30), then a pin hole drawn as the beam holes are (`peghole.dat` at z −30, r 6, `peghole5.dat` at −50). The Shadow file has the ball (`SNAP_GEN`) and the beam holes but not this hole: data missing. It is not why the two block: the rear frame's 4519 runs through the hole on axis (0.005 off) and passes, but `axleFront.ldr` is placed tilted 5° about x (root line 454) while the frame-side 62520 and the 4519 stay in the root file untilted, so the shaft crosses the hole 2.6–4.4 LDU off its axis and the 62520 end (r 9) reaches 11.6 from the axis inside the r 10 bore (`tests/diagnose/ball-8110-1-92910.txt`). A placement: the shaft half beyond the joint should turn with the axle | `shadow-extra/parts/92910.dat` (the centre hole, R8 2 / R6 16 / R8 2): no count change, 8110-1 31; the 2 are model |
| 2 | 3742 flowers on the obsolete 3741 stem (6397-1, 6) | 3741 draws its three flower pins as r 2 cylinders tilted 26.57° (tips at 0 −24 22, −20.785 −28 −12, 22.517 −32 −13, each with an edge ring 6.708 LDU below the tip) and has no snaps for them; its only data was the top stud and the Dec 15 base entries. The pins have not moved since 2000 (the 2008, 2011 and 2013 update archives and the current file agree). On both stems 6397-1 seats the second-pin flowers on the axis (0.05 off) and the third-pin flowers 0.55 off; the first-pin flowers sit 2.1° off the pin, 0.44 LDU off its axis in the pin's axes and 0.69 in the flower's (`tests/diagnose/flowers-6397-1-3741.txt`). `snapsConnect` measures the lateral offset in the first snap's axes, so those two pass or fail by file order (they fail as 6397-1 lists them, flower first): a checker question, for Jarret (measure it symmetrically?), not data | `shadow-extra/parts/3741.dat`: the three pins (R 2 6 from each edge ring, as 3741a's Shadow pins): 6397-1 28 → 24; the 2 first-pin flowers stay open (order-dependent lateral test) |
| 2 | 2475 brush holders with 2497 axles and 2498 brushes (6397-1, 4) | 2475 has no Shadow file; its only snaps were the two side studs. Each end plate (x ±77 to ±80) draws two seats on the holder's x axis: a pivot pin hole at y 0 (`peghole.dat` at x ±80, r 6 to ±63.5) and a three-quarter round r 5 cradle at y 48, through the plate, where the 2497 axle's R4.5 end sits. 6397-1 seats the horizontal brush (282 in holder 283) in the cradles exactly (0 48 0). The two vertical brushes do not reach theirs: holder 278 is swung 15° on its pivot, putting its cradle at world x −186.37, z 292.43, while axle 275 is at whole-number −187, 292 (0.76 LDU off); holder 277 is the scaled one (L1, 1.033) and its axle 276 is about 0.6 off (`tests/diagnose/brushes-6397-1-2475.txt`) | `shadow-extra/parts/2475.dat` (both seats, both ends): 6397-1 24 → 22 (the horizontal brush group and the holder 283 alone); the 2 vertical brush groups stay: model |
| 2 | 2400 doors in 3581 shutter holders (6769-1, 4) | 2400 has no Shadow file; its only snaps were its two handle studs. Its hinge edge is drawn as r 2 half-rounds on its x 0, z 0 axis, notched at y 44 to 50 and −2 to 4 for the holder's lugs, so one finger runs y 4 to 44, as on 3644 (3582's Shadow entry); the 2008 drawing has the edge in the same place. 3581's lug run is at z −13 (J8). 6769-1 hangs all four doors at z −14 in their holders' axes (`tests/diagnose/doors-6769-1-2400.txt`): 1 LDU away from the brick, as 374-1 hangs its 3644 doors, which J8 found to be model (no earlier drawing explains it). Two authors now hang doors at −14 and one at −12; no tool convention was found for either | `shadow-extra/parts/2400.dat` (the finger, as 3582's): no count change, 6769-1 88; the 4 stay model |
| 2 | 3828 steering wheels on 3829a stands (6397-1, 2) | Shadow gives the wheel one snap, a male R 4 x 6 at the hub. The hub is drawn as a hole (an inverted r 4 cylinder from y 0 to 6 inside r 6 walls, r 4–6 rings at both ends; unchanged since 2009), and the stand's post is a solid r 4 x 6 cylinder, male in Shadow too: the wheel's data is off (gender). 6397-1 seats both wheels over the whole post, 0.3° and 0.4 LDU off its axis (`tests/diagnose/wheels-6397-1-3828.txt`) | `shadow-extra/parts/3828.dat` (`SNAP_CLEAR`, then the hub as a female R 4 x 6 through hole): 6397-1 22 → 20 |
| 3 | 3856 shutters in the 3853 window frame (6769-1, 4: two shutter lines in `6769 - north - window.ldr`, which is placed twice), J10a | 3853 draws its outer hinge lugs as r 4 half-rounds on x ±40, z −12 (y 0–4 and 64–68, a bump on each pointing into the gap), where its Shadow runs are (4 60 4); 3856 draws its hinge as r 2 half-rounds on its own x 0, z 0, y 4–64, where its Shadow run is (60). Both were drawn so in 2008 (lcad0801) too; 3856 was last rewritten in 2002 by 6769-1's own author. 6769-1 hangs every shutter at x ±41, z −14 in its frame's axes, whatever its opening angle (46° and 72°): 1 LDU out and 2 back from the lug axis, 2.24 LDU (`tests/diagnose/shutters-6769-1-3856.txt`). Neither side's data is off, so nothing to fix on either (J10a) | none: model (4); tests pin the seat |
| — | 3069bp03 tile held in a minifig hand (6769-1, 1), J10d | holding a tile by its edge has no snap pair, as with the J8d handle on a hook | none: known limit (J10d) |

## Open verdicts, one cleanup pass (Dec 16, J10g)

The 94 entries left `open` across the held-out sets after the J10e refresh,
each read against the triage notes above, `tests/calibration/triage/`, and
a pose check: where the parts sit in each other's frame, and the nearest
snap pairs, with the drawing read wherever data could be the cause. A
verdict was given only where that evidence settles it; 37 stay open, each
with the reason in its `verdicts.yaml` note. Verdicts are written into
AlphaBrick-Builds last (J9d).

| Set | Open before | Settled | Left open |
|---|---|---|---|
| 374-1 | 4 | 4 model | 0 |
| 6285-1 | 29 | 3 model | 26 |
| 6397-1 | 12 | 8 data-fixed, 2 model | 2 |
| 6399-1 | 1 | 1 model | 0 |
| 6769-1 | 7 | 6 model, 1 known limit | 0 |
| 8081-1 | 2 | 2 model | 0 |
| 8110-1 | 13 | 13 model | 0 |
| 8258-1 | 25 | 16 model | 9 |
| 928-1 | 1 | 1 model | 0 |
| **all** | **94** | **57** | **37** |

Settled as model (the data matches the drawing; the model places the part
off it):

- 374-1, 3854 panes in 3853: the frame's holes are drawn at x ±34, z ±4
  (since 2009), where the Shadow finger runs are; the four panes' hinges sit
  at x −35, 34, −35 and 35 (z −5) in their frames, no two alike.
- 8258-1: the 6536 cross block draws its axle hole along x at the origin and
  its pin hole along z at y 20, as its data says (b264c4c found the same);
  the `m-1u'''` axle and pin sit 10.00 LDU off both, in the same direction
  (2 L2, 1 L3). The 64781 rack's holes come from its drawn primitives
  (x ±120 pin, ±100 axle); the four rack groups' pins sit at ±110, half a
  hole off (4 L3). The 32184 pin hole is drawn at its origin; the three
  32054 pins sit 4.00 off it. 2817's holes are drawn at y 10; 6558 sits at
  11 (2). 3749 4.00 off, 2780 1.74 off (3). The 62520 joint end is turned
  25° to the 3737 axle it overlaps.
- 8110-1: the 55013 axle and its 3713 bush run along the 32316's side, 11.53
  from its nearest hole (2); the 32013 is coaxial with the valve's pin hole
  but 9 LDU into it, two female holes with nothing joining them; a 3673 pin
  2.07 off; the `8110 - 33299.dat` copy 0.41–0.47 off the 6536's axle and
  turned 2.5° (2); the rigid 99021 hose connector turned 22° into the 2444
  plate; the 4519 shaft against the 5° axleFront's 59443 (4.35 off, the
  a487eb7 cause); the CV ball 6.18 from its 92906 socket's centre (the
  model's other two CV joints sit at 0 and 0.61); 59443 1.00 off the 4695
  lever axle (drawn and listed at x 0); the 2944 rod eye 1.15 off its axle
  (drawn and listed at the origin).
- 6285-1: with the official 3937 data, the `backtop.ldr` hinge's 3938 top is
  4.33 off the base's finger run, turned 25° (2: collision and group); the
  model's other three 3937 / 3938 hinges connect at 21.6°. The 2561 musket
  lies loose in the jolly boat: with the official 2551 data its nearest snap
  is 10 LDU off, at 40°.
- 8081-1: each 32126 toggle joint sits one hole pitch past the beam's end
  hole, swung 34.8°, so its pin lobe clips the beam's rounded end (under
  0.75 LDU). Nothing joins the two, so no fit rule applies (2).
- 928-1: 3940b's top studs are a plain 2 x 2 at ±10 (its stud holders are
  on the bottom); the support sits half a stud off the plates above.
- 6399-1: the 140-part group is the 138-part station 2 entry (model, Dec 14)
  plus two 3741ac01 flower stems; it still joins the rest only through a
  minifig 1.00 off the studs.
- 6397-1, 6769-1, 8110-1 92910: as in the data checks above.

Left open, with what would settle each:

- **Embedded copies with position-less snap metas (6285-1, 15: the nine
  2335 flags, five 3937 hinge bases and the 4477 group).** `6285 - 2540.dat`
  and `6285 - 3937.dat` carry LDCad `SNAP_CYL` / `SNAP_FGR` lines without
  `pos` or `ori` (the export dropped them), so every snap sits at the
  part origin. The copy "has its own data", so 260f088 never gives it the
  official file's. In a scratch copy with those lines removed, 6285-1 goes
  81 → 66 and these 15 clear. **Checker proposal, for Jarret:** treat a
  copy's own snap metas as missing when none of them has `pos` (or when
  they differ from the official file's only by the missing `pos` / `ori`),
  so it takes the official data under the same 0.5 LDU box check. Risk is
  low: it widens 260f088 only to copies whose own data is unusable.
  **Landed Dec 24 (J17b, cb91cd2):** 81 → 66, and these 15 clear.
- 6285-1, 6: the 2540 / 3031 groups (2) still float with the official 2540
  data: the 3031 touches its neighbours only at its edges, and the 4085b
  clips below it are 20 LDU from the handle. The holder was not found. The
  4728 flowers on 4070 (2): the flower's stud ends at the headlight brick's
  back face, outside the S6 receptacle Shadow puts there (z −2 to 10); the
  part's subfile lines show no receptacle, so either the data adds one or
  the flowers are 4 LDU out. The 3062b shot (1) lies on the 2533 barrel
  axis at its mouth; 2533's Shadow lists only the trunnion pins (no bore),
  and the bore was not read. The `6285 - 2532.dat` peg leg (1): with the
  official data its hip socket is male, like the 3815b pin it sits on
  (coaxial, 0.00 off); the drawing is a hole (refit to 3815b in 2019), as
  3817b's female R 3 x 8 is. **A data candidate (2532, F)** for the next
  round.
- 6285-1, 5: sails overlapping by 4 LDU (cloth; the soft-part rule stops at
  2); the chest lid fingers (2) and the mast in its base (2) are nominal
  fits (finger runs and the R16 base on axis, 0.00 off), flagged because no
  rule covers those joint types (cluster 5 declined Dec 13; J8b covers ball
  joints and hubs). Known limit or a rule is Jarret's call.
- 8258-1, 9: a vertical 3705 axle 40 LDU off the turntable centre, ending
  2 LDU into the top's ring, where neither 48168 nor 48452 draws or lists a
  hole (2); the turntable teeth meshing with a gear (J8b declined the rule;
  known limit or not is Jarret's call); pins and an axle at 37° through
  the 2850a cylinder heads' sides, which have no slot snaps (4; slots not
  read); the 32524 between two 32278 boom beams, with no pin, 10 off their
  craneArm slide axis (a sliding boom section or a misplaced beam); the
  6539 driving ring: 32187's Shadow lists only female snaps, no male A 10
  profile for the ring. **A data candidate (32187)** for the next round.
- 6397-1, 2: the first-pin flowers, 0.44 / 0.69 LDU off by part order.
  **Checker proposal, for Jarret:** measure `snapsConnect`'s lateral offset
  in both parts' axes and take the smaller (or the mean), so a pair's
  result does not depend on file order.
  **Landed Dec 24 (J17b, 4e00fb7),** taking the smaller: both clear, 20 → 18.

# Triage of held-out 5 (Dec 24)

Held-out 5 is 42122-1, 10185-1 and 6195-1 (chosen in `README.md` before any
check). Result recorded unchanged by the holdout Action on main 50e0949
(checker c2f670c); evidence from `scripts/triage.ts` in
`tests/calibration/triage/<set>.txt` (the same bytes, sha256 rechecked,
embedded first), plus a pose check: where the parts sit in each other's frame,
against what the part files and Shadow data draw. Nothing below is fixed, and
nothing was tuned on it. Counts are flags. "Loose on purpose" counts as a false
alarm (`known-limit`, J21, decided after the triage).

## Totals

| Set | Blocking | model | checker | data | loose on purpose | unsettled |
|---|---|---|---|---|---|---|
| 42122-1 Jeep Wrangler | 7 | 7 | 0 | 0 | 0 | 0 |
| 10185-1 Green Grocer | 119 | 72 | 0 | 16 | 30 | 1 |
| 6195-1 Neptune Discovery Lab | 39 | 26 | 0 | 8 | 3 | 2 |
| **all** | **165** | **105** | **0** | **24** | **33** | **3** |

## 42122-1 Jeep Wrangler (7)

- model ×4 H (L1 2, L2 2): 32062 axle listed twice at the same place.
- model ×2 M (L2 2): the 4519 axle runs 4.56 LDU off the 32009 liftarm's axle hole, through its wall.
- model ×1 H (L3 1): the 32016 connector butts against the 60483 with nothing through both; the same joint at the other end of the winch has an 18651 axle pin, missing here.

## 10185-1 Green Grocer (119)

- data ×8 M (L3 8): 60608 pane at z 4 in the 60594 frame; the drawn slot (z 0-7) lets the r 4 hinge sit from z 4 to 5, the data accepts only z 5.
- data ×3 M (L3 3): the 30154 sextant's hollow r 6 end sits in the 6141 on axis (0.00 off); 30154 has no snap for that end.
- data ×2 M (L3 2): 86210 glass at z 4 in the 60594 frame; the drawn slot (z 0-7) lets it sit from z 4 to 5, the data accepts only z 5.
- data ×1 H (L3 1): the 6141 stands between the four studs of a 3022; 3022 has no snap for that gap (as 309p04, held-out 3).
- data ×1 H (L3 1): the 6141 under the cat stands between the studs of a 3020; 3020 has no snap for that gap.
- data ×1 H (L3 1): the 3957a antenna base stands between the four studs of a 3022; 3022 has no snap for that gap.
- unsettled ×1 (L3 1): minifig 4 stands on a tile with one foot flat and the other leg swung 43 degrees; its centre of mass is 1.56 LDU outside the flat foot, so J20 floats it, but the swung foot touches the tile too.
- loose on purpose ×19 (L3 19): food lying in a crate or basket.
- loose on purpose ×4 (L3 4): a letter tile lying in a post box.
- loose on purpose ×4 (L3 4): a tool standing in a crate.
- loose on purpose ×3 (L3 3): a slope or tile lying in a barrel.
- model ×27 H (L2 27): the heater sits 2-3 LDU inside the wall behind it.
- model ×20 H (L1 20): part scaled by 1.02-1.06 on at least one axis.
- model ×5 H (L2 5): fire escape 1 sits 3.16 LDU off its studs, into the wall.
- model ×4 H (L2 4): 3008 brick 2 LDU off the studs of its row, into its neighbours.
- model ×3 M (L2 3): the leaning 6020 ladder's top end runs into the fire escape above.
- model ×3 M (L3 3): the 30046 pane is at z -5 in the 30044 frame; both parts draw the pivot at z 4 or -4, 1 LDU off.
- model ×2 M (L2 2): the 4095 bar ends 3 LDU inside the wall bricks.
- model ×2 H (L2 1, L3 1): the 60616a door hangs at x 28 in its 60596 frame; the part file says x 32, z 5.
- model ×2 H (L3 2): the minifig's parts are scaled by 1.02-1.06 (see L1), which moves its joints apart.
- model ×1 M (L2 1): the 6020 ladder's clip is on the 62113 bar's axis but 3 LDU into its cross rail.
- model ×1 H (L3 1): fire escape 1 sits 3.16 LDU off its studs.
- model ×1 H (L3 1): the heater sits 2-3 LDU inside the wall, off its studs.
- model ×1 H (L3 1): 3008 brick 2 LDU off the studs of its row.

## 6195-1 Neptune Discovery Lab (39)

- data ×4 M (L3 4): the 6090 visor is 0.5-0.6 LDU from its place on the 6088 helmet (y 7.4-7.5, placed at 8), within the tolerance; 6088 has no snap for the visor.
- data ×2 H (L3 2): the 4221 jaw is on the 4220 holder's r 3 bar exactly; the obsolete 4220 has no snaps for its bars.
- data ×1 M (L3 1): the 4210a nozzle stands through the 4590's hollow stud on axis (0.00 off); its neck and shoulder have no snap that matches the bore.
- data ×1 H (L3 1): the 2607bc01 magnet holder's pin hole is on the 6217a pin exactly; 2607bc01 has no snap for the hole.
- unsettled ×1 (L2 1): the 2449 slope is on its stud exactly (0.00 off) and meets the 6024 canyon wall by about 2 LDU along the slope; whether the rock is drawn too full or the brick belongs elsewhere was not settled.
- unsettled ×1 (L3 1): the 74948p02 compass has its tube between the 6040's studs, for which it has no snap, but sits 2 LDU low; missing data and a placement error both fit.
- loose on purpose ×2 (L3 2): a crystal lying in a container.
- loose on purpose ×1 (L3 1): an octopus lying on the baseplate.
- model ×5 H (L2 4, L3 1): the branch port sits 2 LDU off the 6042's side studs and axle hole.
- model ×4 H (L3 4): the side door's 2582 hinge is 2 LDU off the 4625 axis (drawn at z 6, placed at 4).
- model ×2 M (L2 2): the entrance ramp's 3021 is tilted 20 degrees into the 6024 rock (clears at 2).
- model ×2 H (L2 2): the 2596 door's clips are 7 LDU off the 2662 frame's hinge pins, into them.
- model ×2 H (L2 1, L3 1): the 6134 hinge top is 2.61 LDU off the 3937 base's axis.
- model ×2 M (L3 2): the robotic arm's first joint is 1 LDU off the 30014 finger axis (drawn at z -23, placed at -22).
- model ×2 H (L3 2): the 2596 door's clips are 7 LDU off the 2662 frame's hinge pins.
- model ×2 H (L3 2): the 59275a flipper is 2 LDU off the 4623 bar (drawn at z -22, placed at -20).
- model ×1 H (L2 1): the side door's 3032 passes 12 LDU into the 2357 corner brick.
- model ×1 M (L2 1): the container's magnet holder runs through the 2418b canopy (clears at 4).
- model ×1 H (L3 1): the 6019 clip is 2 LDU off the 2540 handle.
- model ×1 H (L3 1): nothing is above or below the 3297 slope; it only touches its neighbours' sides.
- model ×1 M (L3 1): the 2569 antenna stands on top of the 4085c clip; the clip does not reach its shaft.

## Clusters, ranked (held-out 5; not fixed, for Jarret)

1. **Panes and glass in the 60594 window frame (data, 10).** The frame's Shadow
   run is one axis at z 5. The drawing has a slot from z 0 to 7 with a lip at
   z 0, so the panes' r 4 hinge can sit anywhere from z 4 to 5, and 10185-1
   puts every one at 4. The usual geometry check, then a second position at z 4.
2. **Helmet visor on 6088 (data, 4).** 6088 has no snap for the visor. The part
   files give its place (6090: y 7.5 on 6088; 6088: rotation point y 7.4).
3. **Parts standing between four studs (data, 3).** 3022 and 3020 lack the gap
   snaps that 309p04 got after held-out 3. Other plain plates may lack them too.
4. **Parts with no snap where they join (data, 7 flags):** the 30154 sextant's
   r 6 end (3), the 4220 jaw holder's bars (2), the 2607bc01 magnet holder's pin
   hole (1), the 4210a nozzle's neck and shoulder (1).
5. **Items the set leaves loose (33).** Food in crates, tools, letters in post
   boxes, a crystal, an octopus. J3 blocks them until Jarret approves each group.
   They count as false alarms (J21).
6. **A walking minifig (unsettled, 1).** J20 counts only level faces, so a figure
   with one flat foot and one swung foot can float by a small margin (1.56 LDU
   here) although the second foot touches the ground.
7. Model errors (105): no change. The largest are the Green Grocer's heater
   inside its wall (28), scaled parts (20, and 2 floating groups from them) and
   fire escape 1 off its studs (6).

## Held-out 5 data fixes (Dec 24)

Approved by Jarret on Dec 24. Each was checked against the drawn geometry
first (J10a). Held-out 5 is tuning data from here on. Counts are
the flags on the same files: 10185-1 119 → 103, 6195-1 39 → 31, 42122-1 7.
The 24 cleared are the 24 judged data false alarms and no others; none of
the other AlphaBrick-Builds models changed. In calibration only 10174-1 moved,
38 → 33: five 4740 dishes on 6141s that stand between studs. Tests pin each joint and that the
same part 1.5 LDU off still floats.

| Cluster | Parts | What the drawing shows | Entry in `data/shadow-extra/parts/` |
|---|---|---|---|
| 1 | 60608 panes, 86210 glass in the 60594 frame (10) | a slot from z 0 to 7, so the hinge axis can sit from z 4 to 5; Shadow has only z 5 | `60594.dat`: the same four runs at z 4 |
| 2 | 6090 visor on 6088 (4) | pivot dimples at y 7.4; 6090's header says y 7.5 | `6088.dat`: the visor run at y 7.5 |
| 3 | 6141 and 3957a between four studs (3) | the plates' stud grid | the generated gaps, on all 23 plain plates from 2 x 2 up that lacked them |
| 4 | 30154 (3), 4220 (2), 2607bc01 (1), 4210a (1) | an r 6 tube end; two r 3 bars; a pin hole through at y 10; a barrel from r 4 to r 3 | one file each (`2607b.dat` for 2607bc01) |

6195-1's two robotic arm groups are still reported (a model error at the first
joint) and now include the jaw or magnet holder that joined them.

## Data checks before held-out 6 (Dec 25)

No set was run for this; the parts came from a list of Shadow files under an old
part number (18 current lettered parts) and the two data candidates left from Dec 16.

- **13 lettered parts got their entry** after a check of each snap against both
  drawings (ray profile around its axis): 3 unchanged (2374b, 4207b, 4485b), 10
  moved or resized with the redrawn part. Copying the old entry would have been
  wrong for those 10: 25893a's bar is at y 8, not 10.
- **5 needed nothing:** 801a, 825a, 3308a and 46212a take the same snaps from their
  subfiles; 30152a has its own.
- **2532 (peg leg): fixed.** The hip is drawn as a hole.
- **32187 (driving ring extension): no change.** The 6539 ring's neck goes round
  its r 8 collar, in an r 15 groove, with clearance: a sliding clutch, not a male A 10
  profile Shadow left out. 8258-1's flag stays open.
- **stud2a (new): the open stud's hole.** Shadow gives it to stud2 only, though
  both draw it. 191 current parts had no hole for a bar.
- On the 32 models in AlphaBrick-Builds one flag changed: 6285-1's peg leg joins.

## Triage of held-out 6 (Dec 25, checker b5ee6b2)

17 flags, 5 false alarms. Each flag's note is in the set's `verdicts.yaml`.

- checker x2 M (42022-1): the roof's fairing panels against the 32557 cross blocks. Every
  joint is exact; the overlap is a corner about 4 x 3 x 8 LDU and clears at inset 1.
- data x1 H (7641-1): a 3062b on the 6143 round brick, between its four studs. The
  `gaps` generator was run on plates only.
- loose x2 (7641-1, J21): the 4150p02 pizza and the 4719c01 bicycle.
- model x5 H: two 32015 on one centre, and a sunken 6141, two flags (42022-1); a flower
  stem 12 LDU inside its 3062b, two flags (7641-1).
- model x7 M (7641-1): three door handle plates 0.7 to 1.0 LDU off the 60616a stud, whose
  place its header gives; a skateboard and its two axles, 0.7 off each other and 1.0 off the clip
  that holds them; a suitcase 6.3 LDU and 30 degrees out of the man's grip.

## Triage of held-out 7 (Dec 29, checker e32697f)

137 flags, 85 false alarms. One line per cause; each flag's note is in the set's `verdicts.yaml`.

- x2 (42060-1): the 32523 beam sits 2 LDU too low: it is pushed 2 LDU into the beams above it (triage: model, H)
- x4 (42060-1): the excavator stands on the trailer with its track pushed up to 5 LDU into the trailer's 60483 beams and their pin (triage: model, M)
- x1 (42060-1): a 32002 pin and the 48989's own pin fill the same hole of the 32316 beam (triage: model, H)
- x2 (42060-1): axle or pin 1.23 LDU off the hole it goes through (triage: model, H)
- x1 (42060-1): the tilted 32316 arm skims along the top of the 41239 beam; its joints are exact, so the angle is a little too low (triage: model, M)
- x3 (42060-1): the chain tread runs round its two sprockets as it should; a tread on a gear has no joint in the data, so the loop or its frame floats (false alarm; triage: checker, H, not fixed yet)
- x1 (42060-1): the bucket's axle is 1.23 LDU off its beam hole, so the axle, joiner and beam float (triage: model, H)
- x4 (8865-1): the front wheel is up against its knuckle and every joint is exact; the 2738 arm end and the wheel hub overlap by a hair as drawn and clear at inset 0.75 (false alarm; triage: checker, M)
- x2 (8865-1): pin 0.99 LDU off the hole of the tilted 3895 (triage: model, H)
- x2 (8865-1): the steering link's socket is 2.4 LDU off the towball (triage: model, M)
- x6 (8865-1): the 3703's matrix is not a true rotation (error 0.0186), so its holes miss the pins, by 1.02 LDU at the far end (triage: model, H)
- x3 (8865-1): the tilted 3651 pushes its studs about 5 LDU into the end of the plates (triage: model, M)
- x4 (8865-1): the shock absorber eye and a 3713 bush are at the same place on the axle (triage: model, H)
- x1 (8865-1): two 20 LDU thick gears 15 LDU apart on one axle (triage: model, H)
- x1 (8865-1): the steering rack hangs on its two links, whose other ends miss their towballs by 2.4 LDU (triage: model, M)
- x1 (3315-1): hair seated on the head; the minifig exemption looks for "Minifig" and these parts are called "Figure Friends" (false alarm; triage: checker, H, not fixed yet)
- x1 (3315-1): the figure stands exactly on its studs, but its shoes stick out up to 4 LDU into the plate in front (triage: model, M)
- x2 (3315-1): a knife and a fork in the drawer overlap by up to 3 LDU (triage: model, M)
- x4 (3315-1): plant base pressed between the four studs of a 3941 round brick, exact; the 6255 and 4727 bases have no ring in the data (false alarm; triage: data, H, not fixed yet)
- x2 (3315-1): the door rods sit exactly in the stud holes and clip that hold them; the data has 4218b rods as hinge fingers only, which cannot join those (false alarm; triage: data, H, not fixed yet)
- x2 (3315-1): loose on purpose: a round plate as food in the blender jar; the model is right (false alarm)
- x1 (3315-1): loose on purpose: a baking dish in the oven; the model is right (false alarm)
- x2 (3315-1): loose on purpose: cutlery in the kitchen sink; the model is right (false alarm; triage M)
- x2 (3315-1): a round plate as icing on a 97784 cupcake case, centred and 0.3 LDU above it; the data gives the case no top opening (false alarm; triage: data, M, not fixed yet)
- x1 (3315-1): loose on purpose: the lawnmower stands on the lawn; the model is right (false alarm; triage M)
- x6 (8156-1): seated exactly on its stud; the drawn 50967 underside touches the stud's edge and clears at inset 1 (false alarm; triage: checker, H)
- x8 (8156-1): the wheel axle runs 2 LDU off the centre of the beam and tile holes (triage: model, H)
- x7 (8156-1): the front axle and its bushes are pushed up to 9 LDU into the plate and slopes behind them (triage: model, H)
- x1 (8156-1): the tilted cover reaches about 3 LDU into the 3068b tile (triage: model, M)
- x2 (6990-1): a mirrored plate cannot be built; the matrix is wrong even though the part looks the same (triage: model, H)
- x39 (6990-1): a stretched and mirrored piece of cable, which looks the same mirrored; the flexible list knows "Electric Wire", not "Electric Cable" (false alarm; triage: checker, H, not fixed yet)
- x1 (6990-1): the train motor's gear meshes with the track's teeth; a monorail motor is not on the drive-part list (false alarm; triage: checker, M)
- x1 (6990-1): one dish seated exactly on the other; the drawings overlap by a hair at the stud and clear at inset 0.75 (false alarm; triage: checker, H)
- x2 (6990-1): the winder's gear meshes with the rack; a rack winder axle is not on the drive-part list (false alarm; triage: checker, H)
- x3 (6990-1): loose on purpose: a lift-off container standing on its train or vehicle; the model is right (false alarm)
- x7 (6990-1): joined through the 2428 rack or the 2426c01 winder, exact; the data gives neither its underside holes (false alarm; triage: data, H, not fixed yet)
- x1 (6990-1): loose on purpose: a small vehicle carried on the train; the model is right (false alarm; triage M)
- x3 (6990-1): a round part pressed between four studs, exact; the 2450 plate and 2683 motor case have no gap in the data (false alarm; triage: data, H, not fixed yet)
- x1 (6990-1): the stanchion is 1.00 LDU off the track above it (triage: model, H)

### Held-out 7 fixes (Dec 29, 16e4f6e)

| Cause | Fix | Flags |
|---|---|---|
| Mirrored, stretched cable (993) | bare electric and flexible cable counts as flexible; cables sold with plugs do not | 39 |
| No underside (2428, 2426c01) | `undersides.txt`: stud holes read from the drawings of 1,270 parts | 7 |
| Between four studs (2450, 2683) | `studGaps`: worked out for every part | 3 |
| No rim (6255, 4727) | `undersides.txt`: the R8 rim of 244 round 1 x 1 bottoms | 4 |
| 4218b rod, 97784 cup | hand-written entries | 4 |
| Rack winder on rack, monorail gear on track | toothed parts outside the Technic names are drive parts; track on track is not | 3 |
| Hair on a Friends head | two different body parts of a figure may overlap | 1 |

Not changed: overlaps by a hair at exact joints (11), loose on purpose (10), chain treads round sprockets (3),
turntable teeth on a gear (J8b).

## Triage of held-out 8 (Dec 29, checker 16e4f6e)

717 flags, 481 false alarms, 6 unsettled. One line per cause; each flag's note is in the set's `verdicts.yaml`.
"Not fixed yet" is as judged that day; what was fixed since is in the table at the end.

- x1 (42123-1): the 65487 beam is turned the wrong way round its pin, so it reaches into the panel; the same beam on the other side points up and is clear (triage: model, M)
- x2 (42123-1): the tilted front fairing runs a little into the side panel, 4.4 LDU off its nearest hole (triage: model, M)
- x1 (42123-1): two 3-long beams overlap by a whole hole, 18 LDU (triage: model, H)
- x1 (42123-1): two cross pieces side by side on their axles, every joint exact; the drawings overlap by a hair and clear at inset 0.75 (false alarm; triage: checker, M)
- x1 (42123-1): the beam these three parts belong on is turned the wrong way; the same group on the other side is joined (triage: model, M)
- x1 (42123-1): the hose ends pass 2.68 LDU off the holes they go through (triage: model, H)
- x1 (42123-1): loose only in the sub-model on its own; in the whole model a part of the parent holds it (false alarm; triage: checker, M)
- x4 (42043-1): the same part placed twice at one place (triage: model, H)
- x1 (42043-1): the corner of the tilted 2817 plate skims into a round pin joiner; its joints are exact, so the angle is a little off (triage: model, M)
- x12 (42043-1): the round front lights are pushed up to 10 LDU into the plates and tiles of the bumper (triage: model, H)
- x2 (42043-1): the tilted 32348 beam skims into the 32140 beam below it (triage: model, M)
- x4 (42043-1): the cabin roof's pins press 1 to 2 LDU into the cross blocks beside them, though their own joints are exact; model or drawing, not settled (triage: L)
- x3 (42043-1): the 32316 beam stands in the same place as a 42003 cross block and its pins (triage: model, H)
- x5 (42043-1): the seat is sunk up to 7 LDU into the battery box (triage: model, H)
- x4 (42043-1): a shock absorber's rod slides in its cylinder; the drawings overlap by a hair and clear at inset 0.75 (false alarm; triage: checker, H)
- x1 (42043-1): the turntable's teeth mesh with a 32270 gear; a turntable is not on the drive-part list (false alarm; triage: checker, H)
- x2 (42043-1): the steering link's socket is 2 LDU off the towball (triage: model, H)
- x8 (42043-1): the suspension arm sits 1.0 LDU off its pin and 1.2 LDU off its towball (triage: model, H)
- x8 (42043-1): the steering axle runs through the engine block's cross pieces and pins (triage: model, H)
- x1 (42043-1): the steering link's socket is 0.7 LDU off the towball (triage: model, M)
- x2 (42043-1): the shock absorber's eye sits on its axle, 0.1 LDU off, beside the cross block; the drawings overlap by a hair and clear at inset 0.75 (false alarm; triage: checker, H)
- x1 (42043-1): the pin is 1.00 LDU off the beam hole it goes through (triage: model, H)
- x1 (42043-1): a bar and an axle pin fill the same beam hole (triage: model, H)
- x1 (42043-1): the cross block is 1.00 LDU off the axles through it (triage: model, H)
- x4 (42043-1): the suspension arm sits 1.0 LDU off its pin and 1.2 LDU off its towball, so it floats (triage: model, H)
- x1 (42043-1): the bush sits between two axle joiners with no axle through it (triage: model, H)
- x3 (42043-1): held by a shock absorber, whose rod slides in its cylinder; the data has no such joint (false alarm; triage: data, H, not fixed yet)
- x2 (42043-1): the rod of a pneumatic cylinder inside its cylinder; the data has nothing for either part (false alarm; triage: data, H, not fixed yet)
- x122 (8868-1): a stretched piece of cable; the checker allows stretched hose and string, not cable (false alarm; triage: checker, H, not fixed yet)
- x279 (8868-1): a stretched piece of a rubber band the author drew; the checker allows stretched hose and string, not this (false alarm; triage: checker, H, not fixed yet)
- x2 (8868-1): an electric brick with a closed bottom and a second underside in the same place (triage: model, M)
- x4 (8868-1): the cylinders' axle is 2.00 LDU off the brick holes, so the cylinders press into the studs below (triage: model, H)
- x8 (8868-1): the sliding rack is pushed 2 to 6 LDU into the plate and tiles below it (triage: model, H)
- x6 (8868-1): the connecting rod is 0.7 to 2.6 LDU off its piston's joint (triage: model, M)
- x4 (8868-1): the seat is 10 LDU off the studs it stands on; the other seat is right (triage: model, H)
- x1 (8868-1): loose only in the sub-model on its own; in the whole model a part of the parent holds it (false alarm; triage: checker, M)
- x3 (8274-1): two parts on one axle pushed 5 LDU into each other (triage: model, H)
- x7 (8274-1): pins 2.00 LDU off the holes they go through (triage: model, H)
- x6 (8274-1): the half-width beams and their pin stand in the same place as a cross block and its axle (triage: model, H)
- x1 (8274-1): the connector reaches into the gear's teeth (triage: model, M)
- x1 (8274-1): loose on purpose: the harvester head hooks on and lifts off, and its gears only mesh; the model is right (false alarm; triage M)
- x1 (8274-1): the end stud of the 4274 pin sits in the tube under the 3032 plate, exact; the data gives that tube no opening (false alarm; triage: data, H, not fixed yet)
- x2 (8274-1): the panel is 2.00 LDU off the pins that hold it (triage: model, H)
- x4 (31313-1): two towball pins in one hole, 2.5 LDU apart (triage: model, H)
- x2 (31313-1): the ball shooter's axle hole and a cross block's overlap by 5 LDU on one axle (triage: model, M)
- x1 (31313-1): the turning hub of the EV3 motor in the motor's case; the data has no joint between them (false alarm; triage: data, H, not fixed yet)
- x1 (31313-1): loose on purpose: the remote control stands apart from the robot; the model is right (false alarm)
- x1 (31313-1): the pin is 26 LDU off the nearest hole (triage: model, H)
- x3 (31313-1): loose on purpose: a ball in the shooter's magazine; the model is right (false alarm)
- x1 (31313-1): loose only in the sub-model on its own; in the whole model a part of the parent holds it (false alarm; triage: checker, M)
- x1 (31038-1): two plates overlap by a whole stud, 12 LDU deep (triage: model, H)
- x1 (31038-1): loose on purpose: a separate car; the model is right (false alarm)
- x1 (31038-1): loose on purpose: a letter in the mailbox, a printed tile on a plate; the model is right (false alarm; triage M)
- x1 (733-1): loose on purpose: the crane rides on its rails; the model is right (false alarm)
- x2 (733-1): loose on purpose: the hopper slides on tiles; the model is right (false alarm)
- x8 (733-1): the window pane is 2.00 LDU off the frame's hinge (triage: model, H)
- x4 (733-1): the plate stands 4 LDU too high, on top of the studs instead of over them (triage: model, H)
- x2 (4955-1): seated exactly on its studs; the drawn 30360 underside touches their edges and clears at inset 1 (false alarm; triage: checker, H)
- x4 (4955-1): seated exactly on its stud; the drawn 50967 underside touches the stud's edge and clears at inset 1 (false alarm; triage: checker, H)
- x1 (4955-1): the tilted hinge arm runs up to 3 LDU into the printed tile (triage: model, M)
- x6 (6389-1): the shutter is 3.00 LDU off its holder's hinge (triage: model, H)
- x4 (6389-1): the truck's wheels are sunk 7 LDU into the baseplate (triage: model, H)
- x1 (6389-1): the fence stands between the studs, 10 LDU off, and is pushed into the baseplate (triage: model, H)
- x18 (6389-1): the garage door's slats are 16 LDU apart and overlap; the part's own joints put them 19 apart (triage: model, H)
- x23 (6389-1): the garage door slat is about 1.5 LDU off the middle of the groove it runs in (triage: model, M)
- x2 (6389-1): the tile is 2.00 LDU off the studs it sits on (triage: model, H)
- x3 (6389-1): the hinge base is 9.6 LDU off its top, and the round plates 2.4 LDU off the hinge (triage: model, H)
- x4 (6389-1): the round plate is buried in the front of the wheel's hub (triage: model, M)
- x2 (6389-1): the dish is 1 to 2 LDU off the hinge plate and the cone it sits on (triage: model, H)
- x22 (6389-1): 1 to 10 LDU off the stud, hinge or hole that should hold it (triage: model, H)
- x9 (6389-1): the slat's end pins run in the grooved bricks as they should; the data gives that groove nothing (false alarm; triage: data, M, not fixed yet)
- x12 (6389-1): the garage door slat is about 1.5 LDU or more off the groove it runs in (triage: model, M)
- x1 (6389-1): the fence stands between the studs, 10 LDU off (triage: model, H)
- x2 (6389-1): the windscreen is 1.00 LDU off its hinge (triage: model, H)
- x1 (6389-1): the hose reel is 2 LDU off its holder (triage: model, M)
- x2 (6389-1): a round plate as a hub cap in the wheel's recess, 6 LDU short of its floor; whether that holds it is not clear (triage: L)
- x2 (60216-1): the same brick placed twice at one place (triage: model, H)
- x2 (60216-1): a flame dish resting centred on the valve wheel; the drawings overlap by a hair and clear at inset 0.75 (false alarm; triage: checker, M)
- x1 (60216-1): the gas cylinder is pushed 4 LDU into the plate it leans on (triage: model, M)
- x1 (60216-1): loose on purpose: the helicopter in flight, a separate vehicle; the model is right (false alarm)
- x1 (60216-1): loose on purpose: the toilet cabin stands on smooth tiles; the model is right (false alarm; triage M)
- x1 (60216-1): the firefighter stands 1.00 LDU off the studs (triage: model, M)
- x3 (60216-1): loose on purpose: a flame that slides in the grooves of two bricks; the model is right (false alarm)
- x5 (60216-1): loose on purpose: a flame dish to be knocked off; the model is right (false alarm; triage M)
- x10 (60216-1): the flame's pin sits in the hollow stud of the dish, exact; the data does not say that stud is hollow (false alarm; triage: data, H, not fixed yet)
- x14 (60216-1): loose on purpose: water shots in the shooter or in the air; the model is right (false alarm)
- x1 (60216-1): the handlebars are 1.00 LDU off the frame's clip (triage: model, M)
- x1 (60216-1): loose on purpose: spare air tanks stored on the trailer; the model is right (false alarm; triage M)

### Held-out 8 fixes (Dec 29, 2c998cf)

| Cause | Fix | Flags |
|---|---|---|
| Stretched cable (993) and rubber bands (an author's own part) | a piece that an LDCad path file names as its `donPart` may be stretched where that path places it; the same part anywhere else, and rigid chain or tread links, are judged as before | 401 |
| Flames in a dish's hollow studs | `p/stud6a.dat`: the open stud's r 4 hole | 10 |
| Roller door slats in grooved bricks | hand-written entries: the slot of 4216, 4217 and 88393, the end pins of 4218a and 4219a | 9 |
| Shock absorber (4254 in 4255), pneumatic cylinder (u9113 in u9306), EV3 motor hub (99617c01 in 99550c01) | hand-written entries; as a known fit, the rod's hairline overlaps with its cylinder clear too | 6 + 4 |
| A pin's stud in a plate's tube (3032) | `undersides.txt`: the inside of every open stud tube, on 2,929 parts | 1 |

Not changed: loose on purpose (35), overlaps by a hair at exact joints (11), loose only in a sub-model (3),
turntable teeth on a gear (J8b).
