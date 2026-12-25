/**
 * The shared draft: one working copy of a model that Jarret edits in the app
 * and Claude edits with `brick draft`, on the branch drafts/<slug> of the
 * builds repo. Edits save by themselves, one commit each; the branch head is
 * polled every few seconds (an unchanged head costs no rate limit). Drafts
 * have their own branch so saving one never starts the full check and never
 * touches main; finish() writes the model to main as one commit, and the
 * check runs then.
 *
 * Changes to different parts are combined (core mergeModels). When both sides
 * changed the same part, this device's version stays and the page is told.
 * Every unsaved edit is also kept in local storage, so closing the page or
 * losing the connection loses nothing.
 */
import { mergeModels, type MergeConflict } from '@alphabrick/core';
import { readBuildYaml } from '../source.ts';
import { emptyModel } from './draft-edit.ts';
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import type { KV } from './settings.ts';
import { modelState } from './state.ts';
import { isImported, readSources } from './swap.ts';

export const POLL_MS = 3000;
/** Wait this long after an edit, so a burst of edits is one commit. */
export const SAVE_MS = 1200;
const RETRY_MS = [2000, 5000, 10_000, 30_000];

/** In every commit the app makes, so another device's edits are not taken for Claude's. */
export const APP_MARK = 'Saved from the AlphaBrick app.';
export const draftBranch = (slug: string) => `drafts/${slug}`;

/** Why a model has no shared draft, or null when it can have one. */
export function draftBlocked(yaml: string | null): string | null {
  if (!yaml) return null;
  if (readBuildYaml(yaml).locked) return 'This model is locked.';
  if (isImported({ sources: readSources(yaml) })) return 'This model was imported, and imported files are never overwritten.';
  return null;
}

/** Whether a model opens ready to build on: marked draft, and allowed a shared draft (J27). */
export function opensAsDraft(yaml: string | null): boolean {
  return !!yaml && modelState(readBuildYaml(yaml)) === 'draft' && !draftBlocked(yaml);
}

type State = 'saved' | 'unsaved' | 'saving' | 'offline' | 'stopped';
export interface DraftStatus {
  state: State;
  /** Why saving is held up (offline, stopped). */
  error?: Error;
}

export interface RemoteChange {
  /** The draft before and after taking it in. */
  before: string;
  after: string;
  conflicts: MergeConflict[];
  by: 'claude' | 'app';
  message: string;
}

interface Synced {
  commit: string;
  blob: string | null;
  text: string;
}

export interface DraftHooks {
  status(s: DraftStatus): void;
  /** Load what the text needs (part geometry) before it is shown. */
  prepare(text: string): Promise<void>;
  /** The draft changed under the page. Called with no await between the merge and this. */
  remote(c: RemoteChange): void;
}

export interface DraftOptions {
  client: GitHubClient;
  slug: string;
  store: KV;
  /** What a save changed, for its commit message. */
  summary?: (before: string, after: string) => string;
  /** Fail with NoModelError instead of starting an empty model. */
  existing?: boolean;
  /** Branch holding the draft (tests against another branch). */
  branch?: string;
}

/** The model has no model.mpd, saved or in a draft. */
export class NoModelError extends Error {}

export class DraftSession {
  readonly client: GitHubClient;
  readonly slug: string;
  readonly branch: string;
  readonly path: string;
  /** The draft as this page has it. */
  text = '';
  hooks: DraftHooks = { status: () => {}, prepare: async () => {}, remote: () => {} };
  status: DraftStatus = { state: 'saved' };
  private synced: Synced = { commit: '', blob: null, text: '' };
  private encoding: 'utf-8' | 'latin1' = 'utf-8';
  private store: KV;
  private summary: (before: string, after: string) => string;
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private chain: Promise<unknown> = Promise.resolve();
  private failures = 0;
  /** No branch yet: it is made by the first save, so looking at a model leaves nothing behind. */
  private unborn = false;
  private existing: boolean;
  private running = false;
  private visible = true;

  private constructor(o: DraftOptions) {
    this.client = o.client;
    this.slug = o.slug;
    this.store = o.store;
    this.summary = o.summary ?? (() => '');
    this.existing = !!o.existing;
    this.branch = o.branch ?? draftBranch(o.slug);
    this.path = `models/${o.slug}/model.mpd`;
  }

