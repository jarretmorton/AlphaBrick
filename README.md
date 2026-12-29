# AlphaBrick

<img width="120" height="120" alt="AlphaBrick icon: Alphy, a small white brick robot with round eyes, a fin and both clip hands raised, on a green baseplate" src="app/public/icon-512.png"/>

**AI assisted Lego building**

**[Open AlphaBrick →](https://jarretmorton.github.io/AlphaBrick/)** It runs in your browser. Alphy, the mascot, opens without any setup. Your own models open from a private GitHub repo, with a token kept on your device.

AlphaBrick is a personal CAD toolkit for brick-compatible models: builds that an AI can work on, and a checker that keeps it honest. Builds live as LDraw files in a private GitHub repo. An AI agent or a person edits them directly and commits to `main`, and every push runs `brick check`. The check asks whether the parts exist, whether any of them collide, whether they all hold together, and whether the parts could be bought. The viewer shows the model, its build steps, its parts list and its check results on a phone or a desktop, and can make small edits itself.

<img src="docs/screenshots/desktop.png" width="720" alt="The 1621-1 Lunar MPV Vehicle in the desktop viewer: the model in 3D on the left, and part, step and submodel counts on the right">

## Features

- **3D viewer**: orbit, pinch-zoom and pan, and tap a part for its number, color, step and source line. **Full screen** fills the screen with the model, with step controls on the Steps tab. It renders only when something changes, so it's light on a phone battery.
- **Build steps**: walk through the `0 STEP`s, with new parts bright, earlier ones faded and later ones hidden. A submodel placed in a step gets its own **Build it**.
- **Parts lists and ordering**: tick off the parts you already have, then export the rest as a BrickLink wanted list (XML) or as CSV.
- **Check results**: see the result per level, from file errors to collisions to parts that aren't attached. Tap an issue to highlight its parts in red and zoom to them.
- **Loose parts review**: some parts are loose by design, like treasure in a chest. A few small items lying free (food, tools, animals) only warn. For the rest, the checker recommends which floating groups look deliberate and which look like mistakes. **Approve** records a group in `build.yaml`, and from then on it reports as info, not as a failure.
- **Part edits**: swap a part for an alternate, recolor it, rotate it, connect it to another part using the LDCad Shadow Library's connection data, or delete it. **Save** commits every change at once. An imported or locked model is never overwritten: the save makes a new version, `<slug>-v2`.
- **Reference photos**: the photos a model was built from appear beside it, full screen with swipe. **New model** on the front page makes a draft from a name, a description and any photos, and **Build with Claude** opens a Claude Code session with the task filled in. **Add photos** saves more from the phone, each tagged front, side, top or other, and the tab notes which views are still missing.
- **Photo match**: `brick fit-camera` works out where a photo was taken from, and `brick compare` scores the model against it (outline overlap per color, edge distance) and draws photo, render and blend side by side, listing the spots that differ most. `brick measure` reads real sizes off a photo before any part is chosen.
- **Diff**: compare two commits of a model, with parts marked added, removed, moved or recolored.
- **Test record**: each held-out and reference set shows its score history in its folder, from the official run to the latest check ("119 → 3, all model errors"). On the Check tab each issue carries its verdict (model error, open, known limit…) and a note from the set's `verdicts.yaml`, and the failures fixed since are listed below.
- **Folders**: the model list is grouped into folders (My builds, Reference, Evals, Held-out), each with a one-line description. **Move to folder…** and **Delete model…** (unlocked models only; you type the model's name to confirm) are on each model.
- **Model states**: each model is Draft, Ready (it must pass the blocking checks) or Locked (nothing may change it), shown on every model in the list.
- **Light and dark themes**: Light, Dark or System, chosen per device in Settings.

| Models | 3D | Steps | Parts |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/models.png" width="200" alt="Model list grouped into folders, with Reference open: each model with its Locked state, whether its check passes, and its score history"> | <img src="docs/screenshots/view.png" width="200" alt="3D tab: the Lunar MPV Vehicle with its part, step and submodel counts and how long it took to open"> | <img src="docs/screenshots/steps.png" width="200" alt="Steps tab: Alphy part-built, with the parts of the current step bright and earlier ones faded"> | <img src="docs/screenshots/parts.png" width="200" alt="Parts tab: every part with a checkbox, and BrickLink XML and CSV export buttons"> |
| **Check** | **Photos** | **Alphy** | **Dark theme** |
| <img src="docs/screenshots/check.png" width="200" alt="Check tab for an imported Studio model: the overall result, then each issue by level, with Alternates for parts named only in Studio"> | <img src="docs/screenshots/photos.png" width="200" alt="Photos tab: Alphy in 3D above the photos of the real build he was modelled from"> | <img src="docs/screenshots/alphy.png" width="200" alt="Alphy, the mascot, in 3D"> | <img src="docs/screenshots/view-dark.png" width="200" alt="3D tab in the dark theme"> |

<sub>The screenshots show models from the author's builds repo: the 1621-1 Lunar MPV Vehicle from the LDraw Official Model Repository, and Alphy, the mascot, modelled from photos of the real build.</sub>

## How it works

There are two repos:

| Repo | Holds |
|------|-------|
| **AlphaBrick** (this one, public) | The LDraw parser, the checker, the `brick` CLI and the viewer |
| **A builds repo** (private, yours) | One folder per model: `model.mpd`, `build.yaml` (title, state, notes, sources), reference photos in `refs/`, plus custom parts and printer settings |

1. **Edit.** An agent or a person changes `models/<slug>/model.mpd` and runs `brick check` before committing. The builds repo's `CLAUDE.md` holds the rules agents follow.
2. **Check.** On every push, an Action in the builds repo runs the checker pinned to a version of this repo. It writes `check.json`, a packed copy of the model with every part inline (`packed.mpd`), and four renders.
3. **View.** The viewer reads those files through the GitHub API and saves edits back as ordinary commits.

### What the checker judges

| Level | Checks | Effect |
|---|---|---|
| L1 File | Parses; every part and color exists; rotations are proper; no duplicates | Blocks |
| L2 Collisions | Part meshes don't intersect, allowing a small tolerance | Blocks |
| L3 Connectivity | Each model and submodel is one connected body; floating parts are listed | Blocks |
| L4 Real-world | The part and color combination was actually produced; building from a set's parts doesn't go over its inventory | Warns |
| Steps | L2 and L3 hold at every step of the build | Warns |
| L5 Visual | The render compared with the source photo, from the photo's own camera: outline overlap and edge distance | Advisory |
| L6 Physical | Built in real bricks, and logged | Logged |

Connections come from the [LDCad Shadow Library](https://github.com/RolandMelkert/LDCadShadowLibrary), plus overrides in [`data/shadow-extra/`](data/shadow-extra/) and [`connections/`](connections/) for parts it lacks (such as the SPIKE Prime hub, motors and sensors).

**Where it stands:** the checker is tuned on four sets from the LDraw Official Model Repository, and all four pass with no blocking issues. It doesn't yet pass sets it hasn't been tuned on. Each held-out run is recorded once and left unchanged, and the failures are sorted into causes in [`tests/calibration/triage.md`](tests/calibration/triage.md).

## Getting started

Open the viewer and open Alphy, the model that comes with it. To use your own builds:

1. **Create a private repository** for your models, laid out as `models/<slug>/model.mpd` plus `build.yaml`.
2. **Create a fine-grained personal access token** (GitHub → Settings → Developer settings). Give it access to that one repository only, with **Contents: Read and write**, and an expiry date. A read-only token works too, but it can only view.
3. **Open Settings** in the viewer, and under **GitHub sync** enter the repository, the token and a name for the device, then press **Save** and **Test connection**. Each device gets its own token, and its name goes on the commits it makes.

GitHub doesn't let a web page read a token's expiry, so you type the expiry date into Settings, and the app warns you 7 days before it runs out.

## Add to your Home Screen

- **iPhone or iPad (Safari):** Share → **Add to Home Screen**
- **Android (Chrome or Edge):** ⋮ → **Add to Home screen**, or **Install app**

It needs an internet connection, even when installed.

## Data and backup

The viewer has no server and no account. Your token and settings stay in that browser's local storage, and requests go straight from your browser to the GitHub API. Part geometry and connection data come from public GitHub copies of the LDraw library and the LDCad Shadow Library. The part pictures in the Alternates picker come from Rebrickable.

Your models are in your GitHub repo, which keeps every version, so there is no separate backup.

## Local development

```bash
npm install
npm test                          # parser, checker and CLI tests
npm run typecheck
npm run brick -- check <model>    # the CLI from source: check, render, measure, fit-camera, compare, pack, find, pool, parts, diff
npm run dev -w app                # viewer dev server
npm test -w app                   # viewer tests
npm run build -w app              # type-check, then build to app/dist
```

More detail: [the viewer](app/README.md), [the CLI](packages/cli/README.md) and [the `check.json` format](packages/check/CHECK-JSON.md).

### Icons

The icon is Alphy, the mascot, on a green baseplate: head, torso and raised clip hands, moved up so the bottom-right corner, where Android adds the browser's badge, stays clear. `app/public/icon.svg` is the master, square like every copy of it; `favicon.svg`, for the browser tab and the header, drops the studs, which turn to noise at small sizes. Android home screens use `icon-maskable-*.png`, the only icons in the manifest: the same picture at two-thirds size on a baseplate that runs to the edges, because Android shows only the middle two-thirds of a web app's icon (without it, Alphy came out zoomed 1.5×). To regenerate the PNGs, run `npm run icons -w app`.

### Screenshots

To retake the screenshots above from a local checkout of the builds repo, run `node app/scripts/screenshots.ts --builds <path>`. The script answers the viewer's GitHub API calls from the checkout, so it needs no token.

## Deploy to GitHub Pages

The viewer is live at <https://jarretmorton.github.io/AlphaBrick/>. It has a build step, so it deploys through GitHub Actions.

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main`. [The workflow](.github/workflows/deploy.yml) runs the tests, builds, and publishes `app/dist/`. If any test fails, nothing deploys.

## Credits

- [LDraw](https://www.ldraw.org): the parts library and file format, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). “LDraw” is a trademark of the Estate of James Jessiman.
- [LDCad Shadow Library](https://github.com/RolandMelkert/LDCadShadowLibrary) by Roland Melkert and contributors: connection data, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The overrides in `data/shadow-extra/` and `connections/` use the same licence.
- [Rebrickable](https://rebrickable.com): part and color cross-references, set inventories and part pictures.
- [three.js](https://threejs.org) (MIT) for 3D rendering.

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize or endorse this project. AlphaBrick is an independent, brick-compatible project.

## License

MIT. See [LICENSE](LICENSE).
