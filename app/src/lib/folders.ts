/**
 * Folders and model management (DECISIONS J7). Folders are labels, not
 * directories: a model's build.yaml names its folder (`folder: My builds`),
 * and `folders.yaml` at the builds repo root lists the folders in order, each
 * with a one-line description. A locked model's build.yaml is never edited,
 * so folders.yaml places it by slug under the folder's `models:` instead.
 *
 * Moving a model is one commit to its build.yaml; deleting an unlocked model
 * is one commit removing its folder (J7a). A locked model can't be deleted,
 * and neither can a model another model names in `sources:` (its new
 * versions) while that copy exists; the builds check blocks both too.
 */

export interface Folder {
  name: string;
  /** One line, shown under the folder's name. */
  description: string;
  /** Slugs placed here by folders.yaml (locked models). */
  models: string[];
}

/** What the model list knows about each model (from its build.yaml). */
export interface FolderModel {
  slug: string;
  title?: string;
  locked?: boolean;
  folder?: string;
  sources?: string[];
}

export interface FolderGroup<M extends FolderModel = FolderModel> {
  /** null: the models in no folder. */
  name: string | null;
  description: string;
  models: M[];
}

/** The label for models in no folder. */
export const UNFILED = 'Unfiled';

const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2');

/**
 * folders.yaml as the builds repo writes it:
 *
 *   folders:
 *     - name: My builds
 *       description: Jarret's own models
 *     - name: Reference
 *       description: Locked OMR sets
 *       models: [omr-889-1-radar-truck, omr-8260-1-tractor]
 *
 * Plain or quoted one-line values; `models:` a one-line list. Anything else
 * is skipped. A folder named twice keeps its first entry.
 */
export function readFoldersYaml(text: string): Folder[] {
  const out: Folder[] = [];
  let cur: Folder | null = null;
  let inList = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '');
    if (!line.trim() || /^\s*#/.test(raw)) continue;
    if (/^\S/.test(line)) {
      inList = /^folders:\s*$/.test(line);
      cur = null;
      continue;
    }
    if (!inList) continue;
    const m = /^\s*(-\s+)?([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, dash, key, value] = m;
    if (dash) {
      cur = { name: '', description: '', models: [] };
      out.push(cur);
    }
    if (!cur) continue;
    if (key === 'name') cur.name = unquote(value);
    else if (key === 'description') cur.description = unquote(value);
    else if (key === 'models') {
      const v = value.trim();
      cur.models = v.startsWith('[') ? v.slice(1, v.lastIndexOf(']')).split(',').map(unquote).filter(Boolean) : [];
    }
  }
  const seen = new Set<string>();
  return out.filter((f) => f.name && !seen.has(f.name) && seen.add(f.name));
}

/** The folder a model is in: its build.yaml `folder:`, else the folders.yaml entry that lists it, else null. */
export function folderOf(m: FolderModel, folders: Folder[]): string | null {
  if (m.folder) return m.folder;
  return folders.find((f) => f.models.includes(m.slug))?.name ?? null;
}

/**
 * Models grouped by folder: folders.yaml's folders in its order (empty ones
 * too, so a model can be moved into them), then folders that build.yaml names
 * but folders.yaml doesn't list (no description), then the unfiled models.
 */
export function groupByFolder<M extends FolderModel>(models: M[], folders: Folder[]): FolderGroup<M>[] {
  const groups = new Map<string | null, FolderGroup<M>>();
  for (const f of folders) groups.set(f.name, { name: f.name, description: f.description, models: [] });
  const extra: FolderGroup<M>[] = [];
  let unfiled: FolderGroup<M> | null = null;
  for (const m of models) {
    const name = folderOf(m, folders);
    let g = groups.get(name);
    if (!g) {
      g = { name, description: name == null ? 'In no folder: give the model a folder: line in build.yaml, or move it here.' : '', models: [] };
      groups.set(name, g);
      if (name == null) unfiled = g;
      else extra.push(g);
    }
    g.models.push(m);
  }
  return [...folders.map((f) => groups.get(f.name)!), ...extra.sort((a, b) => a.name!.localeCompare(b.name!)), ...(unfiled ? [unfiled] : [])];
}

