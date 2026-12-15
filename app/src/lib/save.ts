/**
 * Save line edits (swaps, rotations, moves, deletes) and loose approvals
 * (build.yaml loose_ok:, DECISIONS J3) to the builds repo as one commit under
 * the token owner's name. Everything is read fresh at the branch head: model.mpd (the swaps are
 * re-applied and verified there) and build.yaml (locked or imported models
 * are saved as a new draft folder instead, DECISIONS J2). If the branch moves
 * during the save, it starts over, up to three times.
 */
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import { applyEdits, editMessage, editSummary, nextVersionSlug, readSources, saveMode, versionBuildYaml, type LineEdit, type Swap } from './swap.ts';
import { readBuildYaml } from '../source.ts';
import { folderOf, readFoldersYaml } from './folders.ts';
import { addLooseOk, groupKey, looseMessage, readLooseOk, looseSummary, renumberGroup, type LooseApproval, type LooseOk } from './loose.ts';

export interface SaveResult {
  commit: string;
  /** Folder written: the model's own, or the new version's. */
  slug: string;
  mode: 'in-place' | 'new-version';
  /** model.mpd lines changed, and removed (line numbers in the original). */
  lines: number[];
  removed: number[];
  /** Loose groups added to build.yaml loose_ok: (ones already there are not counted). */
  loose: number;
  /** false when there was nothing to commit (every approval already in loose_ok:). */
  changed: boolean;
  message: string;
}

export interface SaveOptions {
  today?: string;
  attempts?: number;
  /** Floating groups approved as loose, saved to build.yaml loose_ok: in the same commit. */
  loose?: LooseApproval[];
  /** The commit message, in place of the one made from the changes. */
  message?: string;
}

/** Part swaps only (kept for callers that make nothing else). */
export function saveSwaps(client: GitHubClient, slug: string, swaps: Swap[], colorName: (code: number) => string, opts: SaveOptions = {}): Promise<SaveResult> {
  return saveEdits(client, slug, swaps.flatMap((s) => s.targets.map((t) => ({ target: t, part: s.to, matrix: t.matrix, deleted: false }))), colorName, opts);
}

const LOOSE_NOTE = 'Loose groups approved in the AlphaBrick app as loose by design (DECISIONS J3); added to build.yaml loose_ok:.';