  get dirty(): boolean {
    return this.text !== this.synced.text;
  }

  /** Open the model's draft, starting one from main when there is none. */
  static async open(o: DraftOptions): Promise<DraftSession> {
    const s = new DraftSession(o);
    for (let attempt = 0; ; attempt++) {
      try {
        await s.load();
        return s;
      } catch (e) {
        if (e instanceof GitHubError && e.kind === 'conflict' && attempt < 3) continue;
        throw e;
      }
    }
  }

  private async load() {
    const c = this.client;
    const main = await c.head(await c.branch());
    const yamlFile = await c.file(`models/${this.slug}/build.yaml`, main);
    const yaml = yamlFile ? decodeText(yamlFile.bytes).text : null;
    const blocked = draftBlocked(yaml);
    if (blocked) throw new Error(`${blocked} It cannot have a shared draft; make a changed copy first.`);
    const head = await c.pollHead(this.branch);
    this.unborn = !head;
    let file = await this.read(head ?? main);
    if (file && head) {
      // main may have moved on since the draft began: take that in, the draft's own version winning
      const base = await c.mergeBase(main, head);
      if (base !== main) {
        const [was, now] = await Promise.all([this.read(base), this.read(main)]);
        if (now && now.blob !== was?.blob) {
          const m = mergeModels(was?.text ?? '', file.text, now.text, 'mine');
          const commit = await c.mergeCommit(this.branch, head, main, [{ path: this.path, bytes: encodeText(m.text, this.encoding) }], `draft(${this.slug}): take in the changes on main\n\n${APP_MARK}`);
          file = (await this.read(commit))!;
        }
      }
    } else if (!file) {
      if (this.existing) throw new NoModelError(`models/${this.slug} has no model.mpd yet.`);
      await this.bear(main);
      const text = emptyModel(this.slug, (yaml && readBuildYaml(yaml).title) || this.slug);
      const r = await c.putFile(this.branch, this.path, encodeText(text, 'utf-8'), `draft(${this.slug}): start an empty model\n\n${APP_MARK}`, null);
      file = { commit: r.commit, blob: r.blob, text };
    }
    this.synced = file;
    this.text = file.text;
    this.restore();
  }

  /** Make the branch, unless someone else just did (then the next write or poll finds what they have). */
  private async bear(commit: string) {
    if (!this.unborn) return;
    await this.client.createBranch(this.branch, commit);
    this.unborn = false;
  }

  private async read(commit: string): Promise<Synced | null> {
    const f = await this.client.file(this.path, commit);
    if (!f) return null;
    const d = decodeText(f.bytes);
    this.encoding = d.encoding;
    return { commit, blob: f.sha, text: d.text };
  }

  // ---- unsaved edits kept on this device ------------------------------------

  private get key() {
    return `alphabrick.draft.${this.client.settings.repo}.${this.branch}`;
  }

  private journal() {
    try {
      if (this.dirty) this.store.setItem(this.key, JSON.stringify({ base: this.synced.text, text: this.text }));
      else this.store.removeItem(this.key);
    } catch {
      /* storage full or off: the page still warns before it closes */
    }
  }

  /** Put back edits an earlier page could not save. */
  private restore() {
    let j = null as { base?: unknown; text?: unknown } | null;
    try {
      j = JSON.parse(this.store.getItem(this.key) ?? 'null');
    } catch {
      /* unreadable: nothing to restore */
    }
    if (typeof j?.base === 'string' && typeof j.text === 'string') this.text = mergeModels(j.base, j.text, this.synced.text, 'mine').text;
  }

  // ---- saving ---------------------------------------------------------------

  /** Take over the page's new text; it saves by itself shortly after. */
  edit(text: string) {
    this.text = text;
    this.journal();
    if (!this.dirty) {
      clearTimeout(this.saveTimer);
      if (this.status.state !== 'stopped') this.set({ state: 'saved' });
      return;
    }
    if (this.status.state === 'saved') this.set({ state: 'unsaved' });
    this.saveSoon(SAVE_MS);
  }

