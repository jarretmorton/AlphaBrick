import { afterEach, describe, expect, it, vi } from 'vitest';
import { identity } from '@alphabrick/core';
import { addPartLine, changeSummary, emptyModel, partChanges } from '../src/lib/draft-edit.ts';
import { APP_MARK, DraftSession, POLL_MS, SAVE_MS, type RemoteChange } from '../src/lib/draft.ts';
import { GitHubClient } from '../src/lib/github.ts';
import { loadModel } from '../src/lib/model.ts';
import { FakeGitHub } from './fake-github.ts';

const L = (part: string, color: number, x: number, y = 0) => `1 ${color} ${x} ${y} 0 1 0 0 0 1 0 0 0 1 ${part}.dat`;
const model = (...lines: string[]) => ['0 FILE cart.ldr', '0 Cart', ...lines, ''].join('\n');
const parts = (t: string | null) => (t ?? '').split('\n').filter((l) => l.startsWith('1 '));
const A = L('3001', 4, 0);
const B = L('3020', 15, 40);
const FILE = 'models/cart/model.mpd';
const DRAFT = 'drafts/cart';
const start = (yaml = 'title: Cart\nstatus: draft\nlocked: false\nsources: []\n') => new FakeGitHub({ [FILE]: model(A, B), 'models/cart/build.yaml': yaml, 'models/cart/check.json': '{}' });

