# AlphaBrick viewer (app/)

Phone-first web viewer for brick-compatible models in the private builds repo
(plan M1). Vite + TypeScript + three.js, built on `packages/core` (parser,
resolver, flattening, part meshes). Deployed to GitHub Pages by
`.github/workflows/deploy.yml`.

## What it does

- **Open a model** from `models/<slug>/packed.mpd` in the builds repo through
  the GitHub contents API, with a per-device fine-grained token kept in
  browser storage: Contents read and write on the builds repo only (plan D16,
  amended), so the app can save part edits, loose-part approvals and new
  versions as commits; an older read-only token still views, and saving
  says it is read-only). Falls back to `model.mpd` (library parts then show as
  boxes) until the Action has written `packed.mpd`. Repeat opens send the
  cached ETag and reuse the cached text on `304`.
- **Settings → GitHub sync**: repository, branch, access token (dots, with
  Show), token expiry date, this device's name, then Save, Test connection and
  Forget token (which asks first), and a folded “How to make a token”.
  HarkenJot's section has the same fields, buttons and words in the same order;
  keep them alike. A pasted github.com address becomes `owner/name`; Save and Test
  refuse a classic token (one that doesn't start with `github_pat_`), and Test
  refuses a public repo. A classic token saved before 0.27.0 still opens and
  saves models until it's replaced. The branch is `main` unless changed; left blank, the app asks
  GitHub for the repo's default. The device's name goes on the last line of every
  commit the app makes (`Device: phone`). GitHub does not let browser code read a token's
  expiry (the `Github-Authentication-Token-Expiration` header is not
  CORS-exposed), so the expiry is entered by hand and a banner warns 7 days
  ahead. 401/403/404/rate-limit responses each get their own message (plan R6).
- **Sizes and scrolling**, as in the other apps: text and buttons use the
  `--fs-*` and `--btn-*` variables at the top of `src/styles.css`, never a new
  number (the step arrows keep theirs). With a mouse only the part under the
  banner scrolls; phones scroll the page. Scroll through `scroller()` in
  `src/ui/dom.ts`, never `window`.
- **States** (plan D7): every repo model shows Draft, Ready or Locked from
  `build.yaml` (no `status` or no file counts as Draft, no `locked` as
  unlocked) and its `check.json` result: passing, failing (N blocking) or not
  checked yet, in the model list and the model header. A failing model's
  header adds a line like “158 blocking: L1 8, L2 14, L3 136” that opens the
  Check tab.
- **Folders** (DECISIONS J7b): the model list is grouped by folder, in the
  order of `folders.yaml` at the builds repo root, each folder with its
  one-line description and model count; folders start closed, and
  the ones you open stay open on this device. A model is in the folder its `build.yaml` names
  (`folder: My builds`); a locked model, whose `build.yaml` is never edited,
  is placed by slug under the folder's `models:` in `folders.yaml`. Folders
  that only a `build.yaml` names come next, then **Unfiled**. Held-out sets
  show their batch (`holdout:`). Without `folders.yaml`, models group by
  their `folder:` lines alone.
- **Move to folder…** (the **⋯** on a model's row): pick a folder; one commit
  sets `folder:` in that model's `build.yaml` (read fresh at the branch head;
  other lines and the comment kept), message like
  `alphy: move to folder Evals (from My builds)`. A locked model can't be
  moved, and the menu says why: its `build.yaml` is never changed, it is in
  its folder because `folders.yaml` lists it there, so moving it means
  changing `folders.yaml` or unlocking it first.
- **Delete model…** (J7a), for unlocked models: type the model's slug to
  enable **Delete model**; one commit removes every file under
  `models/<slug>/` (model, `build.yaml`, photos, `check.json`, renders),
  message `Delete model <slug> (<title>)`, and history keeps it. Blocked,
  with the reason shown instead of the box, for a locked model and for a
  model another model names in `sources:` (`models/<slug>`, its new
  versions): delete the copy first. Both guards are checked again at the
  branch head before the commit, and the builds repo's check blocks such a
  deletion too. A new version saved from the app (`-v2`) keeps its
  original's folder.
- **The included model**, Alphy (`models/alphy/`), opens without a token. It is
  hidden once a builds repo is connected (a token is set); **Show the
  included model** in Settings lists it again (J7d). Git holds only its `model.mpd`;
  the deploy workflow packs it with its LDraw parts into the site
  (`scripts/pack-included.ts`), and without that file the app reads the parts
  one by one from its LDraw mirror.
- **Appearance**: Light, Dark or System (default; follows the device), picked in
  Settings and kept on this device. `index.html` applies it before first
  paint; the 3D background and faded parts follow it.
- **3D**: orbit, pinch-zoom, two-finger pan, tap a part for its name, color,
  step and source line. Renders on demand only. Shows how long the model took
  to open, split into fetch, parse, meshes and first frame.
- **Part card tools**: a tapped part's card and the Add part palette (for the
  part just added) have the same buttons. First row: **Other spot**, **Undo**
  and, in a shared draft, **Copy** and **Redo**. Second row, each an icon (`src/ui/icons.ts`) with a word:
  **Rotate**, **Connect**, **Color**, **Swap** (Alternates) and **Delete**. A
  tool opened from the palette goes back to it when it closes. On screens under 600 px wide the
  buttons show the icon only; the tool's name stays the button's label (read
  out by screen readers, shown on hover). The Color drop is filled with the
  part's color.