  private saveSoon(ms: number) {
    if (!this.running || this.status.state === 'stopped') return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save().catch(() => {}), ms);
  }

  private set(s: DraftStatus) {
    this.status = s;
    this.hooks.status(s);
  }

  /** One request at a time: a poll and a save must not cross. */
  private locked<T>(f: () => Promise<T>): Promise<T> {
    const p = this.chain.then(f, f);
    this.chain = p.catch(() => {});
    return p;
  }

  /** Save now. Rejects when it could not (the edits stay on this device and are tried again). */
  save(): Promise<void> {
    clearTimeout(this.saveTimer);
    return this.locked(async () => {
      try {
        for (let attempt = 0; this.dirty; attempt++) {
          this.set({ state: 'saving' });
          const text = this.text;
          const what = this.summary(this.synced.text, text) || 'edit the model';
          try {
            await this.bear(this.synced.commit);
            const r = await this.client.putFile(this.branch, this.path, encodeText(text, this.encoding), `draft(${this.slug}): ${what}\n\n${APP_MARK}`, this.synced.blob);
            this.synced = { commit: r.commit, blob: r.blob, text };
          } catch (e) {
            if (!(e instanceof GitHubError) || e.kind !== 'conflict' || attempt >= 6) throw e;
            if (attempt) await new Promise((r) => setTimeout(r, 300 * attempt));
            await this.pull();
          }
        }
        this.ok();
      } catch (e) {
        this.fail(e as Error);
        throw e;
      }
    });
  }

  private ok() {
    this.failures = 0;
    this.journal();
    this.set({ state: this.dirty ? 'unsaved' : 'saved' });
  }

  private fail(e: Error) {
    this.journal();
    const again = !(e instanceof GitHubError) || ['network', 'rate-limited', 'conflict', 'other'].includes(e.kind);
    this.set({ state: again ? 'offline' : 'stopped', error: e });
    if (!again) return;
    const reset = e instanceof GitHubError && e.kind === 'rate-limited' ? this.client.rateLimit : null;
    const wait = reset?.remaining === 0 ? Math.max(1000, reset.reset.getTime() - Date.now() + 1000) : RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
    this.failures++;
    if (this.dirty) this.saveSoon(wait);
    this.pollSoon(wait);
  }

  // ---- the other side's edits -------------------------------------------------

  /** Read the branch and take in what is new. */
  private async pull(): Promise<void> {
    const head = await this.client.pollHead(this.branch);
    if (!head && this.unborn) return;
    if (!head) throw new GitHubError('not-found', 404, `The draft branch ${this.branch} is gone. Your edits are kept on this device; reload to start the draft again.`);
    this.unborn = false;
    if (head === this.synced.commit) return;
    const next = await this.read(head);
    if (!next) throw new GitHubError('not-found', 404, `${this.path} is gone from ${this.branch}. Your edits are kept on this device; reload to start again.`);
    if (next.text === this.synced.text) {
      this.synced = next;
      return;
    }
    const [message] = await Promise.all([this.client.commitMessage(head).catch(() => ''), this.hooks.prepare(next.text).catch(() => {})]);
    // from here to the hook nothing waits, so an edit made meanwhile is in this.text
    const before = this.text;
    const m = mergeModels(this.synced.text, before, next.text, 'mine');
    this.synced = next;
    this.text = m.text;
    this.journal();
    if (m.text !== before || m.conflicts.length) this.hooks.remote({ before, after: m.text, conflicts: m.conflicts, by: message.includes(APP_MARK) ? 'app' : 'claude', message });
  }

  poll(): Promise<void> {
    return this.locked(async () => {
      try {
        await this.pull();
        if (this.status.state === 'offline' || this.failures) this.ok();
        if (this.dirty) this.saveSoon(SAVE_MS);
      } catch (e) {
        this.fail(e as Error);
      }
    });
  }

  private pollSoon(ms: number) {
    clearTimeout(this.pollTimer);
    if (!this.running || !this.visible || this.status.state === 'stopped') return;
    this.pollTimer = setTimeout(() => {
      void this.poll().then(() => {
        if (!this.failures) this.pollSoon(POLL_MS);
      });
    }, ms);
  }

  /** Start saving and watching for changes. */
  start() {
    this.running = true;
    if (this.dirty) {
      this.set({ state: 'unsaved' });
      this.saveSoon(0);
    }
    this.pollSoon(POLL_MS);
  }

  /** The page was hidden or shown: save before it sleeps, and look for changes as soon as it is back. */
  setVisible(v: boolean) {
    this.visible = v;
    if (!v) {
      clearTimeout(this.pollTimer);
      if (this.dirty && this.running && this.status.state !== 'stopped') void this.save().catch(() => {});
    } else if (this.dirty) {
      this.saveSoon(0);
      this.pollSoon(POLL_MS);
    } else this.pollSoon(0);
  }

  stop() {
    this.running = false;
    clearTimeout(this.pollTimer);
    clearTimeout(this.saveTimer);
  }

  // ---- finishing --------------------------------------------------------------

  /** The draft beside the model on main: what a finished version would write. */
  private async againstMain() {
    const c = this.client;
    const mainBranch = await c.branch();
    const main = await c.head(mainBranch);
    const yaml = await c.file(`models/${this.slug}/build.yaml`, main);
    const blocked = draftBlocked(yaml ? decodeText(yaml.bytes).text : null);
    if (blocked) throw new Error(`${blocked} The draft was not saved to it.`);
    const head = this.synced.commit;
    const now = await this.read(main);
    const base = await c.mergeBase(main, head);
    const was = base === main ? now : await this.read(base);
    const merged = mergeModels(was?.text ?? '', this.synced.text, now?.text ?? '', 'mine');
    return { mainBranch, main, head, now, merged };
  }

  /**
   * Write the draft to main as one commit; the full check runs on it. What
   * changed on main meanwhile is kept, unless the draft changed the same part.
   * The draft branch then starts again from that commit.
   */
  async finish(message: (before: string, after: string) => string): Promise<{ commit: string; changed: boolean; conflicts: MergeConflict[] }> {
    await this.save();
    await this.poll();
    if (this.status.state !== 'saved') await this.save();
    return this.locked(async () => {
      for (let attempt = 0; ; attempt++) {
        const { mainBranch, main, head, now, merged } = await this.againstMain();
        if (now && merged.text === now.text) return { commit: main, changed: false, conflicts: [] };
        let commit: string;
        try {
          commit = await this.client.commitFiles(mainBranch, main, [{ path: this.path, bytes: encodeText(merged.text, this.encoding) }], message(now?.text ?? '', merged.text));
        } catch (e) {
          if (e instanceof GitHubError && e.kind === 'conflict' && attempt < 3) continue;
          throw e;
        }
        await this.rebase(head, commit, `draft(${this.slug}): saved to main as ${commit.slice(0, 7)}\n\n${APP_MARK}`);
        return { commit, changed: true, conflicts: merged.conflicts };
      }
    });
  }

  /** Point the draft at main again. If someone pushed to it meanwhile it stays as it is: the next open merges the two. */
  private async rebase(head: string, main: string, message: string) {
    try {
      await this.client.mergeCommit(this.branch, head, main, [], message);
    } catch (e) {
      if (!(e instanceof GitHubError) || e.kind !== 'conflict') throw e;
    }
    await this.pull();
  }

  /** Drop the draft's changes: it becomes what main has. The old draft stays in the branch's history. */
  async discard(): Promise<void> {
    await this.locked(async () => {
      const c = this.client;
      const main = await c.head(await c.branch());
      await this.pull();
      if (this.unborn) await this.bear(main);
      const now = await this.read(main);
      const files = now ? [] : [{ path: this.path, bytes: encodeText(emptyModel(this.slug, this.slug), 'utf-8') }];
      const commit = await c.mergeCommit(this.branch, this.synced.commit, main, files, `draft(${this.slug}): discard the draft, back to main\n\n${APP_MARK}`);
      const next = (await this.read(commit))!;
      await this.hooks.prepare(next.text).catch(() => {});
      const before = this.text;
      this.synced = next;
      this.text = next.text;
      this.ok();
      this.hooks.remote({ before, after: next.text, conflicts: [], by: 'app', message: '' });
    });
  }
}
