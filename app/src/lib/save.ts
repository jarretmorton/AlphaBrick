/**
 * Save line edits (swaps, turns, moves, deletes) to the builds repo as one commit under the token owner's
 * name. Everything is read fresh at the branch head: model.mpd (the swaps are
 * re-applied and verified there) and build.yaml (locked or imported models
 * are saved as a new draft folder instead, DECISIONS J2). If the branch moves
 * during the save, it starts over, up to three times.
 */
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import { applyEdits, editMessage, editSummary, nextVersionSlug, readSources, saveMode, versionBuildYaml, type LineEdit, type Swap } from './swap.ts';
import { readBuildYaml } from '../source.ts';

export interface SaveResult {
  commit: string;
  /** Folder written: the model's own, or the new version's. */
  slug: string;
  mode: 'in-place' | 'new-version';
  /** model.mpd lines changed, and removed (line numbers in the original). */
  lines: number[];
  removed: number[];
  message: string;
}

/** Part swaps only (kept for callers that make nothing else). */
export function saveSwaps(client: GitHubClient, slug: string, swaps: Swap[], colourName: (code: number) => string, opts: { today?: string; attempts?: number } = {}): Promise<SaveResult> {
  return saveEdits(client, slug, swaps.flatMap((s) => s.targets.map((t) => ({ target: t, part: s.to, matrix: t.matrix, deleted: false }))), colourName, opts);
}

export async function saveEdits(
  client: GitHubClient,
  slug: string,
  edits: LineEdit[],
  colourName: (code: number) => string,
  opts: { today?: string; attempts?: number } = {},
): Promise<SaveResult> {
  if (!edits.length) throw new Error('Nothing to save.');
  const branch = await client.branch();
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  for (let attempt = 0; ; attempt++) {
    const head = await client.head(branch);
    const [model, yaml] = await Promise.all([client.file(`models/${slug}/model.mpd`, head), client.file(`models/${slug}/build.yaml`, head)]);
    if (!model) throw new Error(`models/${slug}/model.mpd is not on ${branch}, so there is nothing to change.`);
    const { text, encoding } = decodeText(model.bytes);
    const yamlText = yaml ? decodeText(yaml.bytes).text : null;
    const build = yamlText ? readBuildYaml(yamlText) : {};
    const mode = saveMode({ locked: build.locked, sources: yamlText ? readSources(yamlText) : [] });
    const edited = applyEdits(text, edits);
    const list = (n: number[], verb: string) => (n.length ? `line${n.length > 1 ? 's' : ''} ${n.join(', ')} ${verb}` : '');
    const where = `model.mpd ${[list(edited.lines, 'changed'), list(edited.removed, 'removed')].filter(Boolean).join(', ')}`;
    let target = slug;
    let files: { path: string; bytes: Uint8Array }[];
    let message: string;
    if (mode.mode === 'in-place') {
      message = `${editMessage(slug, edits, colourName)}\n\nSaved from the AlphaBrick app (${where}).`;
      files = [{ path: `models/${slug}/model.mpd`, bytes: encodeText(edited.text, encoding) }];
    } else {
      const existing = ((await client.list('models', head)) ?? []).map((e) => e.name);
      target = nextVersionSlug(slug, existing);
      const summary = editSummary(edits, colourName);
      message = `${target}: new version of ${slug}; ${summary}\n\n${mode.reason}, so it was not changed. Saved from the AlphaBrick app (${where} of the original).`;
      files = [
        { path: `models/${target}/model.mpd`, bytes: encodeText(edited.text, encoding) },
        { path: `models/${target}/build.yaml`, bytes: encodeText(versionBuildYaml(yamlText, slug, build.title, `Changes: ${summary}.`, today), 'utf-8') },
      ];
    }
    try {
      const commit = await client.commitFiles(branch, head, files, message);
      return { commit, slug: target, mode: mode.mode, lines: edited.lines, removed: edited.removed, message };
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < (opts.attempts ?? 3) - 1) continue;
      throw e;
    }
  }
}