- **Alternates and part swaps**: the card's **Swap** button opens Alternates. It
  lists the picks for that part under `alternates:` in `build.yaml` (written by
  whoever built the model, best first), suggestions (same base number, same
  size in the same category or as a plate, tile or brick, nearby sizes, the
  same category), and a search over every official LDraw part by number or
  name (`data/part-index.json`). Tapping one swaps it in at once, keeping
  color, position and rotation, for this part or all parts of that part and
  color in the model; its geometry comes from a GitHub copy of the LDraw
  library (`src/lib/library.ts`), and for the parts that copy lacks from
  `ldraw/` on the site, built by `scripts/build-app-parts.ts` on deploy. Pictures are Rebrickable's part renders.
  Swaps stay unsaved (a bar over the view, with Undo all) until **Save** (see
  below).
- **Other spot**: moves the part to the next place where it fits the part that
  holds it (the most joints; the lower one on a tie) without clashing. Places
  that look the same, such as a 2 x 2 brick turned on the spot, count as one
  (`looksSame` in `src/viewer/partgeom.ts`). However many taps, one Undo goes
  back to where it was.
- **Delete, Rotate and Connect**: **Rotate** (turns
  about where the part is held: spin about the up axis, tip about the side
  axis, roll about the front axis; each row is a stepper, **−** [step] **+**,
  with the step typed in degrees, 90 to start, kept while the page is open), **Connect** and
  **Delete**. While Rotate is open, the 3D view shows each axis through the
  part in its row's color (spin green, tip red, roll blue), with a ring and an
  arrow showing the way + turns the part. Pointing at a button shows only
  that axis, with the arrow for that button's direction; each arc is as long
  as its row's step. The arrows use the same rotation as the edit
  (`rotationArc` in `src/lib/edit.ts`). The pivot is where the part connects
  to its neighbours: the middle of the joints its connection points make with
  the parts touching it (the checker's L3 rule, `connectionPivot` in
  `src/lib/connect.ts`), so an arm on one stud turns about that stud. Not
  connected: the middle of its own connection points; no connection data: its
  center. The panel says which, and the pivot stays the same point on the
  part between turns. Connect: tap the
  part to connect to, at the spot where it should go. The app lines up a
  connection point of the moving part with one near the tap, using the LDCad
  Shadow library's connection data (fetched from its GitHub copy, plus the
  repo's `data/shadow-extra/` and `connections/` files) and the checker's own
  connection test (`snapsConnect`). Fits are ranked by connections made, then
  by nearness to the tap, and only those that pass the checker's L2 collision
  test against every other part are offered; **Other spot** steps through them.
  So only Rotate can leave a part clashing, and it says so. Only the tapped part moves:
  parts attached to it stay put. The connect code, connection data and
  collision test are a separate chunk, loaded the first time Connect is used.
  Every edit is one Undo step.
- **Color** (also on the card): the part's current color (swatch, name,
  LDraw number); **Match a part**, where the next tap on another part shows
  that part's color with **Apply** / **Cancel** (Esc leaves too); and every
  LDraw color (`data/ldraw-colors.json`), grouped solid / transparent /
  chrome and metallic / other, searchable by name or number. In each group
  the colors Rebrickable lists the part in come first, marked ✓; picking
  another applies it and shows the L4 warning it will raise. Scope **This
  one** or **All N <color> <part>**, as in Alternates. Before applying, it
  says when a line is in a submodel placed more than once ("changes all N
  uses of wheel.ldr") and when the line has color 16 (a fixed color breaks
  inheritance). Edge color 24 and direct colors (`0x2RRGGBB`) are shown
  and left as written. Produced colors come from `data/part-colors/`,
  built in CI from Rebrickable's dumps (no key in the app) and split in 32
  shards: the tool loads the one for the part (about 4 KB gzipped) and the
  color list (3 KB) on first use.
