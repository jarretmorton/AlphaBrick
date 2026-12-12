/**
 * Where models come from: the private builds repo (GitHub contents API) or
 * the demo fixtures bundled with the app (no token needed).
 */
import { GitHubClient, BrowserTextCache, type CommitInfo } from './lib/github.ts';
import type { AppSettings } from './lib/settings.ts';

export interface ModelSummary {
  slug: string;
  title: string;
  status?: string;
  locked?: boolean;
}

export interface ModelSource {
  readonly kind: 'repo' | 'demo';
  /** Text of packed.mpd (model plus its parts), or model.mpd if no packed file exists yet. */
  packed(slug: string): Promise<{ text: string; file: 'packed.mpd' | 'model.mpd' }>;
  /** check.json next to the model, parsed, or null. */
  check(slug: string): Promise<unknown | null>;
  /** Commits that touched the model folder, newest first. */
  commits(slug: string): Promise<CommitInfo[]>;
  /** model.mpd and packed.mpd at a commit (either may be null). */
  at(slug: string, ref: string): Promise<{ model: string | null; packed: string | null }>;
}

export class NotFoundError extends Error {}

/** Minimal reader for the few build.yaml keys shown in the list. */
export function readBuildYaml(text: string): { title?: string; status?: string; locked?: boolean } {
  const get = (k: string) => {
    const m = new RegExp(`^${k}:\\s*(.*?)\\s*(#.*)?$`, 'm').exec(text);
    if (!m) return undefined;
    return m[1].replace(/^(['"])(.*)\1$/, '$2');
  };
  const locked = get('locked');
  return { title: get('title') || undefined, status: get('status') || undefined, locked: locked == null ? undefined : locked === 'true' };
}

export class RepoSource implements ModelSource {
  readonly kind = 'repo' as const;
  readonly client: GitHubClient;
  constructor(settings: AppSettings, client?: GitHubClient) {
    this.client = client ?? new GitHubClient(settings, { cache: new BrowserTextCache() });
  }
  async list(): Promise<ModelSummary[]> {
    const entries = await this.client.list('models');
    if (!entries) return [];
    const dirs = entries.filter((e) => e.type === 'dir');
    return Promise.all(
      dirs.map(async (d) => {
        const y = await this.client.text(`models/${d.name}/build.yaml`).catch(() => null);
        return { slug: d.name, title: d.name, ...(y ? readBuildYaml(y) : {}) };
      }),
    );
  }
  async packed(slug: string) {
    const packed = await this.client.text(`models/${slug}/packed.mpd`);
    if (packed != null) return { text: packed, file: 'packed.mpd' as const };
    const model = await this.client.text(`models/${slug}/model.mpd`);
    if (model != null) return { text: model, file: 'model.mpd' as const };
    throw new NotFoundError(`models/${slug} has neither packed.mpd nor model.mpd.`);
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
  async packed(slug: string) {
    return { text: await this.file(slug), file: 'packed.mpd' as const };
  }
  async check(slug: string) {
    const path = Object.keys(demoChecks).find((p) => p.replace(/^.*test-fixtures\//, '').replace(/\.check\.json$/, '').replace(/\//g, '~') === slug);
    return path ? demoChecks[path]() : null;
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
}
