/**
 * A new model (DECISIONS J12, J29): one commit with a draft build.yaml, which
 * holds the description, and any photos in refs/. The model itself is then built by a Claude session
 * the app links to, following photo-build.md or
 * shared-draft.md in the builds repo; the app holds
 * no Claude key and starts nothing by itself.
 */
import type { TaggedPhoto } from './add-photos.ts';
import { GitHubError, type GitHubClient } from './github.ts';
import { missingNote, photoFileName } from './photos.ts';

export const NEW_MODEL_FOLDER = 'My builds';

/** "Santa's sled!" → "santas-sled", numbered when taken: "santas-sled-2". */
export function modelSlug(title: string, taken: Iterable<string>): string {
  const base =
    title.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'model';
  const used = new Set([...taken].map((s) => s.toLowerCase()));
  let slug = base;
  for (let k = 2; used.has(slug); k++) slug = `${base}-${k}`;
  return slug;
}

export function newBuildYaml(title: string, about: string, photos: string[], date: string): string {
  // no quotes or backslashes, so every reader of build.yaml sees the same title
  const plain = title.replace(/["\\\s]+/g, ' ').trim();
  const missing = photos.length ? missingNote(photos) : '';
  const notes = [`${photos.length ? 'Photos added from' : 'Started in'} the app on ${date}; not built yet.`, missing && `Views ${missing}.`, ...about.split(/\r?\n/).map((l) => l.trim())].filter(Boolean);
  return [
    `title: "${plain}"`,
    'status: draft          # draft | ready',
    'locked: false          # true: Claude may not edit',
    `folder: ${NEW_MODEL_FOLDER}`,
    'pool: []',
    `sources: [${photos.map((n) => `"refs/${n}"`).join(', ')}]`,
    'notes: |',
    ...notes.map((l) => `  ${l}`),
    '',
  ].join('\n');
}

export async function createModel(client: GitHubClient, o: { title: string; about: string; photos: TaggedPhoto[]; date?: string }): Promise<string> {
  if (!o.title.trim()) throw new Error('Give the model a name first.');
  const names: string[] = [];
  for (const p of o.photos) names.push(photoFileName(p.tag, p.file, names));
  const bytes = await Promise.all(o.photos.map(async (p) => new Uint8Array(await p.file.arrayBuffer())));
  const branch = await client.branch();
  for (let attempt = 0; ; attempt++) {
    const head = await client.head(branch);
    const slug = modelSlug(o.title, ((await client.list('models', head)) ?? []).map((e) => e.name));
    const yaml = newBuildYaml(o.title, o.about, names, o.date ?? new Date().toISOString().slice(0, 10));
    try {
      await client.commitFiles(
        branch,
        head,
        [{ path: `models/${slug}/build.yaml`, bytes: new TextEncoder().encode(yaml) }, ...names.map((n, i) => ({ path: `models/${slug}/refs/${n}`, bytes: bytes[i] }))],
        `${slug}: new draft${names.length ? ` with ${names.length} photo${names.length === 1 ? '' : 's'}, to build from` : ''}\n\nAdded from the AlphaBrick app.`,
      );
      return slug;
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < 2) continue;
      throw e;
    }
  }
}

/** The task for Claude. The steps themselves live in the builds repo, so they can change without an app release. */
export function buildTask(slug: string, hasModel: boolean, photos = true): string {
  if (!photos) return `Build models/${slug} from the description in its build.yaml notes. Work in its shared draft so I can watch and build along. Follow shared-draft.md, "Starting from a description".`;
  return hasModel
    ? `Match models/${slug} to the photos in its refs/ folder. Follow photo-build.md. Show me the parts list and wait for my OK before you change the model.`
    : `Build models/${slug} from the photos in its refs/ folder. Follow photo-build.md. Show me the parts list and wait for my OK before you build.`;
}

/** Opens a new Claude Code session on the builds repo with the task filled in, not sent. */
export function claudeLink(repo: string, task: string): string {
  return `https://claude.ai/code/new?q=${encodeURIComponent(task)}&repo=${encodeURIComponent(repo)}`;
}
