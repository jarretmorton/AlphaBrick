# Rules for AI agents in AlphaBrick

This is the public app repo: the checker, the `brick` CLI and the viewer.
Models live in the private AlphaBrick-Builds repo, which has its own rules.

1. Pull before starting; never force-push.
2. Open work and decisions for both repos are kept in AlphaBrick-Builds:
   `STATUS.md` (what's open) and `DECISIONS.md` (what Jarret decided).
   J numbers in this repo's code and docs, such as "DECISIONS J7b", refer to
   that file.
3. Read `STATUS.md` before you start, and update it on that repo's `main`
   before you finish, even if your work here is on a branch. Its `CLAUDE.md`,
   rule 7, says how. If you can't reach that repo, end with the update as text
   for Jarret to paste.
4. Run `npm test` and `npm run typecheck` before pushing (and
   `npm test -w app` for viewer changes). A push to `main` deploys the app.
5. This repo is public. Don't copy anything here from `STATUS.md`,
   `DECISIONS.md` or a private model unless Jarret asks.
6. This app follows the app style guide (`2026-12-25-app-style-guide.md` in the private `notes` repo), shared by
   HarkenJot, DinnerCart, RockID, Addonaut, AtomiTron and AlphaBrick. Before changing anything people can see, read
   the part it touches. Before asking for a look or a merge, do its section "Before Jarret looks": run the style
   check, compare with the sibling apps, look for the same fault in all six, and say what only a real device can show.
