/**
 * Read-only GitHub contents API client for the private builds repo, using a
 * per-device fine-grained token (plan D16). Errors are classified so the UI
 * can say exactly what went wrong (plan risk R6).
 */

export type GitHubErrorKind = 'no-token' | 'unauthorized' | 'forbidden' | 'rate-limited' | 'not-found' | 'network' | 'other';

export class GitHubError extends Error {
  readonly kind: GitHubErrorKind;
  readonly status: number;
  constructor(kind: GitHubErrorKind, status: number, message: string) {
    super(message);
    this.name = 'GitHubError';
    this.kind = kind;
    this.status = status;
  }
}

export interface RepoSettings {
  /** owner/name */
  repo: string;
  token: string;
  /** Branch to read; empty means the repo's default branch. */
  branch?: string;
}

export interface ContentEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  sha: string;
  size: number;
}

export interface CommitInfo {
  sha: string;
  message: string;
  author: string;
  date: string;
  /** true for github-actions[bot] commits (generated files). */
  bot: boolean;
}

/** Text cache keyed by URL, storing the ETag for conditional requests. */
export interface TextCache {
  get(key: string): Promise<{ text: string; etag: string } | null>;
  put(key: string, text: string, etag: string): Promise<void>;
}

export class MemoryTextCache implements TextCache {
  readonly map = new Map<string, { text: string; etag: string }>();
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async put(key: string, text: string, etag: string) {
    this.map.set(key, { text, etag });
  }
}

/** Cache Storage backed cache (browser). Falls back to nothing if unavailable. */
export class BrowserTextCache implements TextCache {
  private name: string;
  constructor(name = 'alphabrick-files-v1') {
    this.name = name;
  }
  private async open(): Promise<Cache | null> {
    try {
      return typeof caches !== 'undefined' ? await caches.open(this.name) : null;
    } catch {
      return null;
    }
  }
  async get(key: string) {
    const c = await this.open();
    const r = await c?.match(key);
    if (!r) return null;
    return { text: await r.text(), etag: r.headers.get('x-etag') ?? '' };
  }
  async put(key: string, text: string, etag: string) {
    const c = await this.open();
    await c?.put(key, new Response(text, { headers: { 'x-etag': etag, 'content-type': 'text/plain' } }));
  }
  async clear() {
    if (typeof caches !== 'undefined') await caches.delete(this.name);
  }
}

