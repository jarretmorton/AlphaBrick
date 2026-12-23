# brick

The AlphaBrick command line (Plan Section 7).

| Command | Does |
|---|---|
| `brick check <model>` | L1–L4, step and pool checks; exit 1 on an L1–L3 failure; writes `check.json` in a build folder (schema: [packages/check/CHECK-JSON.md](../check/CHECK-JSON.md)) |
| `brick render <model>` | 4 PNG views in `renders/` (software rasteriser: no browser or GPU needed) |
| `brick fit-camera <model>` | finds the camera a photo in `refs/` was taken from and writes `refs/camera.txt` (below) |
| `brick compare <model>` | scores the model against its photo at `refs/camera.txt`; writes `renders/compare.png` (photo, render, blend) |
| `brick pack <model>` | `packed.mpd`: the model plus every library file it uses, and the colors it uses |
| `brick find <query>` | search the LDraw library and the Rebrickable catalog by name, number or category |
| `brick pool <set>` | a set's inventory as a parts pool, spares included |
| `brick parts <model> [--csv\|--bricklink]` | parts list, CSV or BrickLink wanted-list XML |
| `brick diff <rev1> <rev2> <model>` | added, removed and moved parts between git revisions (`.` = working tree) |
| `brick part build <name>` | runs `parts/custom/<name>/part.py --dat part.dat --stl part.stl [--printer printer.yaml]` |
| `brick --version` | checker version and AlphaBrick commit |

`<model>` is a file, a folder holding `model.mpd`, or a slug under `models/`.

## Matching a photo

`brick fit-camera <model> [--photo refs/<file>] [--trust <file:line>,...]`
lines the model's render up with a photo (JPEG or PNG) and writes the camera
to `refs/camera.txt`: comment lines naming the photo and the render command,
then the `--camera` spec. It tries every direction (`--start <camera>` adds a
closer look around one), then refines the best few. `--no-write` only prints.

- **Colors:** each photo pixel is background (sampled from the image border),
  one of the model's own colors, lit or in shade, or something else. Colors
  too close to tell apart count as one. Pixels showing something else (a
  hand, a figure that is not in the model) are left out of the overlap.
- **Score, lower is better:** mean render-to-photo edge distance + mean
  photo-to-render edge distance + 20 x (1 - overlap). Distances are px with
  the photo's long side scaled to 1000, each capped at 15. The overlap (IoU)
  is taken color by color, each weighted by how much of the render it covers.
- **Rulers:** `--trust` names parts whose real size you are sure of (a
  minifig, 1 x 1 rounds) by file and line, as `check.json` does; they weigh
  3x, and their edge distance is printed on its own.
- **A poor fit** (over 18) prints a warning. It usually means the model's
  proportions are wrong. Colors close to the background (white on a white
  sheet), or objects in the photo in the model's colors, raise the score too.

`brick compare` prints the same score for the camera in `refs/camera.txt`,
and `brick check` records it as L5 in `check.json`. It is advisory: neither
fails on it.

## Install, pinned

From a checkout at a fixed commit (what the builds-repo Action does):

```bash
git clone https://github.com/jarretmorton/AlphaBrick && cd AlphaBrick && git checkout <sha>
npm ci
npm run fetch:ldraw && npm run fetch:shadow    # once; cached in ~/.cache/alphabrick
npm run fetch:rebrickable                      # optional: enables L4, pool and find
npx brick check path/to/model.mpd
```

`npm ci` links `brick` into `node_modules/.bin`. Node ≥ 22.18 runs the
TypeScript sources directly.

Or as one self-contained file: `npm run build:cli` writes
`packages/cli/dist/` (`brick.mjs`, `fetch-*.mjs`, `part-map.json`,
`shadow-extra/`, `VERSION.json`); copy the folder anywhere and run
`node brick.mjs ...` with no `npm install`.

## Data

- Cache: `$ALPHABRICK_CACHE` or `~/.cache/alphabrick` (never committed).
- Builds repo: custom parts resolve from `parts/custom/<name>/part.dat` as `<name>.dat`.
- Connection data: every `connections/<set>/parts/*.dat` replaces the Shadow-library file of the same name. `ALPHABRICK_CONNECTIONS` overrides the list; it takes set folders (`connections/spike`), not `connections/`, separated by `:`.
- Part map: `data/part-map.json` (Rebrickable API; LDraw → Rebrickable/BrickLink IDs).

Parts data: LDraw (CC BY 4.0), LDCad Shadow library (CC BY-SA 4.0),
Rebrickable. LEGO is a trademark of the LEGO Group, which does not sponsor
or endorse this project.
