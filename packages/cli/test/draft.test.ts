import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pull, push } from '../src/commands/draft.ts';

const L = (part: string, color: number, x: number, y = 0) => `1 ${color} ${x} ${y} 0 1 0 0 0 1 0 0 0 1 ${part}.dat`;
const model = (...lines: string[]) => ['0 FILE cart.ldr', '0 Cart', ...lines, ''].join('\n');
const parts = (t: string) => t.split('\n').filter((l) => l.startsWith('1 '));
const [A, B] = [L('3001', 4, 0), L('3020', 15, 40)];

let dir = '';
let hub = '';
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function clone(name: string): string {
  const d = join(dir, name);
  git(dir, 'clone', '-q', hub, d);
  git(d, 'config', 'user.name', name);
  git(d, 'config', 'user.email', `${name}@example.com`);
  git(d, 'config', 'commit.gpgsign', 'false');
  return d;
}
const work = (d: string) => join(d, '.drafts/cart/model.mpd');
const onHub = (branch: string) => git(hub, 'show', `${branch}:models/cart/model.mpd`) + '\n';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'draft-test-'));
  hub = join(dir, 'hub.git');
  git(dir, 'init', '-q', '--bare', '-b', 'main', hub);
  const d = clone('seed');
  git(d, 'checkout', '-q', '-B', 'main');
  for (const [slug, yaml] of [['cart', 'title: Cart'], ['locked', 'locked: true'], ['imported', 'sources: ["refs/a.io"]'], ['empty', 'title: Rover']]) {
    mkdirSync(join(d, 'models', slug), { recursive: true });
    writeFileSync(join(d, 'models', slug, 'build.yaml'), `${yaml}\n`);
    if (slug !== 'empty') writeFileSync(join(d, 'models', slug, 'model.mpd'), model(A, B));
  }
  git(d, 'add', '-A');
  git(d, 'commit', '-q', '-m', 'seed');
  git(d, 'push', '-q', 'origin', 'main');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('brick draft', () => {
  it('pulls, combines with what the app saved meanwhile, and pushes; main and the working tree stay as they are', () => {
    const [claude, app] = [clone('claude'), clone('app')];
    expect(() => pull(claude, 'cart')).toThrow(/no shared draft yet/);
    pull(claude, 'cart', true);
    pull(app, 'cart');
    writeFileSync(work(claude), model(A, L('3020', 1, 40), L('3024', 0, 80)));
    writeFileSync(work(app), model(L('3001', 4, 0, -24), B, L('3005', 14, 200)));
    push(app, 'cart', 'move the brick');
    const r = push(claude, 'cart', 'add a 3024\n\nCo-Authored-By: Claude <x@example.com>');
    expect(r.conflicts).toEqual([]);
    expect(parts(onHub('drafts/cart'))).toEqual([L('3001', 4, 0, -24), L('3020', 1, 40), L('3005', 14, 200), L('3024', 0, 80)]);
    expect(readFileSync(work(claude), 'utf8')).toBe(onHub('drafts/cart'));
    expect(onHub('main')).toBe(model(A, B));
    expect(git(claude, 'status', '--porcelain', '--', 'models')).toBe('');
    expect(git(hub, 'log', '-1', '--format=%B', 'drafts/cart')).toBe('draft(cart): add a 3024\n\nCo-Authored-By: Claude <x@example.com>');
    expect(push(claude, 'cart', 'again').changed).toBe(false);
  });

  it("same part changed on both sides: the draft's version stays, listed and named in the commit", () => {
    const [claude, app] = [clone('claude'), clone('app')];
    pull(claude, 'cart', true);
    pull(app, 'cart');
    writeFileSync(work(app), model(L('3001', 4, 0, -24), B));
    push(app, 'cart', 'move');
    writeFileSync(work(claude), model(L('3001', 4, 0, -48), B, L('3024', 0, 80)));
    const r = push(claude, 'cart', 'move and add');
    expect(r.conflicts).toHaveLength(1);
    expect(parts(onHub('drafts/cart'))).toEqual([L('3001', 4, 0, -24), B, L('3024', 0, 80)]);
    expect(git(hub, 'log', '-1', '--format=%B', 'drafts/cart')).toContain("Kept the draft's version: 3001");
  });

  it('refuses locked and imported models, broken files, and dropping unpushed work', () => {
    const c = clone('claude');
    expect(() => pull(c, 'locked', true)).toThrow(/locked/);
    expect(() => pull(c, 'imported', true)).toThrow(/imported/);
    expect(git(hub, 'branch', '--list', 'drafts/*')).toBe('');
    pull(c, 'cart', true);
    writeFileSync(work(c), model(A, '1 4 0 0 3001.dat'));
    expect(() => push(c, 'cart', 'x')).toThrow(/does not parse/);
    expect(() => pull(c, 'cart')).toThrow(/not pushed/);
  });

  it('starts an empty model that has only a build.yaml', () => {
    const c = clone('claude');
    expect(pull(c, 'empty', true).text).toBe('0 FILE empty.ldr\n0 Rover\n0 Name: empty.ldr\n0 Author: AlphaBrick\n');
  });
});