export const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class GitHubClient {
  readonly settings: RepoSettings;
  readonly api: string;
  private fetchImpl: FetchLike;
  private cache: TextCache | null;
  /** Last rate-limit numbers seen. */
  rateLimit: { remaining: number; limit: number; reset: Date } | null = null;

  constructor(settings: RepoSettings, opts: { fetch?: FetchLike; cache?: TextCache | null; api?: string } = {}) {
    this.settings = settings;
    this.fetchImpl = opts.fetch ?? ((i, init) => fetch(i, init));
    this.cache = opts.cache ?? null;
    this.api = (opts.api ?? 'https://api.github.com').replace(/\/$/, '');
  }

  private repoUrl(suffix = ''): string {
    const [owner, name] = this.settings.repo.split('/');
    return `${this.api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${suffix}`;
  }

  contentsUrl(path: string, ref?: string): string {
    const p = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const r = ref ?? this.settings.branch;
    return this.repoUrl(`/contents/${p}`) + (r ? `?ref=${encodeURIComponent(r)}` : '');
  }

  private async request(url: string, accept: string, extra: Record<string, string> = {}): Promise<Response> {
    if (!this.settings.token) throw new GitHubError('no-token', 0, 'No token set. Open Settings and paste a read-only fine-grained token.');
    if (!REPO_RE.test(this.settings.repo))
      throw new GitHubError('not-found', 0, `“${this.settings.repo}” is not a repo name. Use owner/name, e.g. jarretmorton/AlphaBrick-Builds.`);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { Accept: accept, Authorization: `Bearer ${this.settings.token}`, ...extra },
        cache: 'no-cache',
      });
    } catch (e) {
      throw new GitHubError('network', 0, `Could not reach GitHub (${(e as Error).message}). Check the connection and try again.`);
    }
    this.noteRateLimit(res);
    return res;
  }

  private noteRateLimit(res: Response) {
    const rem = res.headers.get('x-ratelimit-remaining');
    const lim = res.headers.get('x-ratelimit-limit');
    const reset = res.headers.get('x-ratelimit-reset');
    if (rem != null && lim != null && reset != null)
      this.rateLimit = { remaining: Number(rem), limit: Number(lim), reset: new Date(Number(reset) * 1000) };
  }

  /** Turn a failed response into a GitHubError with a message a person can act on. */
  async toError(res: Response, what: string): Promise<GitHubError> {
    let detail = '';
    try {
      detail = ((await res.json()) as { message?: string }).message ?? '';
    } catch {
      /* not JSON */
    }
    const repo = this.settings.repo;
    if (res.status === 401)
      return new GitHubError(
        'unauthorized',
        401,
        `GitHub rejected the token (401): it has expired, been revoked or was pasted wrong. Make a new fine-grained token with read-only Contents on ${repo} and paste it in Settings.`,
      );
    if (res.status === 403 || res.status === 429) {
      if (res.headers.get('x-ratelimit-remaining') === '0' || res.status === 429) {
        const reset = res.headers.get('x-ratelimit-reset');
        const when = reset ? new Date(Number(reset) * 1000).toLocaleTimeString() : 'later';
        return new GitHubError('rate-limited', res.status, `GitHub rate limit reached. Try again after ${when}.`);
      }
      return new GitHubError(
        'forbidden',
        403,
        `The token cannot read ${what} (403${detail ? `: ${detail}` : ''}). Give it read-only “Contents” permission on ${repo}.`,
      );
    }
    if (res.status === 404)
      return new GitHubError(
        'not-found',
        404,
        `${what} was not found. Either it does not exist, or the token's repository access does not include ${repo} (GitHub answers 404 for private repos a token cannot see).`,
      );
    return new GitHubError('other', res.status, `GitHub returned ${res.status} for ${what}${detail ? `: ${detail}` : ''}.`);
  }

  /**
   * Repository metadata; the cheapest way to test a token. The response's
   * `permissions` block describes the user's role on the repo, not a
   * fine-grained token's scopes, so it is deliberately not returned.
   */
  async repoInfo(): Promise<{ fullName: string; private: boolean; defaultBranch: string }> {
    const res = await this.request(this.repoUrl(), 'application/vnd.github+json');
    if (!res.ok) throw await this.toError(res, `the repo ${this.settings.repo}`);
    const j = (await res.json()) as { full_name: string; private: boolean; default_branch: string };
    return { fullName: j.full_name, private: j.private, defaultBranch: j.default_branch };
  }

  /** Directory listing. Returns null if the directory does not exist. */
  async list(path: string, ref?: string): Promise<ContentEntry[] | null> {
    const res = await this.request(this.contentsUrl(path, ref), 'application/vnd.github+json');
    if (res.status === 404) return null;
    if (!res.ok) throw await this.toError(res, path);
    const j = await res.json();
    if (!Array.isArray(j)) return null;
    return (j as ContentEntry[]).map(({ name, path, type, sha, size }) => ({ name, path, type, sha, size }));
  }

  /**
   * Raw text of a file. Returns null if the file does not exist (404).
   * With a cache, sends If-None-Match and reuses the cached text on 304.
   */
  async text(path: string, ref?: string): Promise<string | null> {
    const url = this.contentsUrl(path, ref);
    const key = `${url}#${this.settings.repo}`;
    const hit = this.cache ? await this.cache.get(key).catch(() => null) : null;
    const res = await this.request(url, 'application/vnd.github.raw+json', hit?.etag ? { 'If-None-Match': hit.etag } : {});
    if (res.status === 304 && hit) return hit.text;
    if (res.status === 404) return null;
    if (!res.ok) throw await this.toError(res, path);
    const text = await res.text();
    const etag = res.headers.get('etag');
    if (this.cache && etag) await this.cache.put(key, text, etag).catch(() => {});
    return text;
  }

  /** Commits touching a path, newest first. */
  async commits(path: string, opts: { perPage?: number; ref?: string } = {}): Promise<CommitInfo[]> {
    const q = new URLSearchParams({ path, per_page: String(opts.perPage ?? 30) });
    const ref = opts.ref ?? this.settings.branch;
    if (ref) q.set('sha', ref);
    const res = await this.request(this.repoUrl(`/commits?${q}`), 'application/vnd.github+json');
    if (!res.ok) throw await this.toError(res, `the history of ${path}`);
    const j = (await res.json()) as {
      sha: string;
      commit: { message: string; author?: { name?: string; date?: string } };
      author?: { login?: string; type?: string } | null;
    }[];
    return j.map((c) => {
      const login = c.author?.login ?? '';
      const name = c.commit.author?.name ?? login;
      return {
        sha: c.sha,
        message: c.commit.message,
        author: name,
        date: c.commit.author?.date ?? '',
        bot: c.author?.type === 'Bot' || /\[bot\]$/.test(login) || /\[bot\]$/.test(name),
      };
    });
  }
}