class Store {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

const open: DraftSession[] = [];
async function join(gh: FakeGitHub, store = new Store()) {
  const s = await DraftSession.open({ client: new GitHubClient({ repo: 'me/builds', token: 't' }, { fetch: gh.fetch }), slug: 'cart', store });
  const seen: RemoteChange[] = [];
  s.hooks = { status: () => {}, prepare: async () => {}, remote: (c) => void seen.push(c) };
  open.push(s);
  return { s, seen, store };
}
const add = (t: string, line: string) => `${t}${line}\n`;
afterEach(() => {
  open.splice(0).forEach((s) => s.stop());
  vi.useRealTimers();
});

describe('shared draft', () => {
  it('starts from main on its own branch, and saves there only', async () => {
    const gh = start();
    const { s } = await join(gh);
    expect(s.text).toBe(model(A, B));
    s.edit(model(A, B, L('3024', 0, 80)));
    await s.save();
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(3);
    expect(gh.read('main', FILE)).toBe(model(A, B));
    expect(s.status.state).toBe('saved');
  });

  it('looking leaves no branch behind; a draft someone else starts still shows, and idle polls answer 304', async () => {
    vi.useFakeTimers();
    const gh = start();
    gh.push('drafts/cart-v2', FILE, model(A), 'another model’s draft');
    const { s, seen } = await join(gh);
    s.start();
    await vi.advanceTimersByTimeAsync(POLL_MS * 2 + 10);
    gh.log.length = 0;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(new Set(gh.log)).toEqual(new Set([`GET /git/matching-refs/heads/${DRAFT} 304`]));
    expect(gh.refs.has(DRAFT)).toBe(false);
    gh.push(DRAFT, FILE, model(A, B, L('3005', 14, 200)), 'draft(cart): add 3005');
    await vi.advanceTimersByTimeAsync(POLL_MS + 10);
    expect(parts(s.text)).toHaveLength(3);
    expect(seen).toHaveLength(1);
  });

  it('two devices that both start the draft keep both edits', async () => {
    const gh = start();
    const [a, b] = [await join(gh), await join(gh)];
    a.s.edit(add(a.s.text, L('3024', 1, 100)));
    b.s.edit(add(b.s.text, L('3005', 14, 200)));
    await a.s.save();
    await b.s.save();
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(4);
  });

  it('starts an empty model when there is none', async () => {
    const gh = new FakeGitHub({ 'models/cart/build.yaml': 'title: "My cart"\nstatus: draft\n' });
    const { s } = await join(gh);
    expect(s.text).toBe(emptyModel('cart', 'My cart'));
    expect(gh.read('main', FILE)).toBeNull();
    s.edit(add(s.text, A));
    const r = await s.finish(() => 'cart: add 3001');
    expect(r.changed).toBe(true);
    expect(parts(gh.read('main', FILE))).toEqual([A]);
  });

  it('refuses locked and imported models, and touches nothing', async () => {
    for (const y of ['locked: true\n', 'sources: ["https://omr.ldraw.org/x"]\n']) {
      const gh = start(y);
      await expect(join(gh)).rejects.toThrow(/cannot have a shared draft/);
      expect([...gh.refs.keys()]).toEqual(['main']);
    }
  });

  it('two editors adding 10 parts each, all at once: all 20 are there on both sides', async () => {
    const gh = start();
    const a = await join(gh);
    const b = await join(gh);
    for (let i = 0; i < 10; i++) {
      a.s.edit(add(a.s.text, L('3024', 1, 100 + i * 20)));
      b.s.edit(add(b.s.text, L('3024', 2, 100 + i * 20)));
      await Promise.all([a.s.save(), b.s.save()]);
    }
    await a.s.poll();
    await b.s.poll();
    for (const t of [a.s.text, b.s.text, gh.read(DRAFT, FILE)!]) {
      expect(parts(t)).toHaveLength(22);
      expect(new Set(parts(t)).size).toBe(22);
    }
    expect(a.seen.flatMap((c) => c.conflicts)).toEqual([]);
  });

  it('an edit made while a save is on its way is kept and saved next', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(add(s.text, L('3024', 1, 100)));
    const saving = s.save();
    await Promise.resolve();
    s.edit(add(s.text, L('3024', 1, 120)));
    await saving;
    await s.save();
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(4);
  });

  it('both change the same part: this device’s version stays, and it is told', async () => {
    const gh = start();
    const { s, seen } = await join(gh);
    gh.push(DRAFT, FILE, model(L('3001', 4, 0, -48), L('3020', 1, 40)), 'draft(cart): move things');
    s.edit(model(L('3001', 4, 0, -24), B));
    await s.save();
    expect(parts(gh.read(DRAFT, FILE))).toEqual([L('3001', 4, 0, -24), L('3020', 1, 40)]);
    expect(seen).toHaveLength(1);
    expect(seen[0].by).toBe('claude');
    expect(seen[0].conflicts).toMatchObject([{ base: A, mine: L('3001', 4, 0, -24), theirs: L('3001', 4, 0, -48) }]);
  });

  it('saves and notices the other side by itself, within one poll; idle polls answer 304', async () => {
    vi.useFakeTimers();
    const gh = start();
    const { s, seen } = await join(gh);
    s.start();
    s.edit(add(s.text, L('3024', 1, 100)));
    await vi.advanceTimersByTimeAsync(SAVE_MS + 10);
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(3);
    gh.push(DRAFT, FILE, add(gh.read(DRAFT, FILE)!, L('3005', 14, 200)), 'draft(cart): add 3005');
    await vi.advanceTimersByTimeAsync(POLL_MS + 10);
    expect(parts(s.text)).toHaveLength(4);
    expect(seen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(POLL_MS);
    gh.log.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(gh.log.length).toBeGreaterThan(15);
    expect(new Set(gh.log)).toEqual(new Set([`GET /git/ref/heads/${DRAFT} 304`]));
  });

  it('stops polling while hidden, saving first, and looks at once when shown again', async () => {
    vi.useFakeTimers();
    const gh = start();
    const { s } = await join(gh);
    s.start();
    s.edit(add(s.text, L('3024', 1, 100)));
    s.setVisible(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(3);
    gh.log.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(gh.log).toEqual([]);
    gh.push(DRAFT, FILE, add(gh.read(DRAFT, FILE)!, L('3005', 14, 200)), 'x');
    s.setVisible(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(parts(s.text)).toHaveLength(4);
  });

  it('offline: edits stay on the device, are tried again, and survive closing the page', async () => {
    vi.useFakeTimers();
    const gh = start();
    const { s, store } = await join(gh);
    s.start();
    gh.intercept = () => null;
    s.edit(add(s.text, L('3024', 1, 100)));
    await vi.advanceTimersByTimeAsync(SAVE_MS + 10);
    expect(s.status.state).toBe('offline');
    s.stop(); // the page is closed
    gh.intercept = null;
    gh.push(DRAFT, FILE, model(A, B, L('3005', 14, 200)), 'x');
    const again = await join(gh, store);
    expect(parts(again.s.text)).toEqual([A, B, L('3005', 14, 200), L('3024', 1, 100)]);
    again.s.start();
    await vi.advanceTimersByTimeAsync(100);
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(4);
    expect(store.map.size).toBe(0);
  });

  it('comes back by itself after the connection drops', async () => {
    vi.useFakeTimers();
    const gh = start();
    const { s } = await join(gh);
    s.start();
    gh.intercept = () => null;
    s.edit(add(s.text, L('3024', 1, 100)));
    await vi.advanceTimersByTimeAsync(20_000);
    gh.intercept = null;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(s.status.state).toBe('saved');
    expect(parts(gh.read(DRAFT, FILE))).toHaveLength(3);
  });

  it('a save whose answer was lost is not applied twice', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(add(s.text, L('3024', 1, 100)));
    const real = gh.fetch;
    let lost = false;
    (s.client as unknown as { fetchImpl: typeof real }).fetchImpl = async (u, i) => {
      const r = await real(u, i);
      if (i?.method === 'PUT' && !lost) {
        lost = true;
        throw new TypeError('connection reset');
      }
      return r;
    };
    await expect(s.save()).rejects.toThrow(/connection reset/);
    await s.save();
    expect(parts(gh.read(DRAFT, FILE))).toEqual([A, B, L('3024', 1, 100)]);
  });

  it('a read-only token stops saving and says why', async () => {
    const gh = start();
    const { s } = await join(gh);
    gh.intercept = (m) => (m === 'PUT' ? new Response('{}', { status: 403 }) : undefined);
    s.edit(add(s.text, A));
    await expect(s.save()).rejects.toThrow(/read-only/);
    expect(s.status.state).toBe('stopped');
  });
});

describe('finishing a draft', () => {
  it('writes one commit to main, keeps what changed there meanwhile, and the draft goes on from it', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(model(A, B, L('3024', 1, 100)));
    gh.push('main', FILE, model(A, L('3020', 0, 40)), 'cart: recolor');
    gh.push('main', 'STATUS.md', 'x', 'status');
    const before = gh.commits.size;
    const r = await s.finish((a, b) => changeSummary(partChanges(a, b), String));
    expect(parts(gh.read('main', FILE))).toEqual([A, L('3020', 0, 40), L('3024', 1, 100)]);
    expect(gh.read('main', 'STATUS.md')).toBe('x');
    expect(gh.commits.get(r.commit)!.message).toBe('add 3024 (1)');
    // the draft's save, main's commit, and the draft catching up
    expect(gh.commits.size - before).toBe(3);
    expect(gh.read(DRAFT, FILE)).toBe(gh.read('main', FILE));
    expect(gh.ancestors(gh.refs.get(DRAFT)!).has(r.commit)).toBe(true);
    expect((await s.finish(() => 'x')).changed).toBe(false);
    s.edit(add(s.text, L('3024', 1, 120)));
    await s.finish(() => 'more');
    expect(parts(gh.read('main', FILE))).toHaveLength(4);
  });

  it('Claude pushes while it finishes: its part stays in the draft, and nothing doubles', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(model(A, B, L('3024', 1, 100)));
    let pushed = false;
    gh.intercept = (m, p) => {
      if (m === 'PATCH' && p.endsWith('/main') && !pushed) {
        pushed = true;
        gh.push(DRAFT, FILE, add(gh.read(DRAFT, FILE)!, L('3005', 14, 200)), 'draft(cart): add 3005');
      }
      return undefined;
    };
    await s.finish(() => 'finish');
    expect(parts(gh.read('main', FILE))).toHaveLength(3);
    expect(parts(s.text)).toHaveLength(4);
    const again = await join(gh);
    expect(parts(again.s.text)).toEqual([A, B, L('3024', 1, 100), L('3005', 14, 200)]);
  });

  it('a model locked meanwhile is not changed', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(model(A));
    gh.push('main', 'models/cart/build.yaml', 'locked: true\n', 'lock');
    await expect(s.finish(() => 'x')).rejects.toThrow(/locked/);
    expect(gh.read('main', FILE)).toBe(model(A, B));
  });