export async function saveEdits(
  client: GitHubClient,
  slug: string,
  edits: LineEdit[],
  colorName: (code: number) => string,
  opts: SaveOptions = {},
): Promise<SaveResult> {
  const loose = opts.loose ?? [];
  if (!edits.length && !loose.length) throw new Error('Nothing to save.');
  const branch = await client.branch();
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  for (let attempt = 0; ; attempt++) {
    const head = await client.head(branch);
    const [model, yaml] = await Promise.all([edits.length ? client.file(`models/${slug}/model.mpd`, head) : null, client.file(`models/${slug}/build.yaml`, head)]);
    if (edits.length && !model) throw new Error(`models/${slug}/model.mpd is not on ${branch}, so there is nothing to change.`);
    const yamlDec = yaml ? decodeText(yaml.bytes) : null;
    const yamlText = yamlDec?.text ?? null;
    const build = yamlText ? readBuildYaml(yamlText) : {};
    // approvals alone only touch build.yaml, which an import may change; a locked model is never changed
    const mode = edits.length ? saveMode({ locked: build.locked, sources: yamlText ? readSources(yamlText) : [] }) : { mode: 'in-place' as const, reason: '' };
    if (!edits.length && build.locked) throw new Error(`models/${slug} is locked, so its build.yaml is not changed. Unlock it first (locked: false) to approve loose parts.`);
    const dec = model ? decodeText(model.bytes) : null;
    const edited = dec ? applyEdits(dec.text, edits) : { text: '', lines: [], removed: [] };
    // approvals name lines as check.json saw them: renumber past removed lines
    const entries = loose.map((a) => ({ ...a.entry, group: renumberGroup(a.entry.group, edited.removed) })).filter((e) => e.group.length);
    const withLoose = (y: string) => entries.reduce((acc, e) => addLooseOk(acc, e), y);
    const list = (n: number[], verb: string) => (n.length ? `line${n.length > 1 ? 's' : ''} ${n.join(', ')} ${verb}` : '');
    const where = `model.mpd ${[list(edited.lines, 'changed'), list(edited.removed, 'removed')].filter(Boolean).join(', ')}`;
    const parts = [edits.length ? editSummary(edits, colorName) : '', ...loose.map(looseSummary)].filter(Boolean);
    let target = slug;
    let files: { path: string; bytes: Uint8Array }[] = [];
    let message: string;
    let added = 0;
    if (mode.mode === 'in-place') {
      if (edits.length) files.push({ path: `models/${slug}/model.mpd`, bytes: encodeText(edited.text, dec!.encoding) });
      if (entries.length) {
        const before = yamlText ?? '';
        const next = withLoose(before);
        added = entries.filter((e) => readLooseOk(before).every((x) => groupKey(x.group) !== groupKey(e.group))).length;
        if (next !== before) files.push({ path: `models/${slug}/build.yaml`, bytes: encodeText(next, yamlDec?.encoding ?? 'utf-8') });
      }
      if (!files.length) return { commit: head, slug, mode: mode.mode, lines: [], removed: [], loose: 0, changed: false, message: opts.message ?? '' };
      message =
        !edits.length && loose.length === 1
          ? looseMessage(slug, loose[0].parts, loose[0].where, loose[0].entry.reason)
          : `${slug}: ${parts.join('; ')}\n\n${[edits.length ? `Saved from the AlphaBrick app (${where}).` : '', loose.length ? LOOSE_NOTE : ''].filter(Boolean).join(' ')}`;
    } else {
      const existing = ((await client.list('models', head)) ?? []).map((e) => e.name);
      // a locked original has no folder: line; folders.yaml lists it (DECISIONS J7b)
      const listed = yamlText && /^folder:/m.test(yamlText) ? null : await client.text('folders.yaml', head).then((t) => (t ? folderOf({ slug }, readFoldersYaml(t)) : null), () => null);
      target = nextVersionSlug(slug, existing);
      const summary = editSummary(edits, colorName);
      message = `${target}: new version of ${slug}; ${parts.join('; ')}\n\n${mode.reason}, so it was not changed. Saved from the AlphaBrick app (${where} of the original).${loose.length ? ` ${LOOSE_NOTE.replace('build.yaml', `${target}/build.yaml`)}` : ''}`;
      added = entries.length;
      files = [
        { path: `models/${target}/model.mpd`, bytes: encodeText(edited.text, dec!.encoding) },
        { path: `models/${target}/build.yaml`, bytes: encodeText(withLoose(versionBuildYaml(yamlText, slug, build.title, `Changes: ${summary}.`, today, listed)), 'utf-8') },
      ];
    }
    if (opts.message) message = opts.message;
    try {
      const commit = await client.commitFiles(branch, head, files, message);
      return { commit, slug: target, mode: mode.mode, lines: edited.lines, removed: edited.removed, loose: added, changed: true, message };
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < (opts.attempts ?? 3) - 1) continue;
      throw e;
    }
  }
}

export interface LooseSaveResult {
  commit: string;
  message: string;
  /** false when the group was already in loose_ok: (nothing committed). */
  changed: boolean;
}

/**
 * Approve one floating group (DECISIONS J3) on its own: build.yaml loose_ok:
 * gains it, through the same save as line edits. Locked models are not changed.
 */
export async function saveLooseOk(client: GitHubClient, slug: string, entry: LooseOk, message: string, opts: { attempts?: number } = {}): Promise<LooseSaveResult> {
  const r = await saveEdits(client, slug, [], () => '', { ...opts, loose: [{ entry, parts: [] }], message });
  return { commit: r.commit, message, changed: r.changed };
}
