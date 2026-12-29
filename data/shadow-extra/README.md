# Shadow-library supplements

Connection metas (LDCad `SNAP_*` format) for parts whose data is missing or
incomplete in the [LDCad Shadow Library](https://github.com/RolandMelkert/LDCadShadowLibrary).
The checker reads these in addition to the Shadow library (metas are appended to
the library's file of the same name, if any).

Each file says why it exists. Every entry was written against the real part
geometry, found missing while calibrating the checker on LDraw OMR set models,
and is meant to be offered upstream.

| File | Adds | Found in |
|---|---|---|
| parts/3023.dat | underside holes of Plate 1 x 2 | OMR 1621-1, 7140-1, 889-1, 10174-1 |
| parts/4871.dat | stud in the centre tube of Slope 45 4 x 2 Double Inverted | OMR 1621-1 |
| parts/4592.dat | Hinge Control Stick Base: a finger run at the drawn pivot (0 -2 0); the Shadow run at the origin stays as the legacy position | OMR 7140-1 (drawn pivot), 1621-1 (legacy) |
| parts/43722a.dat, 43723a.dat | underside of Wing 2 x 3 Right/Left: since Update 2026-05 drawn without stud-tube primitives, so no underside data | OMR 10174-1 |
| parts/3820.dat | second hand clip at the pre-2018 grip position, where OMR models hold tools (0.669 LDU from the current one) | OMR 374-1, 928-1 |
| parts/4092a.dat | Train Bogie Plate with Long Pin: the R6 collar under the pin, which fills the hole of a 4093c train base | OMR 10020-1 |
| parts/87580.dat | Plate 2 x 2 with 1 centre stud (jumper): the Shadow file includes 3022, so it listed four corner studs the part does not have; replaced by the snaps of its own subfiles (3068b, stud2) | user report, Dec 14 |
| parts/2683.dat | Monorail Motor Case: only the Shadow stud snaps on the case faces (top y -2, side x 37) and the -x electric studs; drops the 4 LDU snaps inherited from the stretched stud groups, 1.75-2.25 LDU inside the case | OMR 6399-1 (2619 box on 2684c01), Dec 15 |
| parts/3741.dat | Plant Flower Stem (obsolete drawing, 16 LDU base): the socket under its hollow base and the R8 bottom ring, as the Shadow file of the redrawn 3741a has them; the three flower pins (R 2 6 from each pin's edge ring, as 3741a's) | OMR 6399-1 (3741c01 on 309p04), Dec 15; OMR 6397-1 (3742 flowers), Dec 16 |
| parts/4033.dat | Train Window 1 x 4 x 3: the pane pivot run (group win-1-4-3) at the drawn side-hole radius 2.5 instead of 4, so the 3855a/b panes (R2) pair with it as they do with 6556 (J8a) | OMR 6399-1 (12 panes), Dec 15 |
| parts/s/973s01.dat | Minifig torso (all 973 variants): a second arm socket pair at ±15.5 8 0, where LeoCAD's Minifig Wizard placed arms until 2019 (0.99 LDU from the Shadow sockets, which stay); J8c legacy position | OMR 6399-1 (18 arms), 10020-1 (4), Dec 15 |
| parts/44772.dat | Wheel Rim 34 x 56 with 6 Spokes and 3 Pegholes: the three pegholes (drawn with `peghole.dat` and `4-4cyli`, which carry no snaps; the rim has no Shadow file), so a hub pinned into the rim pairs as a pin fit (J4 #3, J8b) | OMR 8110-1 (92909 portal hubs), Dec 15 |
| parts/6254.dat | Minifig Food Ice Cream Scoops: the ball on top, as a male R6 where an anti-stud pressed onto it seats (4.64 deep) | AlphaBrick-Builds nasa-rocket, Dec 15 |
| parts/92910.dat | Technic Ball Joint 2.25 with C-Shape Frame: the centre pin hole on the ball's axis (drawn with peghole.dat, 4-4cyli and peghole5.dat, z -30 to -50), which the Shadow file leaves out | OMR 8110-1 (drive axles through both frames), Dec 16 (J10c) |
| parts/2475.dat | Brush Holder Car Wash (no Shadow file): at each end, the pivot pin hole on its x axis (peghole.dat, then r 6) and the three-quarter round r 5 cradle at y 48 where a 2497 brush axle's end sits | OMR 6397-1 (car wash brushes), Dec 16 |
| parts/2400.dat | Door 1 x 5 x 10 with 1/4 Circle Top (no Shadow file): the hinge finger between its two notches (y 4 to 44 on the x 0, z 0 edge), as 3582's Shadow entry for the 3644 door | OMR 6769-1 (doors in 3581 holders), Dec 16 |
| parts/3828.dat | Car Steering Wheel (old): the hub restated as a female R 4 x 6 through hole; Shadow has it male, like the 3829a stand's post it fits on, so the pair never joined | OMR 6397-1 (two cars), Dec 16 |
| parts/60594.dat | Window 1 x 4 x 3 without Shutter Tabs: a second hinge position for panes and glass, z 4, the front end of the drawn slot (Shadow has z 5) | OMR 10185-1 (10 panes and glasses), Dec 24 |
| parts/6088.dat | Minifig Helmet with Underwater Antenna (no Shadow file): the visor pivots, where 6090's header places it | OMR 6195-1 (6090 visors), Dec 24 |
| parts/30154.dat | Minifig Sextant: its stud-sized end | OMR 10185-1 (lamps), Dec 24 |
| parts/4220.dat | Arm Piece with Grab Jaw Holder (obsolete drawing, no Shadow file): the two r 3 jaw bars, as 4220a's | OMR 6195-1 (4221 jaws), Dec 24 |
| parts/2607b.dat | Magnet Holder 2 x 3 (2025 drawing, no Shadow file): the pin hole and underside socket, as 2607's | OMR 6195-1 (2607bc01 on an arm), Dec 24 |
| parts/4210a.dat | Minifig Hose Nozzle: the barrel between the handle and the tip | OMR 6195-1 (nozzle through a 4590 stud), Dec 24 |
| parts/2374b, 4207b, 4485b (.dat) | the Shadow entry filed under the bare number (2374, 4207, 4485), unchanged: same shape | check of all lettered parts, Dec 25 |
| parts/2447b, 6119b, 30170b, 30171b, 4247a, 4522b, 6124b, 25893a, 28974a, 30159b (.dat) | the Shadow entry filed under the bare number, moved or resized to the redrawn part (each file says how) | the same check; 25893a from a photo build |
| parts/2532.dat | Minifig Leg Wooden: the hip as a hole (Shadow has a male pin, like the hip pin it goes on) | OMR 6285-1 (peg leg), Dec 25 |
| p/stud2a.dat | Stud Open without Base Edges: the r 4 hole, which Shadow gives stud2 but not stud2a; 191 parts had no hole from it | found while checking 25893a, Dec 25 |

| parts/3021, 3020, 3795, 3034, 3832, 2445, 91988, 4282 (.dat) | a stud inside each centre tube of 2-wide plates (generated: `scripts/shadow-extra.ts tubes`) | OMR 1972-1 (3034), 8258-1 (2445) |
| undersides.txt | the inside of the open stud tubes (stud4) of 2,929 more parts, which takes a stud or a stud-sized pin (OMR 8274-1, a 4274 in a 3032); stud holes on 1,270 parts the Shadow library gives no underside (or less than half of it), and the R8 rim of 244 round 1 x 1 bottoms, read from the part drawings (generated: `scripts/undersides.ts`) | OMR 6990-1 (2428, 2426c01), 3315-1 (6255, 4727), Dec 29 |
| parts/4218b.dat, 4219b.dat | Roller Door: the top rod as a plain R 4 bar, besides its hinge fingers | OMR 3315-1 (rod in a hollow stud and a clip), Dec 29 |
| parts/97784.dat | Cupcake Case: the cup on top, which holds a round 1 x 1 plate | OMR 3315-1, Dec 29 |
| p/stud6a.dat | Stud Open for round 2 x 2 parts, without base edges: the r 4 hole, which Shadow gives stud2 (and J30 gave stud2a) but not stud6a | OMR 60216-1 (flames on 2654a dishes), Dec 29 |
| parts/4216, 4217, 88393 (.dat) | the upright slot for a roller door, as an r 4 channel (one at each end of 4217) | OMR 6389-1 (garage door), Dec 29 |
| parts/4218a.dat, 4219a.dat | Roller Door, obsolete drawings: the end pins, as they fill that slot | OMR 6389-1, Dec 29 |
| parts/4254.dat, 4255.dat | Technic Shock Absorber 6.5L: the rod's axle-shaped shaft and the guides it slides in; all the complete absorbers use these two | OMR 42043-1, Dec 29 |
| parts/u9113.dat, u9306.dat | Technic Pneumatic Cylinder 2 x 11: the piston rod and the hole in the cap it runs through | OMR 42043-1, Dec 29 |
| parts/99617c01.dat, 99550c01.dat | EV3 Large Motor: the drive hub in the case, a generic pair at their shared centre | OMR 31313-1, Dec 29 |

The gap between each 2 x 2 group of studs, which holds the R8 rim of a round
1 x 1 part, needs no data: `studGaps` in packages/core adds it to every part.

`undersides.txt` finds a stud hole where a stud can go up from below, touches
walls, tubes or pins on all sides and has a free way in. Checked on 300 parts
whose underside the Shadow library does describe: it found 84% of their 4,631
holes, and what it found beyond them was inside stud tubes (radius 6) in the
cases looked at. Parts with no connection data at all are left out: they count
as joined to whatever they touch. Parts that hide a hole behind drawn detail are
missed, not guessed.

Generated blocks come from `node scripts/shadow-extra.ts <mode> <part>...`,
which reads the part's own geometry and Shadow data and writes only what is
missing; rerun it after a library update.

Licence: CC BY-SA 4.0 (see LICENSE), the same as the Shadow library.
