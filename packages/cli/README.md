# brick

The AlphaBrick command line (Plan Section 7).

| Command | Does |
|---|---|
| `brick check <model>` | L1–L4, step and pool checks; exit 1 on an L1–L3 failure; writes `check.json` in a build folder (schema: [packages/check/CHECK-JSON.md](../check/CHECK-JSON.md)) |
| `brick render <model>` | 4 PNG views in `renders/` (software rasteriser: no browser or GPU needed) |
| `brick pack <model>` | `packed.mpd`: the model plus every library file it uses, and the colours it uses |
| `brick find <query>` | search the LDraw library and the Rebrickable catalog by name, number or category |
| `brick pool <set>` | a set's inventory as a parts pool, spares included |
| `brick parts <model> [--csv\|--bricklink]` | parts list, CSV or BrickLink wanted-list XML |
| `brick diff <rev1> <rev2> <model>` | added, removed and moved parts between git revisions (`.` = working tree) |
| `brick part build <name>` | runs `parts/custom/<name>/part.py --dat part.dat --stl part.stl [--printer printer.yaml]` |
| `brick --version` | checker version and AlphaBrick commit |

`<model>` is a file, a folder holding `model.mpd`, or a slug under `models/`.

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
