import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { mergeModels, parseLDraw, type MergeConflict } from '@alphabrick/core';
import { parse as parseYaml } from 'yaml';
import { str, type Args } from '../args.ts';
import { findBuildsRoot } from '../context.ts';

export const help = `brick draft pull|push|status <slug> [--message text] [--start]
  Work on a model's shared draft, the copy Jarret has open in the app (branch
  drafts/<slug>). Run it in the builds repo. pull writes the draft to
  .drafts/<slug>/model.mpd; edit that file, then push. push combines your
  changes with what was edited meanwhile: when both changed the same part, the
  draft's version stays and yours is listed. main is never touched.
  --start: pull makes the draft from main when there is none yet.`;

export const draftBranch = (slug: string) => `drafts/${slug}`;
/** Read by the app, which tells Jarret whose version stayed. */
const KEPT = "Kept the draft's version: ";

interface Repo {
  root: string;
  git(args: string[], opts?: { input?: string; env?: Record<string, string> }): string;
}

function openRepo(cwd: string): Repo {
  const root = findBuildsRoot(cwd);
  if (!root) throw new Error('run this in the builds repo (no models/ folder here)');
  const git: Repo['git'] = (args, opts = {}) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, input: opts.input, env: { ...process.env, ...opts.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      const err = e as { stderr?: string; message: string };
      throw new Error(`git ${args[0]}: ${(err.stderr || err.message).trim()}`);
    }
  };
  return { root, git };
}

const REMOTE = 'origin';

/** Newest commit of a branch on GitHub, or null when there is no such branch. */
function fetchBranch(r: Repo, branch: string): string | null {
  if (!r.git(['ls-remote', REMOTE, `refs/heads/${branch}`]).trim()) return null;
  r.git(['fetch', '--quiet', REMOTE, `refs/heads/${branch}`]);
  return r.git(['rev-parse', 'FETCH_HEAD']).trim();
}

function fileAt(r: Repo, commit: string, path: string): string | null {
  // ls-tree tells a missing file from a failed read
  return r.git(['ls-tree', commit, '--', path]).trim() ? r.git(['show', `${commit}:${path}`]) : null;
}

/** Locked and imported models have no draft (the app refuses them too). */
function assertOpen(r: Repo, slug: string, main: string): string {
  const yaml = fileAt(r, main, `models/${slug}/build.yaml`);
  if (yaml == null) throw new Error(`models/${slug} is not on main`);
  const y = (parseYaml(yaml) ?? {}) as { title?: string; locked?: boolean; sources?: unknown };
  if (y.locked) throw new Error(`models/${slug} is locked, so it has no draft`);
  const sources = Array.isArray(y.sources) ? y.sources.map(String) : [];
  if (sources.some((s) => !/^models\//.test(s) && (/^[a-z]+:\/\//i.test(s) || /\.(io|ldr|mpd|lxf|lxfml|dat)$/i.test(s)))) throw new Error(`models/${slug} was imported, and imported files are never overwritten: make a copy (${slug}-v2) first`);
  return y.title ?? slug;
}

interface Base {
  commit: string;
}
const paths = (r: Repo, slug: string) => {
  const dir = join(r.root, '.drafts', slug);
  return { dir, work: join(dir, 'model.mpd'), base: join(dir, 'base.mpd'), info: join(dir, 'base.json'), model: `models/${slug}/model.mpd` };
};

/** A commit on top of `parent` with one file replaced, without touching the working tree. */
function commitFile(r: Repo, parent: string, path: string, text: string, message: string): string {
  const tmp = mkdtempSync(join(tmpdir(), 'brick-draft-'));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, 'index') };
    r.git(['read-tree', parent], { env });
    const blob = r.git(['hash-object', '-w', '--stdin'], { input: text }).trim();
    r.git(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], { env });
    const tree = r.git(['write-tree'], { env }).trim();
    return r.git(['commit-tree', tree, '-p', parent, '-F', '-'], { input: message }).trim();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const partOf = (line: string) => parseLDraw(line).files.values().next().value?.refs[0]?.file.replace(/\.dat$/, '') ?? 'a line';

export function describeConflicts(list: MergeConflict[]): string[] {
  return list.map((c) => `${partOf(c.base)} in ${c.file || 'the model'}: the draft has ${c.theirs == null ? 'it removed' : `"${c.theirs}"`}; yours ${c.mine == null ? 'removed it' : `was "${c.mine}"`}`);
}

function countParts(text: string): number {
  return [...parseLDraw(text).files.values()].reduce((n, f) => n + f.refs.length, 0);
}

export interface DraftResult {
  text: string;
  conflicts: MergeConflict[];
  commit: string;
}

