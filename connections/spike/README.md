# SPIKE connection data

Connection (snap) data for the LEGO® Education SPIKE™ Prime electronics,
in the [LDCad Shadow library](https://github.com/RolandMelkert/LDCadShadowLibrary)
format, so the AlphaBrick checker (L3) can tell when a pin or axle really
joins a SPIKE part. Licensed **CC BY-SA 4.0** ([LICENSE](LICENSE)), like the
Shadow library it extends; offered upstream.

## What we found

The plan assumed there was no connection data for the SPIKE parts. There is
no Shadow file for any of these parts *by name*, but the official LDraw
parts draw almost every hole with standard primitives that do carry Shadow
info (`connhol3.dat` for pin holes, `axl3hole.dat` for axle holes,
`23807.dat` for the hub's ports), so a resolver that follows subfiles
(as LDCad does) already gets nearly everything.

Exactly one hole is missing: the angular motors' drive hub (`u9363.dat`,
shared by the large and medium motors) has four pin holes around its axle
hole. Three use `connhol3.dat`; the fourth, next to the zero-position
marker, is drawn with `peghole.dat` and a plain cylinder, so it inherits
nothing. [`parts/u9363.dat`](parts/u9363.dat) adds it with the same info
and depth as its siblings. That one patch fixes both motors.

The printed hub variants `u9363p01.dat` and `u9363p02.dat` (dark and light
bluish grey pointer) are drawn through `s\u9363s01.dat` with the same gap,
so [`parts/u9363p01.dat`](parts/u9363p01.dat) and
[`parts/u9363p02.dat`](parts/u9363p02.dat) add the same hole. In the
current official library 54696 itself reaches the hub through
`54696p01.dat` and `u9363p01.dat`, so without these the medium motor's
fourth hole stays bare (found by lane A's golden test against the official
library).

## Coverage after the patch

Faces are in LDraw part coordinates (-Y is up). "Openings" count each end
of a hole on a face, so a through hole counts once on each side.

| Part | Name | Size, mm | Pin-hole openings | Axle holes | Openings by face |
|---|---|---|---|---|---|
| 45601 | Large Hub | 56.0 x 32.0 x 88.0 | 44 | 0 | +X 8, +Y 12, +Z 6, -X 8, -Y 4, -Z 6 |
| 54675 | Large Angular Motor | 40.0 x 32.0 x 72.0 | 36 | 2 | +X 8, +Y 6 + axle, +Z 2, -X 8, -Y 4 + axle, -Z 2 |
| 54696 | Medium Angular Motor | 24.0 x 32.0 x 71.6 | 22 | 2 | +X 6, +Y 4 + axle, +Z 2, -X 6, -Y 4 + axle |
| 37316 | Distance Sensor | 56.0 x 23.2 x 31.6 | 6 | 0 | +X 2, +Z 2, -X 2 |
| 37308 | Color Sensor | 24.0 x 23.2 x 23.6 | 6 | 0 | +X 2, +Z 2, -X 2 |
| 37312 | Force Sensor | 24.0 x 23.6 x 48.0 | 14 | 1 (button) | +X 4, +Y 4, +Z 2, -X 4, -Z button axle |

The hub also has 6 port sockets (`pwrFnc2Plg`, female); every with-cable
variant (`c01`) adds one plug (male) and otherwise matches its base part.
The full resolved lists, with positions and axes, are the golden files in
[`expected/`](expected/), one per part and variant. On the rover: the hub,
two drive motors (large or medium, to confirm), three distance sensors and
one color sensor.

## Check against the real parts (risk R1)

Before the rover is locked, count the holes on each real part and compare
with the table: per face, pin holes and axle holes. A mismatch means the
LDraw part (or this data) is wrong; note it in the rover's commit message
and fix it here.

- [ ] Hub 45601   - [ ] Large motor 54675   - [ ] Medium motor 54696
- [ ] Distance sensor 37316   - [ ] Color sensor 37308   - [ ] Force sensor 37312

## What the checker's resolver must do

`packages/core` reads these files the way LDCad does, and the golden files
are its test: for each part, its resolved snaps should equal
`expected/<part>.json` (positions to 0.001 LDU).

1. Look up shadow info for every file in the part's tree: first
   `connections/spike/parts/<name>`, then the Shadow library.
2. A file's snaps are its own metas plus everything inherited from the
   subfiles it references, placed by each reference's matrix.
3. `SNAP_INCL [ref=...]` includes another file's snaps at `pos`/`ori`/`grid`.
4. `SNAP_CLEAR` drops all inherited info; `SNAP_CLEAR [id=x]` drops only
   inherited info with that id.
5. `[grid=...]` repeats a snap (`C` = centred count, then steps in X, Z).
6. Scaled references: `[scale=YOnly]` stretches section lengths by the
   reference's Y scale; the default (`none`) keeps the snap's size and
   normalises its orientation. (Assumption, matching how the primitives
   are used; confirm against the LDCad docs.)
7. The snap's axis is its local Y. Studs and anti-studs extend from `pos`
   towards local -Y; `center=true` shapes are centred on `pos`.
8. Identical snaps (same kind, gender, group, shape and pose) count once.
   In the official library `u9363.dat` includes `u9363p01.dat`, so both
   patches reach the same hole there.

[`tools/resolve-snaps.mjs`](tools/resolve-snaps.mjs) is a dependency-free
reference implementation of these rules (MIT, like the rest of the code).

## Files

```
LICENSE                 CC BY-SA 4.0 (this folder's data)
parts/u9363.dat         patch: the drive hub's fourth pin hole
expected/<part>.json    resolved connection points per part (generated)
tools/resolve-snaps.mjs resolve a part's snaps (Shadow + patches)
tools/make-expected.mjs regenerate expected/
test/                   npx vitest run --root connections/spike
```

Regenerate the golden files after changing a patch or updating either
library:

```bash
node connections/spike/tools/make-expected.mjs --ldraw <ldraw-dir> --shadow <shadow-dir> --note "<library versions>"
```

## Sources and versions

- Part geometry: the LDraw parts library (CC BY 4.0), read from the GitHub
  mirror `gkjohnson/ldraw-parts-library` at commit 1f24cac (2024-04-17),
  because library.ldraw.org was not reachable from the build session.
  Re-run `make-expected.mjs` against the current official library before
  offering the patch upstream (the Shadow library asks for that).
- Snap conventions: LDCad Shadow library (CC BY-SA 4.0) at commit 9b1131f
  (2026-09-10), by Roland Melkert and contributors.
- LEGO and SPIKE are trademarks of the LEGO Group, which does not sponsor,
  authorise or endorse this project.
