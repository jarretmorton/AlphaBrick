/**
 * GitHub client for the private builds repo, using a per-device
 * fine-grained token (plan D16). Reads go through the contents API; saves
 * (part swaps) are single commits through the Git Data API, which needs a
 * token with Contents read and write (D16 amended). Errors are classified so
 * the UI can say exactly what went wrong (plan risk R6).
 */

export type GitHubErrorKind =
  | 'no-token'
  | 'unauthorized'
  | 'forbidden'
  | 'read-only'
  | 'conflict'
  | 'rate-limited'
  | 'not-found'
  | 'network'
  | 'other';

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
  /** This device's name, added to each commit message the app writes. */
  device?: string;
}

/** The last line of a commit the app writes, saying which device made it. */
const DEVICE_LINE = /^Device: (.+)$/m;

/** The device named in a commit message, or null (older commits, and Claude's, name none). */
export function deviceOf(message: string): string | null {
  return DEVICE_LINE.exec(message)?.[1].trim() || null;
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

/** "owner/name" from what was typed or pasted: that, or the repo's github.com address. Null when it's neither. */
export function parseRepoInput(raw: string): string | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(raw.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** How long GitHub gets to start answering; longer when the request carries a file. */
const ANSWER_MS = 30_000;
const UPLOAD_MS = 120_000;
/** Then how long the rest of the answer gets to arrive: photos and packed models can be large. */
const DOWNLOAD_MS = 120_000;
/** Statuses that never carry a body. */
const NO_BODY = [204, 205, 304];

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class GitHubClient {
  readonly settings: RepoSettings;
  readonly api: string;
  private fetchImpl: FetchLike;
  private cache: TextCache | null;
  private timeoutMs?: number;
  /** Last rate-limit numbers seen. */
  rateLimit: { remaining: number; limit: number; reset: Date } | null = null;

  constructor(settings: RepoSettings, opts: { fetch?: FetchLike; cache?: TextCache | null; api?: string; /** For tests: replaces every time limit. */ timeoutMs?: number } = {}) {
    this.settings = settings;
    this.fetchImpl = opts.fetch ?? ((i, init) => fetch(i, init));
    this.cache = opts.cache ?? null;
    this.timeoutMs = opts.timeoutMs;
    this.api = (opts.api ?? 'https://api.github.com').replace(/\/$/, '');
  }

  private repoUrl(suffix = ''): string {
    const [owner, name] = this.settings.repo.split('/');
    return `${this.api}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${suffix}`;
  }

  /** A commit message with this device's name as its last line, when it has one. */
  private signed(message: string): string {
    const device = (this.settings.device ?? '').replace(/\s+/g, ' ').trim();
    return device ? `${message}\n\nDevice: ${device}` : message;
  }

  contentsUrl(path: string, ref?: string): string {
    const p = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    const r = ref ?? this.settings.branch;
    return this.repoUrl(`/contents/${p}`) + (r ? `?ref=${encodeURIComponent(r)}` : '');
  }

  private async request(url: string, accept: string, extra: Record<string, string> = {}, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    if (!this.settings.token) throw new GitHubError('no-token', 0, 'No token set. Open Settings and paste a fine-grained token with Contents read and write on the builds repo.');
    if (!REPO_RE.test(this.settings.repo))
      throw new GitHubError('not-found', 0, `“${this.settings.repo}” is not a repo name. Use owner/name, e.g. jarretmorton/AlphaBrick-Builds.`);
    const ctrl = new AbortController();
    let timer = setTimeout(() => ctrl.abort(), this.timeoutMs ?? (init.body != null ? UPLOAD_MS : ANSWER_MS));
    let res: Response;
    try {
      const answer = await this.fetchImpl(url, {
        headers: { Accept: accept, Authorization: `Bearer ${this.settings.token}`, ...(init.body != null ? { 'Content-Type': 'application/json' } : {}), ...extra },
        cache: 'no-cache',
        ...(init.method ? { method: init.method } : {}),
        ...(init.body != null ? { body: JSON.stringify(init.body) } : {}),
        signal: ctrl.signal,
      });
      // Read the whole answer here, so one that stops partway runs out of time too.
      clearTimeout(timer);
      timer = setTimeout(() => ctrl.abort(), this.timeoutMs ?? DOWNLOAD_MS);
      const { status, statusText, headers } = answer;
      const bytes = await answer.arrayBuffer();
      // A browser's 304 (file unchanged) has an empty body stream, but a Response made with any body can't have that status.
      res = new Response(NO_BODY.includes(status) ? null : bytes, { status, statusText, headers });
    } catch (e) {
      if (ctrl.signal.aborted)
        throw new GitHubError(
          'network',
          0,
          `GitHub didn’t answer in time. ${init.method && init.method !== 'GET' ? 'The change may still have gone through, so check before trying again.' : 'Check the connection and try again.'}`,
        );
      throw new GitHubError('network', 0, `Could not reach GitHub (${(e as Error).message}). Check the connection and try again.`);
    } finally {
      clearTimeout(timer);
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
        `GitHub rejected the token (401): it has expired, been revoked or was pasted wrong. Make a new fine-grained token with Contents read and write on ${repo} only and paste it in Settings.`,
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
        `The token cannot read ${what} (403${detail ? `: ${detail}` : ''}). Give it “Contents: Read and write” on ${repo}.`,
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

  /** Raw bytes of a file (images in refs/), or null if it does not exist. */
  async blob(path: string, ref?: string): Promise<Blob | null> {
    const res = await this.request(this.contentsUrl(path, ref), 'application/vnd.github.raw+json');
    if (res.status === 404) return null;
    if (!res.ok) throw await this.toError(res, path);
    return res.blob();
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

  // ---- writes ---------------------------------------------------------------

  private async json<T>(path: string, what: string, init: { method?: string; body?: unknown } = {}, write = false): Promise<T> {
    const res = await this.request(this.repoUrl(path), 'application/vnd.github+json', {}, init);
    if (!res.ok) throw write ? await this.toWriteError(res, what) : await this.toError(res, what);
    return (await res.json()) as T;
  }

  /** A failed write: read-only tokens and moved branches get their own kinds. */
  async toWriteError(res: Response, what: string): Promise<GitHubError> {
    const repo = this.settings.repo;
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') !== '0')
      return new GitHubError(
        'read-only',
        403,
        `This token is read-only: it can show models but not save ${what}. To save from the app, make a fine-grained token with Contents read and write on ${repo} and paste it in Settings.`,
      );
    if (res.status === 409 || res.status === 422)
      return new GitHubError('conflict', res.status, `The branch moved while saving ${what} (someone else pushed). Try again.`);
    return this.toError(res, what);
  }

  /**
   * Adds one new file through the contents API, as its own commit. Never
   * replaces a file: GitHub refuses a path that exists (kind 'conflict').
   */
  async createFile(branch: string, path: string, bytes: Uint8Array, message: string): Promise<string> {
    const j = await this.json<{ commit: { sha: string } }>(
      `/contents/${path.split('/').map(encodeURIComponent).join('/')}`,
      path,
      { method: 'PUT', body: { message: this.signed(message), content: toBase64(bytes), branch } },
      true,
    );
    return j.commit.sha;
  }

  /** The branch commits go to: the configured one, else the repo's default. */
  async branch(): Promise<string> {
    return this.settings.branch || (await this.repoInfo()).defaultBranch;
  }

  /** Head commit of a branch. */
  async head(branch: string): Promise<string> {
    const j = await this.json<{ object: { sha: string } }>(`/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, `the branch ${branch}`);
    return j.object.sha;
  }

  private static refPath(branch: string): string {
    return branch.split('/').map(encodeURIComponent).join('/');
  }

  /** Entity tags of the branch heads polled so far: GitHub answers 304 for an unchanged one, which costs no rate limit. */
  private headTags = new Map<string, { etag: string; sha: string | null }>();

  /** Head commit of a branch, or null when there is no such branch. Cheap to call often. */
  async pollHead(branch: string): Promise<string | null> {
    const hit = this.headTags.get(branch);
    if (hit?.sha === null) return this.pollMissing(branch, hit.etag);
    const res = await this.request(this.repoUrl(`/git/ref/heads/${GitHubClient.refPath(branch)}`), 'application/vnd.github+json', hit ? { 'If-None-Match': hit.etag } : {});
    if (res.status === 304 && hit) return hit.sha;
    if (res.status === 404) {
      this.headTags.set(branch, { etag: '', sha: null });
      return null;
    }
    if (!res.ok) throw await this.toError(res, `the branch ${branch}`);
    const sha = ((await res.json()) as { object: { sha: string } }).object.sha;
    const etag = res.headers.get('etag');
    if (etag) this.headTags.set(branch, { etag, sha });
    return sha;
  }

  /** Watch for a branch that is not there yet: a 404 costs a request each time, an unchanged list of matching branches does not. */
  private async pollMissing(branch: string, etag: string): Promise<string | null> {
    const res = await this.request(this.repoUrl(`/git/matching-refs/heads/${GitHubClient.refPath(branch)}`), 'application/vnd.github+json', etag ? { 'If-None-Match': etag } : {});
    if (res.status === 304) return null;
    if (!res.ok) throw await this.toError(res, `the branch ${branch}`);
    const ref = ((await res.json()) as { ref: string; object: { sha: string } }[]).find((r) => r.ref === `refs/heads/${branch}`);
    if (ref) this.headTags.delete(branch);
    else this.headTags.set(branch, { etag: res.headers.get('etag') ?? '', sha: null });
    return ref?.object.sha ?? null;
  }

  /** Make a branch at a commit. False when it already exists. */
  async createBranch(branch: string, commit: string): Promise<boolean> {
    const res = await this.request(this.repoUrl('/git/refs'), 'application/vnd.github+json', {}, { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: commit } });
    if (res.status === 422) return false;
    if (!res.ok) throw await this.toWriteError(res, `the branch ${branch}`);
    return true;
  }

  /** Newest commit both have in common. */
  async mergeBase(a: string, b: string): Promise<string> {
    // page 2 leaves out the file list, which can be large
    const j = await this.json<{ merge_base_commit: { sha: string } }>(`/compare/${encodeURIComponent(a)}...${encodeURIComponent(b)}?per_page=1&page=2`, 'the draft history');
    return j.merge_base_commit.sha;
  }

  /** A commit's message. */
  async commitMessage(sha: string): Promise<string> {
    return (await this.json<{ message: string }>(`/git/commits/${sha}`, `commit ${sha.slice(0, 7)}`)).message;
  }

  /**
   * Create or replace one file as its own commit, in a single request. `sha`
   * is the blob being replaced (null: a new file); kind 'conflict' when the
   * file is no longer that one, and nothing is changed.
   */
  async putFile(branch: string, path: string, bytes: Uint8Array, message: string, sha: string | null): Promise<{ commit: string; blob: string }> {
    const j = await this.json<{ commit: { sha: string }; content: { sha: string } }>(
      `/contents/${path.split('/').map(encodeURIComponent).join('/')}`,
      path,
      { method: 'PUT', body: { message: this.signed(message), content: toBase64(bytes), branch, ...(sha ? { sha } : {}) } },
      true,
    );
    return { commit: j.commit.sha, blob: j.content.sha };
  }

  /**
   * Bring `branch` (at `head`) up to `main`: a merge commit holding main's
   * files, with `files` on top. Fails with kind 'conflict' if the branch moved.
   */
  async mergeCommit(branch: string, head: string, main: string, files: { path: string; bytes: Uint8Array }[], message: string): Promise<string> {
    return this.commitFiles(branch, main, files, message, [head, main]);
  }

  /** A file's bytes and blob sha at a commit, or null if it does not exist. Works past the contents API's 1 MB limit. */
  async file(path: string, ref: string): Promise<{ sha: string; bytes: Uint8Array } | null> {
    const res = await this.request(this.contentsUrl(path, ref), 'application/vnd.github+json');
    if (res.status === 404) return null;
    if (!res.ok) throw await this.toError(res, path);
    const j = (await res.json()) as { type?: string; sha: string; content?: string; encoding?: string };
    if (Array.isArray(j) || j.type !== 'file') return null;
    let b64 = j.encoding === 'base64' ? j.content ?? '' : '';
    if (!b64) b64 = (await this.json<{ content: string }>(`/git/blobs/${j.sha}`, path)).content;
    return { sha: j.sha, bytes: fromBase64(b64) };
  }

  /**
   * Every file under a folder at a commit (paths from the repo root), walking
   * the Git trees down to it. Empty when the folder does not exist.
   */
  async folderFiles(commit: string, folder: string): Promise<string[]> {
    const segs = folder.split('/').filter(Boolean);
    let sha = (await this.json<{ tree: { sha: string } }>(`/git/commits/${commit}`, 'the head commit')).tree.sha;
    for (const s of segs) {
      const t = await this.json<{ tree: { path: string; type: string; sha: string }[] }>(`/git/trees/${sha}`, folder);
      const next = t.tree.find((e) => e.path === s && e.type === 'tree');
      if (!next) return [];
      sha = next.sha;
    }
    const all = await this.json<{ tree: { path: string; type: string }[]; truncated?: boolean }>(`/git/trees/${sha}?recursive=1`, folder);
    if (all.truncated) throw new GitHubError('other', 200, `${folder} holds too many files for GitHub to list in one go, so it was not changed.`);
    return all.tree.filter((e) => e.type === 'blob').map((e) => `${segs.join('/')}/${e.path}`);
  }

  /**
   * One commit on `branch` with the given files created or replaced, or
   * removed (`bytes: null`), on top of `parent`. Fails with kind 'conflict'
   * if the branch is no longer at `parent`; nothing is changed then. `parents`
   * replaces the new commit's parents (a merge); its files still start from `parent`.
   */
  async commitFiles(branch: string, parent: string, files: { path: string; bytes: Uint8Array | null }[], message: string, parents = [parent]): Promise<string> {
    const what = files.length > 3 ? `${files.length} files (${files.slice(0, 2).map((f) => f.path).join(', ')}, …)` : files.map((f) => f.path).join(', ');
    const base = await this.json<{ tree: { sha: string } }>(`/git/commits/${parent}`, 'the head commit');
    const blobs = await Promise.all(
      files.map((f) => (f.bytes ? this.json<{ sha: string }>('/git/blobs', what, { method: 'POST', body: { content: toBase64(f.bytes), encoding: 'base64' } }, true) : null)),
    );
    const tree = !files.length ? base.tree : await this.json<{ sha: string }>(
      '/git/trees',
      what,
      { method: 'POST', body: { base_tree: base.tree.sha, tree: files.map((f, i) => ({ path: f.path, mode: '100644', type: 'blob', sha: blobs[i]?.sha ?? null })) } },
      true,
    );
    const commit = await this.json<{ sha: string }>('/git/commits', what, { method: 'POST', body: { message: this.signed(message), tree: tree.sha, parents } }, true);
    await this.json(`/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, what, { method: 'PATCH', body: { sha: commit.sha, force: false } }, true);
    return commit.sha;
  }
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Text of a file's bytes: UTF-8 when valid, else Latin-1 (older LDraw files), so it can be written back unchanged. */
export function decodeText(bytes: Uint8Array): { text: string; encoding: 'utf-8' | 'latin1' } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    // byte for byte (TextDecoder's 'latin1' is windows-1252, which would not round-trip)
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { text, encoding: 'latin1' };
  }
}

export function encodeText(text: string, encoding: 'utf-8' | 'latin1'): Uint8Array {
  if (encoding === 'utf-8') return new TextEncoder().encode(text);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}
