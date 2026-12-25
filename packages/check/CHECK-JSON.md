# check.json (schema version 1)

`brick check` writes `check.json` next to `model.mpd` in a build folder. The
types are in [`src/report.ts`](src/report.ts); this page lists the fields and
what each issue code means. New fields are optional, so older readers keep
working, and `version` stays 1.

```jsonc
{
  "version": 1,
  "model": "models/serpent-island/model.mpd",
  "checker": { "version": "0.1.0", "inset": 0.5 },
  "summary": { "pass": false, "blocking": 3, "warnings": 12, "parts": 1293, "submodels": 66, "steps": 500, "ms": 5447 },
  "levels": {
    "L1": { "status": "warn", "issues": [ /* Issue */ ], "stats": { /* numbers */ } },
    "L2": { ... }, "L3": { ... }, "L4": { ... },
    "L5": { ... }, // only with a refs/camera.txt
    "step": { ... }, "pool": { ... }
  }
}
```

`summary.pass` is true when L1–L3 have no `block` issue. A level's `status` is
`fail` (a block), `warn`, `pass`, `skipped`, or `info` (measured, not judged:
L5 only).

## Issue

| Field | Type | When |
|---|---|---|
| `level` | `L1` `L2` `L3` `L4` `L5` `step` `pool` | always |
| `severity` | `block` `warn` `info` | always |
| `code` | string, below | always |
| `message` | string | always |
| `parts` | PartRef[] | the parts the issue is about |
| `model` | string | the model file it was found in (L3, step) |
| `step` | number, 1-based | step issues |
| `subject` | string | L1 `unresolved`, `studio-part`: the part name |
| `replacements` | Replacement[] | L1 `unresolved`, `studio-part` (J2) |
| `group` | string | L3 `floating`, `submodel-floating`, `loose-item`, `loose-ok` (J3) |
| `recommendation` | `{ verdict, reason }` | the same L3 issues (J3) |

PartRef: `{ id, part, color, file, line }`. `id` is the part's index in the
checker's flattening of the model it was found in; `file` and `line` are the
type 1 line that placed it.

### replacements (DECISIONS J2)

On each unresolved or Studio-only part, 2–3 LDraw parts to use instead, best
first (fewer when the library has no more):

```json
"replacements": [
  { "part": "2431.dat", "name": "Tile 1 x 4", "reason": "same part without the print (checked as this)" },
  { "part": "2431p01.dat", "name": "Tile 1 x 4 with ...", "reason": "a printed version in LDraw" }
]
```

Order: for a Studio-only part, the part the check used in its place; then the
other names the Studio or BrickLink number points at; then library parts of
the same number (printed versions first when the original was printed, else
mould variants and assemblies first). `reason` is one of "same part without
the print (checked as this)", "LDraw number for this Studio part (checked as
this)", "same number in LDraw", "same part without the print", "a printed
version in LDraw", "a mould variant of the same part", "an assembled version
of the same part".

### group, recommendation and `loose_ok:` (DECISIONS J3)

Each floating group carries:

```json
"group": "rock door: 10 parts #7b58179f",
"recommendation": { "verdict": "mistake", "reason": "touches the model, but no stud, pin or clip joins it: likely misplaced slightly (Plate 1 x 2, Plate 2 x 4)" }
```

- `group` is `<file of its first part>: <n> part(s) #<hash>`, the hash being
  over the group's file, parts and colors. It does not change when lines
  move or other parts change. It changes when the group's own parts change,
  so a changed group is reviewed again.
- `verdict` is `loose` (likely loose by design: coins, food, tools, cargo,
  animals, plants, a whole minifig) or `mistake` (structural parts, minifig
  parts off their figure, a group touching the model with no connection, or
  more than 20 parts). `reason` is one line.

To approve a group, add it to `build.yaml`:

```yaml
loose_ok:
  - group: ["rock door:1593", "rock door:1594"]
    reason: "a door that opens"
    approved: 2026-12-13
```

`group` lists every part of the group as `<file>:<line>`, as the issue's
`parts` name them (`file` and `line`), in any order, case ignored: the format
the app writes. A list matches only the whole group. On the next check that
group reports as `severity: "info"`, code `loose-ok`, with its `group` id, and
its reason appended to the message. It no longer blocks. A single string also
works: the `group` id, the app's fallback id `<file>:<line> +<n-1>` (first
part's line), or the one part of a one-part group. `L3.stats.looseApproved` counts
approved groups. An entry that matches no floating group warns
(`loose-ok-unmatched`), so it can be reviewed again.

## Issue codes