  it('opening a draft takes in what changed on main since', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(model(A, B, L('3024', 1, 100)));
    await s.save();
    gh.push('main', FILE, model(L('3001', 14, 0), B), 'cart: recolor');
    const again = await join(gh);
    expect(parts(again.s.text)).toEqual([L('3001', 14, 0), B, L('3024', 1, 100)]);
    expect(parts(gh.read('main', FILE))).toHaveLength(2);
  });

  it('discarding goes back to main and keeps the old draft in the history', async () => {
    const gh = start();
    const { s, seen } = await join(gh);
    s.edit(model(B));
    await s.save();
    const old = gh.refs.get(DRAFT)!;
    await s.discard();
    expect(s.text).toBe(model(A, B));
    expect(seen.at(-1)!.after).toBe(model(A, B));
    expect(gh.ancestors(gh.refs.get(DRAFT)!).has(old)).toBe(true);
    expect(s.dirty).toBe(false);
  });

  it('every commit from the app says so', async () => {
    const gh = start();
    const { s } = await join(gh);
    s.edit(model(A));
    await s.save();
    expect(gh.commits.get(gh.refs.get(DRAFT)!)!.message).toContain(APP_MARK);
  });
});

describe('draft text edits', () => {
  it('adds a part at the end of the right model file', () => {
    const t = `${model(A)}0 FILE sub.ldr\r\n0 Sub\n${B}\n0 NOFILE\n`;
    const r = addPartLine(t, 'cart.ldr', '3024.dat', 1, identity());
    expect(r.line).toBe(4);
    expect(r.text.split('\n')[3]).toBe('1 1 0 0 0 1 0 0 0 1 0 0 0 1 3024.dat');
    const u = addPartLine(t, 'sub.ldr', '3024.dat', 1, identity());
    expect(u.text.split('\n').slice(5, 8)).toEqual([B, '1 1 0 0 0 1 0 0 0 1 0 0 0 1 3024.dat', '0 NOFILE']);
    expect(addPartLine('0 FILE a.ldr\n0 A', 'a.ldr', '3024.dat', 1, identity()).text.split('\n')).toHaveLength(4);
  });

  it('says what changed in part terms', () => {
    const c = partChanges(model(A, B, L('3024', 0, 9)), model(L('3001', 4, 0, -8), L('3020', 14, 40), L('3005', 1, 1), L('3005', 1, 2)));
    expect(changeSummary(c, (n) => `c${n}`)).toBe('add 2x 3005 (c1); move 3001 (c4); color 3020 c15 -> c14; remove 3024 (c0)');
  });

  it('a model shown in place keeps the same line objects for parts still there', async () => {
    const m = await loadModel(model(A, B), 'model.mpd');
    const [ra, rb] = m.doc.files.get('cart.ldr')!.refs;
    expect(m.setText(model(L('3005', 1, 9), A, L('3020', 1, 40)))).toBe(true);
    const refs = m.doc.files.get('cart.ldr')!.refs;
    expect(refs[1]).toBe(ra);
    expect(refs[2]).toBe(rb);
    expect(rb.color).toBe(1);
    expect(rb.line).toBe(5);
    expect(m.flatten().map((p) => p.part)).toEqual(['3005.dat', '3001.dat', '3020.dat']);
    expect(m.doc.files.get('cart.ldr')!.lines.filter((l) => l.kind === 1)).toEqual(refs);
  });
});