/** Every folder a model can be moved to: folders.yaml's, then any other named by a model. */
export function folderNames(models: FolderModel[], folders: Folder[]): string[] {
  return groupByFolder(models, folders)
    .map((g) => g.name)
    .filter((n): n is string => n != null);
}

/**
 * build.yaml with `folder:` set: the existing line replaced (its comment
 * kept), else a new line after `locked:` (or `status:`, `title:`, else at the
 * top), commented like the template. Everything else is left as it was.
 */
export function setFolder(yaml: string, folder: string): string {
  const value = /^[A-Za-z0-9][A-Za-z0-9 _.()&+-]*$/.test(folder) && !/\s$/.test(folder) ? folder : JSON.stringify(folder);
  const nl = /\r\n/.test(yaml) ? '\r\n' : '\n';
  const lines = yaml.split(/\r?\n/);
  const i = lines.findIndex((l) => /^folder:/.test(l));
  if (i >= 0) {
    const comment = /\s+(#.*)$/.exec(lines[i].replace(/^folder:\s*("[^"]*"|'[^']*')?/, ''))?.[1];
    lines[i] = comment ? pad(`folder: ${value}`, comment) : `folder: ${value}`;
    return lines.join(nl);
  }
  const after = ['locked', 'status', 'title'].map((k) => lines.findIndex((l) => l.startsWith(`${k}:`))).find((n) => n >= 0) ?? -1;
  lines.splice(after + 1, 0, pad(`folder: ${value}`, '# a folder in folders.yaml (DECISIONS J7b)'));
  return lines.join(nl);
}

/** `text` with a comment from column 24, as the builds repo's build.yaml files line them up. */
function pad(text: string, comment: string) {
  return `${text}${' '.repeat(Math.max(1, 23 - text.length))}${comment}`;
}

/** The model a `sources:` entry names (`models/<slug>`), else null. */
export function namedSource(entry: string): string | null {
  return /^(?:\.\/)?models\/([^/\s]+)\/?$/.exec(entry.trim())?.[1] ?? null;
}

/** Models whose `sources:` name this one: its new versions. */
export function sourcedBy(slug: string, models: FolderModel[]): string[] {
  return models
    .filter((m) => m.slug !== slug && (m.sources ?? []).some((s) => namedSource(s) === slug))
    .map((m) => m.slug)
    .sort();
}

/** Why a model can't be deleted (J7a), or null when it can. */
export function deleteBlock(m: FolderModel, models: FolderModel[]): string | null {
  if (m.locked)
    return `${m.slug} is locked, so it can't be deleted: locked models are frozen (the builds check blocks removing one). Jarret can unlock it first (locked: false in build.yaml).`;
  const users = sourcedBy(m.slug, models);
  if (users.length) {
    const list = users.join(', ');
    return `${m.slug} can't be deleted while ${list} ${users.length > 1 ? 'name' : 'names'} it in sources: (${users.length > 1 ? 'they are new versions' : 'a new version'} of it). Delete ${list} first.`;
  }
  return null;
}

/** Why a model can't be moved, or null. */
export function moveBlock(m: FolderModel, folders: Folder[]): string | null {
  if (!m.locked) return null;
  const where = folderOf(m, folders);
  return `${m.slug} is locked, so it can't be moved: a locked model's build.yaml is never changed. ${
    where ? `It is in ${where} because folders.yaml lists it there. ` : ''
  }To move it, list its slug under another folder's models: in folders.yaml, or unlock it first (locked: false).`;
}

export function moveMessage(slug: string, from: string | null, to: string): string {
  return `${slug}: move to folder ${to} (from ${from ?? UNFILED.toLowerCase()})\n\nMoved in the AlphaBrick app (DECISIONS J7b): build.yaml folder: ${to}.`;
}

export function deleteMessage(slug: string, title: string | undefined, files: number, parent: string): string {
  const name = title && title !== slug ? `${slug} (${title})` : slug;
  return `Delete model ${name}\n\nDeleted in the AlphaBrick app (DECISIONS J7a): models/${slug}/, ${files} file${files === 1 ? '' : 's'}. History keeps it: git checkout ${parent.slice(0, 7)} -- models/${slug} restores it.`;
}
