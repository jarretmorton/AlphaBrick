/**
 * Save part swaps to the builds repo as one commit under the token owner's
 * name. Everything is read fresh at the branch head: model.mpd (the swaps are
 * re-applied and verified there) and build.yaml (locked or imported models
 * are saved as a new draft folder instead, DECISIONS J2). If the branch moves
 * during the save, it starts over, up to three times.
 */
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import { applySwaps, nextVersionSlug, readSources, saveMode, swapMessage, versionBuildYaml, type Swap } from './swap.ts';
import { readBuildYaml } from '../source.ts';
import { addLooseOk, type LooseOk } from './loose.ts';

export interface SaveResult {
  commit: string;
  /** Folder written: the model's own, or the new version's. */
  slug: string;
  mode: 'in-place' | 'new-version';
  /** model.mpd lines changed. */
  lines: number[];
  message: string;
}

export async function saveSwaps(
  client: GitHubClient,
  slug: string,
  swaps: Swap[],
  colourName: (code: number) => string,
  opts: { today?: string; attempts?: number } = {},
): Promise<SaveResult> {
  if (!swaps.length) throw new Error('Nothing to save.');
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
    const edited = applySwaps(text, swaps);
    const where = `model.mpd line${edited.lines.length > 1 ? 's' : ''} ${edited.lines.join(', ')}`;
    let target = slug;
    let files: { path: string; bytes: Uint8Array }[];
    let message: string;
    if (mode.mode === 'in-place') {
      message = `${swapMessage(slug, swaps, colourName)}\n\nSaved from the AlphaBrick app (${where}).`;
      files = [{ path: `models/${slug}/model.mpd`, bytes: encodeText(edited.text, encoding) }];
    } else {
      const existing = ((await client.list('models', head)) ?? []).map((e) => e.name);
      target = nextVersionSlug(slug, existing);
      const summary = swapMessage(slug, swaps, colourName).replace(/^[^:]+: /, '');
      message = `${target}: new version of ${slug}; ${summary}\n\n${mode.reason}, so it was not changed. Saved from the AlphaBrick app (${where} of the original).`;
      files = [
        { path: `models/${target}/model.mpd`, bytes: encodeText(edited.text, encoding) },
        { path: `models/${target}/build.yaml`, bytes: encodeText(versionBuildYaml(yamlText, slug, build.title, `Changes: ${summary}.`, today), 'utf-8') },
      ];
    }
    try {
      const commit = await client.commitFiles(branch, head, files, message);
      return { commit, slug: target, mode: mode.mode, lines: edited.lines, message };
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
 * Approve a floating group (DECISIONS J3): add it to build.yaml `loose_ok:`
 * as one commit under the token owner's name, read fresh at the branch head
 * and retried if the branch moves. Locked models are not changed.
 */
export async function saveLooseOk(
  client: GitHubClient,
  slug: string,
  entry: LooseOk,
  message: string,
  opts: { attempts?: number } = {},
): Promise<LooseSaveResult> {
  const branch = await client.branch();
  for (let attempt = 0; ; attempt++) {
    const head = await client.head(branch);
    const path = `models/${slug}/build.yaml`;
    const yaml = await client.file(path, head);
    const { text, encoding } = yaml ? decodeText(yaml.bytes) : { text: '', encoding: 'utf-8' as const };
    if (yaml && readBuildYaml(text).locked) throw new Error(`models/${slug} is locked, so its build.yaml is not changed. Unlock it first (locked: false) to approve loose parts.`);
    const next = addLooseOk(text, entry);
    if (next === text) return { commit: head, message, changed: false };
    try {
      const commit = await client.commitFiles(branch, head, [{ path, bytes: encodeText(next, encoding) }], message);
      return { commit, message, changed: true };
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < (opts.attempts ?? 3) - 1) continue;
      throw e;
    }
  }
}
