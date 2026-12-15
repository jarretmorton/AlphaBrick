/**
 * Where models come from: the private builds repo (GitHub contents API) or
 * the demo fixtures bundled with the app (no token needed).
 */
import { GitHubClient, BrowserTextCache, type CommitInfo } from './lib/github.ts';
import { readFoldersYaml, type Folder } from './lib/folders.ts';
import { orderPhotos, type Photo } from './lib/photos.ts';
import type { AppSettings } from './lib/settings.ts';
import { readSources } from './lib/swap.ts';
import { readVerdictsYaml, type VerdictRecord } from './lib/verdicts.ts';

export interface ModelSummary {
  slug: string;
  title: string;
  status?: string;
  locked?: boolean;
  /** build.yaml `folder:` (DECISIONS J7b). */
  folder?: string;
  /** build.yaml `sources:`; a new version names its original as models/<slug>. */
  sources?: string[];
  /** Held-out batch (build.yaml `holdout:`). */
  holdout?: number;
}

export interface ModelSource {
  readonly kind: 'repo' | 'demo';
  /**
   * Text of packed.mpd (model plus its parts), or model.mpd if no packed file
   * exists yet, or kind 'none' with build.yaml when the folder has no model.
   */
  packed(slug: string): Promise<PackedResult>;
  /** check.json next to the model, parsed, or null. */
  check(slug: string): Promise<unknown | null>;
  /** build.yaml, read, or null when there is none (demo models have none). */
  build(slug: string): Promise<BuildInfo | null>;
  /** verdicts.yaml, the test record of a held-out or reference set (DECISIONS J9), or null. */
  verdicts(slug: string): Promise<VerdictRecord | null>;
  /** Commits that touched the model folder, newest first. */
  commits(slug: string): Promise<CommitInfo[]>;
  /** model.mpd and packed.mpd at a commit (either may be null). */
  at(slug: string, ref: string): Promise<{ model: string | null; packed: string | null }>;
  /** Images in the model's refs/ folder, in build.yaml `sources:` order. */
  photos(slug: string): Promise<Photo[]>;
  /** One photo's bytes. */
  photo(p: Photo): Promise<Blob>;
}

export class NotFoundError extends Error {}

export interface BuildInfo {
  title?: string;
  status?: string;
  locked?: boolean;
  notes?: string;
  folder?: string;
  holdout?: number;
}

/** A model folder's main file, or its build.yaml alone when no model.mpd exists yet. */
export type PackedResult = { kind: 'model'; text: string; file: 'packed.mpd' | 'model.mpd' } | { kind: 'none'; build: BuildInfo };