| Level | Code | Severity | Meaning |
|---|---|---|---|
| L1 | `parse` | block | line that does not parse |
| L1 | `empty` | block | no model in the file |
| L1 | `unresolved` | block | a file that resolves nowhere (has `subject`, `replacements` for parts) |
| L1 | `studio-part` | warn | Studio/BrickLink part name, checked as an LDraw part (J2) |
| L1 | `studio-color` | warn | Studio color code, checked as an LDraw color (J2) |
| L1 | `cycle` | block | a submodel that references itself |
| L1 | `color` | block | color not in LDConfig |
| L1 | `no-color-table` | warn | LDConfig not found; colors not checked |
| L1 | `mirrored` | block (warn for flat stickers and flexible parts) | negative determinant |
| L1 | `rotation` | block | scaled or skewed matrix |
| L1 | `rotation-rounded` | warn | rotation written imprecisely; checked as the nearest rotation |
| L1 | `duplicate` | block | same part at the same place twice |
| L2 | `collision` | block | parts intersect at the inset |
| L3 | `floating` | block | a group not connected to the main body (has `group`, `recommendation`). A separate model that stands on nothing floats too, and its message says how far it is above the floor and from the nearest other part |
| L3 | `submodel-floating` | warn | Studio files: floats only inside its submodel (J4 #7) |
| L3 | `loose-item` | warn | a floating group of 1 to 3 parts, all of a kind people leave loose by name (food, tools, weapons and other things a minifig holds, animals, gems, coins, barrels; small tiles printed as food, paper or a phone; complete bicycles and carts, J35), not touching a minifig hand and not within 5 LDU of a joint it could make (J26); has `group`, `recommendation` |
| L3 | `loose-ok` | info | a floating group approved in `loose_ok:` (J3) |
| L3 | `separate-model` | info | a separate model in the set's main file (whole submodel instances, e.g. a minifig beside a vehicle) that stands on something: within 5 LDU of the model's floor, or touching another part within 1 LDU |
| L3 | `loose-ok-unmatched` | warn | a `loose_ok:` entry that matches no floating group (now connected, or its parts changed); has `group` |
| L3 | `flexible-run` | warn | a run of hose or tube segments checked as one body (J4 #1) |
| L3 | `no-connection-data` | warn | parts connected by contact only |
| L3 | `embedded-official` | info | an embedded copy named for an official part (`<model> - 2540.dat`) whose bounding box agrees within 0.5 LDU: checked with the official part's connection data and description. Applies when the copy has no connection data of its own, or only snap lines without a position (has `subject`) |
| L3 | `embedded-no-connection-data` | warn | an embedded part with no connection data of its own, or named for an official part and with only snap lines without a position, that could not be matched (no official part of that name, or boxes differ by more than 0.5 LDU; has `subject`) |
| L4 | `not-produced` | warn | part/color combination never produced (Rebrickable) |
| L4 | `unknown-color` | warn | color with no Rebrickable equivalent |
| L4 | `unmapped` | warn | part with no Rebrickable number |
| L5 | `photo-match` | info | the photo score in one line (below) |
| step | `floating-at-step` | warn | parts held only by a later step |
| pool | `overage` | warn | more parts than the pool's sets hold |

## L5: the photo match (DECISIONS J11c)

Present only when the model folder has a `refs/camera.txt` (`brick fit-camera`
writes it). It is advisory: always `status: "info"` with one `info` issue, so
it never blocks, never warns and is not counted in `summary`.

```json
"L5": {
  "status": "info",
  "issues": [{ "level": "L5", "severity": "info", "code": "photo-match", "message": "outline overlap 0.60 (0.46 color by color), edges 6.5 px apart, against refs/sled-photo.jpg" }],
  "stats": {
    "photo": "refs/sled-photo.jpg", "camera": "56.61,29.07,15.43,12.69,975.97,-15.09,-50,6",
    "outline": 0.597, "colorIou": 0.456, "edge": 6.48,
    "renderToPhoto": 6.06, "photoToRender": 6.9, "cost": 23.85
  },
  "colors": [{ "name": "Reddish Brown", "codes": [70], "iou": 0.63 }],
  "note": "(the same line as the issue)"
}
```

- `outline`: overlap (IoU, 0-1) of the model's outline with every photo pixel
  in one of the model's colors. An object in the photo that is not in the
  model but shares a color lowers it.
- `colors`: the same per color, `colorIou` their mean, weighted by how much
  of the render each covers. Colors a photo cannot tell apart share an entry.
- `edge`: the mean two-way edge distance, the mean of `renderToPhoto` and
  `photoToRender`, in px with the photo's long side scaled to 1000; each
  distance is capped at 15.
- `cost`: what `brick fit-camera` minimises: `renderToPhoto + photoToRender +
  20 x (1 - colorIou)`. Lower is better.

When the photo or `camera.txt` cannot be read, `status` is `skipped` and
`note` says why.

## Stats worth reading

- Soft parts (pneumatic tube ends, rigging, string, rope, sails; by
  description) are compared at 2 LDU against anything (held-out 2 cluster 4).
  The tube ends and segments placed in an LDCad hose path file (`!LDCAD
  PATH_CAP` / `PATH_POINT`) count as one body in L3.
- A part described "Sticker" counts as attached in L3 to a face it lies on
  within 2 LDU (held-out 2 cluster 10); every other contact is 0.5 LDU.
- `L2.stats`: `fitPairs` (axle, pin and bar fits, J4 #3, and balls in their sockets, J8b, at 2 LDU),
  `meshingPairs` (drive parts at 2 LDU, J4 #2), `collisions`, `exempt`.
- `L3.stats`: `floating`, `submodelFloating`, `repeatsDropped`,
  `flexibleRuns`, `studioSubmodelWarnings`, `looseItems`, `looseApproved`.

## Known limits

- **Gear blind spot (accepted, DECISIONS 2026-12-13 late night).**
  Overlapping thin gears may pass L2 at insets of 1.5 LDU and up: drive
  parts are compared at the compliant inset (J4 #2), and two thin gears
  pushed too far into each other can still clear it. L2 does not check gear
  spacing. Revisit with a gear-spacing check (axle positions and pitch
  radii) if the SPIKE rover uses gear trains.