export function pull(cwd: string, slug: string, start = false): DraftResult & { file: string; started: boolean } {
  const r = openRepo(cwd);
  const p = paths(r, slug);
  if (existsSync(p.work) && existsSync(p.base) && readFileSync(p.work, 'utf8') !== readFileSync(p.base, 'utf8'))
    throw new Error(`${relative(cwd, p.work)} has changes that are not pushed. Push them, or delete ${relative(cwd, p.dir)} to drop them.`);
  let head = fetchBranch(r, draftBranch(slug));
  let started = false;
  if (!head) {
    if (!start) throw new Error(`models/${slug} has no shared draft yet. Jarret starts one in the app ("Build together" on the 3D tab), or add --start.`);
    const main = fetchBranch(r, 'main')!;
    const title = assertOpen(r, slug, main);
    head = fileAt(r, main, p.model) == null ? commitFile(r, main, p.model, `0 FILE ${slug}.ldr\n0 ${title}\n0 Name: ${slug}.ldr\n0 Author: AlphaBrick\n`, `draft(${slug}): start an empty model`) : main;
    r.git(['push', '--quiet', REMOTE, `${head}:refs/heads/${draftBranch(slug)}`]);
    started = true;
  }
  const text = fileAt(r, head, p.model);
  if (text == null) throw new Error(`${p.model} is not on ${draftBranch(slug)}`);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.work, text);
  writeFileSync(p.base, text);
  writeFileSync(p.info, JSON.stringify({ commit: head } satisfies Base));
  return { text, conflicts: [], commit: head, file: p.work, started };
}

export function push(cwd: string, slug: string, message: string): DraftResult & { changed: boolean } {
  const r = openRepo(cwd);
  const p = paths(r, slug);
  if (!existsSync(p.work) || !existsSync(p.base)) throw new Error(`no draft here yet: run brick draft pull ${slug} first`);
  const mine = readFileSync(p.work, 'utf8');
  const base = readFileSync(p.base, 'utf8');
  const bad = parseLDraw(mine).issues;
  if (bad.length) throw new Error(`the draft does not parse, so it was not pushed:\n${bad.slice(0, 10).map((i) => `  line ${i.line}: ${i.message}`).join('\n')}`);
  for (let attempt = 0; ; attempt++) {
    const head = fetchBranch(r, draftBranch(slug));
    if (!head) throw new Error(`${draftBranch(slug)} is gone from GitHub. Your file is still at ${relative(cwd, p.work)}.`);
    const theirs = fileAt(r, head, p.model) ?? '';
    const m = mergeModels(base, mine, theirs, 'theirs');
    let commit = head;
    if (m.text !== theirs) {
      // subject, then the clash line, then the rest (a trailer block stays last)
      const [subject, ...rest] = message.trim().split('\n');
      const kept = m.conflicts.length ? `\n\n${KEPT}${[...new Set(m.conflicts.map((c) => partOf(c.base)))].join(', ')}` : '';
      const body = rest.join('\n').trim();
      commit = commitFile(r, head, p.model, m.text, `draft(${slug}): ${subject}${kept}${body ? `\n\n${body}` : ''}\n`);
      try {
        r.git(['push', '--quiet', REMOTE, `${commit}:refs/heads/${draftBranch(slug)}`]);
      } catch (e) {
        // someone saved in between: take their edit in and try again
        if (attempt < 5 && /rejected|fetch first|non-fast-forward|cannot lock ref|failed to update ref/i.test((e as Error).message)) continue;
        throw e;
      }
    }
    writeFileSync(p.work, m.text);
    writeFileSync(p.base, m.text);
    writeFileSync(p.info, JSON.stringify({ commit } satisfies Base));
    return { text: m.text, conflicts: m.conflicts, commit, changed: commit !== head };
  }
}

export async function run(a: Args): Promise<number> {
  const [action, slug] = a._;
  if (!['pull', 'push', 'status'].includes(action) || !slug || !/^[A-Za-z0-9._-]+$/.test(slug)) {
    console.error(help);
    return 2;
  }
  const cwd = process.cwd();
  if (action === 'pull') {
    const d = pull(cwd, slug, !!a.flags.start);
    console.log(`${d.started ? 'started' : 'pulled'} the shared draft of ${slug}: ${countParts(d.text)} part lines at ${d.commit.slice(0, 7)}\nedit ${relative(cwd, d.file)}, then: brick draft push ${slug} --message "add 2x 3001 on the base"`);
    return 0;
  }
  if (action === 'push') {
    const message = str(a, 'message');
    if (!message?.trim()) throw new Error('say what you changed: --message "add 2x 3001 on the base"');
    const d = push(cwd, slug, message);
    console.log(d.changed ? `pushed ${d.commit.slice(0, 7)}: ${countParts(d.text)} part lines. The app shows it within a few seconds.` : 'nothing to push: the draft already has all of this');
    if (d.conflicts.length) console.log(`\nKept the draft's version of ${d.conflicts.length} line(s) that changed there while you worked:\n${describeConflicts(d.conflicts).map((l) => `  ${l}`).join('\n')}`);
    return 0;
  }
  const r = openRepo(cwd);
  const p = paths(r, slug);
  const head = fetchBranch(r, draftBranch(slug));
  const here = existsSync(p.info) ? (JSON.parse(readFileSync(p.info, 'utf8')) as Base).commit : null;
  const edited = existsSync(p.work) && existsSync(p.base) && readFileSync(p.work, 'utf8') !== readFileSync(p.base, 'utf8');
  console.log(!head ? `no shared draft of ${slug}` : `shared draft of ${slug} at ${head.slice(0, 7)}: ${!here ? 'not pulled here' : here === head ? 'up to date' : 'changed since your pull'}${edited ? '; you have changes to push' : ''}`);
  return 0;
}