/** One top-level scalar from build.yaml: plain, quoted, or a | / > block. */
function yamlValue(text: string, key: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return undefined;
  const rest = lines[i].slice(key.length + 1).trim();
  const block = /^([>|])[+-]?\s*(#.*)?$/.exec(rest);
  if (block) {
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() === '') body.push('');
      else if (/^\s/.test(l)) body.push(l.trim());
      else break;
    }
    while (body.length && body[body.length - 1] === '') body.pop();
    if (block[1] === '|') return body.join('\n');
    // folded: lines join with spaces, blank lines become line breaks
    return body.reduce((acc, l) => (l === '' ? acc + '\n' : acc === '' || acc.endsWith('\n') ? acc + l : `${acc} ${l}`), '');
  }
  const q = /^(['"])(.*?)\1/.exec(rest);
  if (q) return q[2];
  return rest.replace(/\s+#.*$/, '').trim();
}

/** Minimal reader for the build.yaml keys the app shows (title, status, locked, notes, folder, holdout). */
export function readBuildYaml(text: string): BuildInfo {
  const out: BuildInfo = {};
  const title = yamlValue(text, 'title');
  const status = yamlValue(text, 'status');
  const locked = yamlValue(text, 'locked');
  const notes = yamlValue(text, 'notes');
  const folder = yamlValue(text, 'folder');
  const holdout = yamlValue(text, 'holdout');
  if (title) out.title = title;
  if (status) out.status = status;
  // YAML 1.1 spellings too; anything else (or a missing key) is unlocked
  if (locked != null && locked !== '') out.locked = /^(true|yes|on)$/i.test(locked);
  if (notes) out.notes = notes;
  if (folder) out.folder = folder;
  if (holdout && /^\d+$/.test(holdout)) out.holdout = Number(holdout);
  return out;
}

export class RepoSource implements ModelSource {
  readonly kind = 'repo' as const;
  readonly client: GitHubClient;
  constructor(settings: AppSettings, client?: GitHubClient) {
    this.client = client ?? new GitHubClient(settings, { cache: new BrowserTextCache() });
  }
  private yaml = new Map<string, Promise<string | null>>();
  /** build.yaml text, fetched once per page (the header and the no-model page both use it). */
  private yamlText(slug: string) {
    let p = this.yaml.get(slug);
    if (!p) {
      this.yaml.set(slug, (p = this.client.text(`models/${slug}/build.yaml`)));
      p.catch(() => this.yaml.delete(slug));
    }
    return p;
  }
  async list(): Promise<ModelSummary[]> {
    const entries = await this.client.list('models');
    if (!entries) return [];
    const dirs = entries.filter((e) => e.type === 'dir');
    return Promise.all(
      dirs.map(async (d) => {
        const y = await this.yamlText(d.name).catch(() => null);
        return { slug: d.name, title: d.name, ...(y ? { ...readBuildYaml(y), sources: readSources(y) } : {}) };
      }),
    );
  }
  /** folders.yaml at the repo root (DECISIONS J7b); empty when there is none. */
  async folders(): Promise<Folder[]> {
    const t = await this.client.text('folders.yaml');
    return t == null ? [] : readFoldersYaml(t);
  }
  /** build.yaml as text (part picks under `alternates:`, sources), or null. */
  buildText(slug: string): Promise<string | null> {
    return this.yamlText(slug);
  }
  async build(slug: string): Promise<BuildInfo | null> {
    const y = await this.yamlText(slug);
    return y == null ? null : readBuildYaml(y);
  }
  private verdictsP = new Map<string, Promise<VerdictRecord | null>>();
  /** verdicts.yaml, fetched once per page (the folder list and the Check tab both use it). */
  verdicts(slug: string): Promise<VerdictRecord | null> {
    let p = this.verdictsP.get(slug);
    if (!p) {
      this.verdictsP.set(slug, (p = this.client.text(`models/${slug}/verdicts.yaml`).then((t) => (t == null ? null : readVerdictsYaml(t)))));
      p.catch(() => this.verdictsP.delete(slug));
    }
    return p;
  }
  async packed(slug: string): Promise<PackedResult> {
    const packed = await this.client.text(`models/${slug}/packed.mpd`);
    if (packed != null) return { kind: 'model', text: packed, file: 'packed.mpd' };
    const model = await this.client.text(`models/${slug}/model.mpd`);
    if (model != null) return { kind: 'model', text: model, file: 'model.mpd' };
    const yaml = await this.yamlText(slug);
    if (yaml != null) return { kind: 'none', build: readBuildYaml(yaml) };
    throw new NotFoundError(`models/${slug} has no model.mpd, packed.mpd or build.yaml.`);
  }
  async check(slug: string) {
    const t = await this.client.text(`models/${slug}/check.json`);
    if (t == null) return null;
    try {
      return JSON.parse(t);
    } catch {
      return { error: 'check.json is not valid JSON' };
    }
  }
  commits(slug: string) {
    return this.client.commits(`models/${slug}`);
  }
  async photos(slug: string): Promise<Photo[]> {
    const [entries, yaml] = await Promise.all([this.client.list(`models/${slug}/refs`), this.yamlText(slug).catch(() => null)]);
    return orderPhotos(entries ?? [], yaml ? readSources(yaml) : []).map(({ name, path, size }) => ({ name, path, size }));
  }
  async photo(p: Photo): Promise<Blob> {
    const b = await this.client.blob(p.path);
    if (!b) throw new NotFoundError(`${p.path} is no longer in the repo. Reload to see the current photos.`);
    return b;
  }
  async at(slug: string, ref: string) {
    const [model, packed] = await Promise.all([
      this.client.text(`models/${slug}/model.mpd`, ref),
      this.client.text(`models/${slug}/packed.mpd`, ref),
    ]);
    return { model, packed };
  }
}

// Demo fixtures: hand-written ones are committed; packed ones with real LDraw
// parts exist only where `npm run fixtures` has been run (never committed).
const demoFiles = import.meta.glob('../test-fixtures/**/*.mpd', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const demoChecks = import.meta.glob('../test-fixtures/**/*.check.json', { import: 'default' }) as Record<string, () => Promise<unknown>>;

function demoKey(path: string) {
  return path.replace(/^.*test-fixtures\//, '').replace(/\.mpd$/, '').replace(/\//g, '~');
}

/** Versions of a demo model, for the diff: name-v2.mpd is a later version of name.mpd. */
function demoVersions(slug: string): string[] {
  const keys = Object.keys(demoFiles).map(demoKey);
  const base = slug.replace(/-v\d+$/, '');
  return keys.filter((k) => k === base || new RegExp(`^${base}-v\\d+$`).test(k)).sort();
}

/** Shown wherever bundled demo models appear: they carry box stand-ins, not LDraw parts. */
export const DEMO_NOTE = 'Demo: parts shown as boxes. Real parts appear for models in AlphaBrick-Builds.';

/**
 * The notice for a demo model, or null. Packed fixtures with real parts exist
 * only in local builds (`npm run fixtures`), never on the deployed site.
 */
export function demoNotice(slug: string): string | null {
  return slug.startsWith('packed~') ? null : DEMO_NOTE;
}

export class DemoSource implements ModelSource {
  readonly kind = 'demo' as const;
  static list(): ModelSummary[] {
    return Object.keys(demoFiles)
      .map(demoKey)
      .filter((k) => !/-v\d+$/.test(k))
      .sort()
      .map((slug) => ({ slug, title: slug.replace(/^packed~/, '').replace(/-/g, ' ') + (slug.startsWith('packed~') ? ' (real parts)' : ''), status: 'demo' }));
  }
  private async file(key: string) {
    const path = Object.keys(demoFiles).find((p) => demoKey(p) === key);
    if (!path) throw new NotFoundError(`No demo model “${key}”.`);
    return demoFiles[path]();
  }
  async packed(slug: string): Promise<PackedResult> {
    return { kind: 'model', text: await this.file(slug), file: 'packed.mpd' };
  }
  async check(slug: string) {
    const path = Object.keys(demoChecks).find((p) => p.replace(/^.*test-fixtures\//, '').replace(/\.check\.json$/, '').replace(/\//g, '~') === slug);
    return path ? demoChecks[path]() : null;
  }
  async build(): Promise<BuildInfo | null> {
    return null;
  }
  async verdicts(): Promise<VerdictRecord | null> {
    return null;
  }
  async commits(slug: string): Promise<CommitInfo[]> {
    return demoVersions(slug)
      .reverse()
      .map((k, i) => ({ sha: k, message: i === 0 ? `${k}: latest demo version` : `${k}: earlier demo version`, author: 'demo', date: '', bot: false }));
  }
  async at(_slug: string, ref: string) {
    const t = await this.file(ref);
    return { model: t, packed: t };
  }
  async photos(): Promise<Photo[]> {
    return [];
  }
  async photo(p: Photo): Promise<Blob> {
    throw new NotFoundError(`Demo models have no photos (${p.name}).`);
  }
}
