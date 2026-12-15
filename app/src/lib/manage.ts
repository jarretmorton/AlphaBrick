/**
 * Move a model to another folder, or delete it (DECISIONS J7), each as one
 * commit to the builds repo under the token owner's name. Everything is read
 * fresh at the branch head first, so the guards hold against what is on the
 * branch, not what the page loaded: a locked model is neither moved nor
 * deleted, and a model another model names in `sources:` is not deleted. If
 * the branch moves during the commit, it starts over, up to three times.
 */
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import { deleteBlock, deleteMessage, moveBlock, moveMessage, setFolder, type FolderModel } from './folders.ts';
import { readSources } from './swap.ts';
import { readBuildYaml } from '../source.ts';

export interface ManageResult {
  commit: string;
  message: string;
  /** false when nothing needed committing (already in that folder). */
  changed: boolean;
}

async function retrying<T>(attempts: number, run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < attempts - 1) continue;
      throw e;
    }
  }
}

/** Move a model to `folder`: its build.yaml `folder:` line, one commit. `from` names the folder it is shown in now. */
export async function moveModel(client: GitHubClient, slug: string, folder: string, opts: { from?: string | null; attempts?: number } = {}): Promise<ManageResult> {
  if (!folder.trim()) throw new Error('Pick a folder to move the model to.');
  const branch = await client.branch();
  return retrying(opts.attempts ?? 3, async () => {
    const head = await client.head(branch);
    const file = await client.file(`models/${slug}/build.yaml`, head);
    if (!file) throw new Error(`models/${slug}/build.yaml is not on ${branch}, so the model has no folder to change. Add a build.yaml first.`);
    const { text, encoding } = decodeText(file.bytes);
    const build = readBuildYaml(text);
    const block = moveBlock({ slug, locked: build.locked }, []);
    if (block) throw new Error(block);
    if (build.folder === folder) return { commit: head, message: '', changed: false };
    const message = moveMessage(slug, build.folder ?? opts.from ?? null, folder);
    const commit = await client.commitFiles(branch, head, [{ path: `models/${slug}/build.yaml`, bytes: encodeText(setFolder(text, folder), encoding) }], message);
    return { commit, message, changed: true };
  });
}

/**
 * Delete an unlocked model: one commit removing every file under
 * models/<slug>/ (model, build.yaml, photos, generated files). Refused, with
 * the reason, for a locked model and for one another model names in sources:.
 */
export async function deleteModel(client: GitHubClient, slug: string, opts: { attempts?: number } = {}): Promise<ManageResult & { files: number }> {
  const branch = await client.branch();
  return retrying(opts.attempts ?? 3, async () => {
    const head = await client.head(branch);
    const dirs = ((await client.list('models', head)) ?? []).filter((e) => e.type === 'dir').map((e) => e.name);
    if (!dirs.includes(slug)) throw new Error(`models/${slug} is not on ${branch}: it may already be deleted. Reload the list.`);
    const models: FolderModel[] = await Promise.all(
      dirs.map(async (d) => {
        const y = await client.text(`models/${d}/build.yaml`, head);
        const b = y ? readBuildYaml(y) : {};
        return { slug: d, title: b.title, locked: b.locked, sources: y ? readSources(y) : [] };
      }),
    );
    const target = models.find((m) => m.slug === slug)!;
    const block = deleteBlock(target, models);
    if (block) throw new Error(block);
    const files = await client.folderFiles(head, `models/${slug}`);
    if (!files.length) throw new Error(`models/${slug} has no files on ${branch}; nothing to delete.`);
    const message = deleteMessage(slug, target.title, files.length, head);
    const commit = await client.commitFiles(
      branch,
      head,
      files.map((path) => ({ path, bytes: null })),
      message,
    );
    return { commit, message, changed: true, files: files.length };
  });
}