- **Save** makes one commit under the token owner's name for all unsaved
  changes: swaps, colors, rotations, connects and deletes, and loose approvals from the
  Check tab. There is one undo stack for all of them. `model.mpd` is changed
  in place (a deleted part's line removed; reload before editing again) and
  approvals are added to `build.yaml` `loose_ok:`, renumbered past any lines
  the same save removes. For a locked or imported model (a URL or a
  Studio/LDraw file in `sources:`) with line edits, the save makes a new draft
  folder `<slug>-v2` (next free number) with
  `sources:` pointing at the original (DECISIONS J2). Each line is re-found in
  `model.mpd` at the branch head and must still hold the same part, color
  and placement, or nothing is saved. Saving needs a token with Contents read
  and write; a read-only token gets a message saying so. Commit messages read
  like `alphy: swap 2x 3023 -> 3004 (white)`,
  `alphy: color 3023 white -> dark bluish grey ×4` or
  `alphy: delete 26604 (black); move and rotate 54200 (light bluish grey)`,
  and approvals go to that folder's `build.yaml`. Approvals alone on a locked
  model are refused.
- **Releases**: a page left open across a release keeps working, because the
  deploy keeps the hashed files of the last 15 releases on the site
  (`scripts/keep-releases.ts`). If a piece is missing all the same, the page
  saves the draft and reloads into the new version, unless something unsaved
  would be lost (`src/lib/update.ts`).
- **What opens** (J28): a model marked `draft` opens ready to build on, in its
  shared draft. Locked and `ready` models and imported sets open as they were
  saved. `?saved=1` (linked on a draft's 3D and Check tabs) shows a draft
  model's saved version, with its full check and Approve for loose groups. The
  draft's branch is made by the first edit, not by looking.
- **Shared draft** (or `#/repo/<slug>/view?draft=1`): one working
  copy of a model that you and Claude both edit. It lives on the branch
  `drafts/<slug>` of the builds repo and changes only that model's
  `model.mpd`. Your edits save about a second after you stop; the page asks
  GitHub for the branch every 3 s (unchanged answers don't count against the
  rate limit), so a change pushed there shows by itself, glowing green and cyan.
  Edits to different parts are combined part by part
  (`packages/core/src/merge.ts`); when both changed the same part, yours stays
  and a message names it. Edits not saved yet are kept on the device through a
  reload or a lost connection. **Undo** takes back only your own steps,
  and **Redo** brings them back, next to whatever Claude changed since (Ctrl+Z
  and Ctrl+Shift+Z or Ctrl+Y on a computer).
  Collisions and loose groups are counted in the bar by the checker's own L1
  to L3 code, run in a worker (`src/lib/live-check.ts`). **Save finished**
  makes one commit on the main branch, where the full check runs; **Discard
  draft** goes back to the saved version. Locked and imported models need a
  copy first. A model with no `model.mpd` yet offers **Start building**.
- **Add part** (in a shared draft; it sits with **Undo**, **Redo** and **Save finished**
  under the model on the 3D tab): search every official part by number or
  name, pick a color, tap. The part goes on the tapped part, or on the last
  one added, at the first spot its connections fit without a collision;
  it then has the same buttons as a part card. A spot that would clash is never
  offered, and when every spot is taken nothing is added. A part that has nothing to fit there stands beside the model.
- **Moving parts** (in a shared draft, on the 3D and Steps tabs; `src/ui/part-drag.ts`): tap a
  part, then drag it. It is drawn where it would land, and a see-through copy
  stays where it was. Over another part it goes to the nearest place where their
  connection points fit (`landings` in `src/lib/connect.ts`) and nothing
  clashes; over empty ground, beside the model on a half-stud grid. It never
  turns by itself: use Rotate first, or Connect. With no room it glows and goes
  back when let go; Escape or a second finger gives up. Dragging anywhere else
  turns the view. What Claude changes during a drag shows when it ends.
- **Several parts**: **Select** on the card, then tap parts to add or remove them
  (or Shift- or Ctrl-click). They move, copy, change color and delete together,
  as one step. **Copy** puts a copy at the nearest clear place, on top when it
  holds there (`src/lib/copy-spot.ts`), and selects it. On a computer: Ctrl+C and
  Ctrl+V, Ctrl+D to copy at once, Delete.
- **Submodels** (in a shared draft; `src/lib/submodels.ts`): select two or more
  parts, then **Make submodel** and name it. It goes into its own `0 FILE`,
  placed once where the parts were. In the draft a placed submodel is one piece:
  a tap on any of its parts selects all of it, to drag, copy, rotate, connect,
  **Rename** or **Ungroup**. **Open** shows it alone; a change there shows in
  every copy. A submodel nothing places any more goes with its last copy.
- **Steps** (in a shared draft): on the Steps tab, add a step, join two, move one
  earlier or later, and add parts to the shown step. A part's card says which
  step it is in; the arrows move it, and **New step** gives it one of its own. A
  step left empty that way goes. On the 3D tab new parts go into the last step.
- **Messages** (`src/ui/stage-log.ts`): what Claude changed, and what saving did,
  types itself out from the top of the view, behind the build (the canvas is
  see-through and the page paints the background), and fades after about 5 to
  10 s. **Save finished** asks there too, and a second tap on the button saves. A
  failed save stays in front until it is closed.
- **Pulses**: a clashing part glows white and magenta and a part Claude just
  added or changed glows green and cyan, so neither depends on the color of the
  brick. A pulse runs for 30 s, then stays as a steady glow; with reduced
  motion set on the device it is steady from the start.
- **3D view settings** (sliders on the 3D view; kept per device): edges
  (on / soft / off; soft to start), lighting (studio / soft / bright), background (theme /
  white / gray / gradient), color by (color / top-level submodel / step,
  with a legend), camera (perspective / orthographic), ground shadow (on to start: a soft
  contact shadow, redrawn only when the shown parts change), smooth shading,
  see-through opacity, fade strength, quality (auto / high / saver: saver
  renders at 1× and drops edges above 100k triangles). On desktop the panel
  floats over the view's corner (the model shifts left into the free space); on a phone it opens under the view, which
  stays pinned while the settings scroll.
- **Steps**: walk `0 STEP`s; new parts bright, earlier ones faded, later ones
  hidden; parts list per step; submodels placed in a step get a “Build it”
  button. The file picker shows any submodel on its own, with its own steps.
- **Parts**: whole-build list with a checkbox per row (remembered per model),
  BrickLink wanted-list XML (download or copy) and CSV of the checked rows.
  IDs and colors come from `data/part-map.json` when it exists at build time;
  otherwise they fall back to LDraw IDs and a built-in color table, and the
  rows say so. `~Moved to` alias parts are counted under their target.
- **Photos**: the images in the model's `refs/` folder (jpg, png, webp, gif,
  avif, heic), in the order `build.yaml` `sources:` lists them, then by name,
  labelled without the slug (`alphy-front.jpg` → “Front”). Tap one to see it
  full screen; ‹ › or arrow keys or a swipe for the next, tap the photo for full
  size (scroll around), Escape, × or a tap outside to close. Each image is
  fetched once per page. A folder with photos but no model yet shows them under
  its notes.
- **New model** (DECISIONS J12, J29), on the home page: a name, a description
  for Claude and tagged photos; only the name is needed. One commit makes
  `models/<slug>/` with a draft `build.yaml` (folder My builds, the description
  in `notes:`) and any photos in `refs/`, then the model opens. **Start
  building** opens an empty shared draft; **Build with Claude** opens a new
  Claude Code session on the builds repo with the task filled in, not sent;
  **Copy the task** is the fallback. With photos (any unlocked model; "Match to
  photos with Claude" once there is a model) the task points to
  `photo-build.md` in the builds repo, without them to `shared-draft.md`, which
  hold the steps. The app has no Claude key and starts nothing.
- **Ready, Lock and Unlock** (J29), on the 3D tab: draft to ready (saves the
  draft first; refused while it has blocking problems), ready to locked or back
  to draft, locked to ready. Each asks for a second tap and is one commit that
  changes one line of `build.yaml` (`src/lib/set-state.ts`).
- **Add photos** (DECISIONS J11a), on the Photos tab of an unlocked model: pick
  one or more JPEG, PNG or WebP photos and tag each front, side, top or other
  (guessed from the file name). It asks for three views, the original file
  rather than a screenshot, and a part of known size as a ruler, but saves
  whatever you have. Each photo is one commit through the GitHub contents API:
  `refs/front.jpg`, `side.jpg`, `top.jpg`, then `front-2.jpg`; “other” keeps
  its own name in lowercase with hyphens. Nothing is ever replaced, and the
  lock is read again before each photo. The tab notes the views still missing
  (“missing: side, top”), read from the words in the file names (left and
  right count as side). The check Action shrinks big ones afterwards.
- **Check**: `check.json` next to the model, per level (L1–L4, step, pool).
  Tap an issue to make its parts pulse and zoom to them (with some of
  their neighbours, so a single small part can be found). Issues carry part
  refs; an L1 “unresolved file” issue names only the file, so it shows the
  parts placed under that name, else the parts that use the missing file. A
  Studio-only or unresolved part's issue has **Alternates…**, which opens the
  picker on it directly, listing first the part the check used in its place
  (“checked as 2431.dat”) and the official number without `bl_` or the print,
  then 2–3 suggestions like it (DECISIONS J2).
- **Loose review** (DECISIONS J3), on the Check tab: a floating group that
  `check.json` gives a recommendation shows it (“Likely loose by design” or
  “Likely a mistake”) with the checker's reason and **Approve** / **Leave**.
  Approve is an unsaved change like any edit (the save bar lists it; Undo
  there or beside it takes it back); **Save** adds the group to `build.yaml`
  in the same commit as any other changes (read fresh at the branch head,
  retried if the branch moves; a locked model is not changed), in the builds
  repo's format
  (`templates/build.yaml` there):

  ```yaml
  loose_ok:
    - group: ["cargo:1593", "cargo:1595"]
      reason: "fish lying in the cargo hold"
      approved: 2026-12-13
  ```

  `group` is every part of the group as `"<file>:<line>"`, as `check.json`
  names them. The checker then reports the group as info. Leave keeps it as it
  is and is remembered on this device, with Undo. Fields read per floating
  issue: `recommendation` (`loose` / `mistake`, or `{verdict, reason}`) and
  `reason`; the group is `group` when the checker gives a list, else the
  issue's part refs. Built against a fixture (`test/loose.test.ts`) until the
  checker writes them.
- **Diff**: pick two commits of the model folder; parts are matched into
  unchanged, added (green), removed (red, see-through), moved (orange, solid at
  the new place and see-through at the old) and recolored (purple).
- **About**, folded at the bottom of Settings (`#/about` opens it): credits
  for LDraw (CC BY 4.0), the LDCad Shadow Library (CC BY-SA 4.0) and
  Rebrickable, and the LEGO Group trademark disclaimer.

## Header

The shared "Utility" banner of the apps on `jarretmorton.github.io`: the icon,
name and version are one button that reloads the app, so a new version arrives
without closing it. Then **Models** (a 1×1 brick, the start page) and
**Settings** (the gear, always last), as icons, with their names from 720px.
The current page is a soft pill with a bold label and `aria-current`.

The included model works without a token; with a builds repo connected it shows
only when Settings → **Show the included model** is on.

## Version

Every page shows `v<version>` in the header, beside the app name. About, at
the bottom of Settings, shows `v<version> · <commit> · <build date>`, and the
commit links to GitHub. `build-info.ts`
reads `version` from `app/package.json`, the commit from `GITHUB_SHA` (deploy
Action) or `git rev-parse HEAD` (local), and the date in UTC; `vite.config.ts`
injects them with `define`.

Bump `version` in `app/package.json` with every user-visible change merged
into main: patch for fixes, minor for new features. Then run
`npm install --package-lock-only` at the root so the lockfile's `app` entry
matches.

## Commands

```sh
npm run dev -w app        # dev server
npm test -w app           # unit tests (Vitest)
npm run build -w app      # type-check, then build to app/dist
npm run fixtures -w app   # pack real-part perf fixtures (needs network; see below)
npm run perf -w app       # open-time measurement on a phone viewport
npm run icons -w app      # regenerate the PNG icons from the Alphy geometry
```

`fixtures` writes `test-fixtures/packed/` (gitignored: LDraw library data is
never committed). In the cloud dev container run it as
`NODE_USE_ENV_PROXY=1 npm run fixtures -w app`. `perf` uses the Playwright
that is preinstalled in the dev container; it is not an app dependency.

## Measuring open time on the phone

Open a model, stay on the **3D** tab and read the “Opened in …” line. It
counts from the moment the model page opens to the first frame on screen.
Plan Section 11 target: ≤ 3 s.

## Layout

```
src/lib/       GitHub client, settings, colors, model loading, parts export, diff, check.json reader,
               part index and suggestions, part edits (swap, rotate, connect, delete) and
               saving, library geometry, connection data, collision test
src/viewer/    part geometry (core meshes + edge lines), instanced scene, renderer and controls
src/ui/        pages: models, settings, about, model (3D, steps, parts, check, diff)
src/source.ts  repo source (GitHub) and the included model
test/          unit tests
models/       the included model, Alphy (model.mpd and check.json)
test-fixtures/ hand-written models for the tests; packed/ is generated and gitignored
public/        icons (icon.svg is the master) and site.webmanifest
scripts/       make-fixtures.ts, perf.ts, make-icons.ts, screenshots.ts (README images)
```
