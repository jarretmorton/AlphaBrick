// @vitest-environment happy-dom
/**
 * Loose review (DECISIONS J3), built against a fixture until lane A's
 * check.json carries a recommendation per floating group.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCheck } from '../src/lib/check.ts';
import { fromBase64, GitHubClient, GitHubError, toBase64 } from '../src/lib/github.ts';
import { addLooseOk, looseMessage, readLooseOk } from '../src/lib/loose.ts';
import { saveLooseOk } from '../src/lib/save.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import CART from '../test-fixtures/small-cart.mpd?raw';

async function until(cond: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
const b64 = (s: string) => toBase64(new TextEncoder().encode(s));

/** check.json L3 with the J3 fields in the shapes the reader accepts. */
export const LOOSE_REPORT = {
  version: 1,
  summary: { pass: false, blocking: 3, warnings: 0 },
  levels: {
    L3: {
      status: 'fail',
      issues: [
        {
          level: 'L3',
          severity: 'block',
          code: 'floating',
          model: 'small-cart.ldr',
          message: '2 parts not connected to the main body in small-cart.ldr: 3024.dat (line 28), 3024.dat (line 29)',
          parts: [
            { id: 7, part: '3024.dat', color: 47, file: 'cab.ldr', line: 28 },
            { id: 8, part: '3024.dat', color: 47, file: 'cab.ldr', line: 29 },
          ],
          recommendation: 'loose',
          reason: 'cargo: two loose tiles in the bed, like crates',
        },
        {
          level: 'L3',
          severity: 'block',
          code: 'floating',
          model: 'small-cart.ldr',
          message: '1 part not connected to the main body in small-cart.ldr: 3003.dat (line 12)',
          parts: [{ id: 3, part: '3003.dat', color: 4, file: 'small-cart.ldr', line: 12 }],
          group: ['small-cart.ldr:12'],
          recommendation: { verdict: 'mistake', reason: 'a structural brick 1 LDU above its neighbours: likely misplaced' },
        },
        {
          level: 'L3',
          severity: 'block',
          code: 'floating',
          model: 'small-cart.ldr',
          message: '1 part not connected to the main body in small-cart.ldr: 3001.dat (line 9)',
          parts: [{ id: 0, part: '3001.dat', color: 4, file: 'small-cart.ldr', line: 9 }],
        },
        {
          level: 'L3',
          severity: 'info',
          code: 'floating',
          model: 'small-cart.ldr',
          message: '1 part approved as loose (loose_ok): 3001.dat (line 10)',
          parts: [{ id: 1, part: '3001.dat', color: 4, file: 'small-cart.ldr', line: 10 }],
          recommendation: 'loose-ok',
          reason: 'a coin',
        },
      ],
    },
  },
};

/** loose_ok: as templates/build.yaml in AlphaBrick-Builds writes it. */
const YAML = 'title: Cart\nstatus: draft\nlocked: false\nloose_ok:\n  - group: ["small-cart.ldr:10"]\n    reason: a coin\n    approved: 2026-12-12\nnotes: |\n  A cart.\n';
const COIN = { group: ['small-cart.ldr:10'], reason: 'a coin', approved: '2026-12-12' };

describe('reading the recommendation', () => {
  it('words, objects and a fallback group id', () => {
    const items = readCheck(LOOSE_REPORT).levels.find((l) => l.id === 'L3')!.items;
    expect(items.map((i) => [i.group, i.recommendation?.kind, i.recommendation?.reason])).toEqual([
      [['cab.ldr:28', 'cab.ldr:29'], 'loose', 'cargo: two loose tiles in the bed, like crates'],
      [['small-cart.ldr:12'], 'mistake', 'a structural brick 1 LDU above its neighbours: likely misplaced'],
      [undefined, undefined, undefined],
      [['small-cart.ldr:10'], 'loose', 'a coin'],
    ]);
    const noGroup = readCheck({ levels: { L3: { issues: [{ severity: 'block', code: 'floating', message: 'm', recommendation: 'likely a mistake', parts: [{ part: 'a.dat', file: 'x.ldr', line: 4 }, { part: 'b.dat', file: 'x.ldr', line: 5 }] }] } } });
    expect(noGroup.levels[2].items[0]).toMatchObject({ group: ['x.ldr:4', 'x.ldr:5'], recommendation: { kind: 'mistake', reason: '' } });
  });
});

describe('build.yaml loose_ok:', () => {
  const e = { group: ['rock door:1981', 'rock door:1983'], reason: 'a door: "opens" by design', approved: '2026-12-13' };
  it('reads entries: flow and block group lists, a single part, and date: for approved:', () => {
    expect(readLooseOk(YAML)).toEqual([COIN]);
    expect(readLooseOk('title: x\n')).toEqual([]);
    const other = "loose_ok:\n- group:\n    - axe:404\n    - 'axe:406'\n  reason: axe held in a minifig hand\n  approved: 2026-12-13\n- group: \"cargo:1593\"   # one fish\n  reason: \"fish\"\n  date: 2026-12-14\n";
    expect(readLooseOk(other)).toEqual([
      { group: ['axe:404', 'axe:406'], reason: 'axe held in a minifig hand', approved: '2026-12-13' },
      { group: ['cargo:1593'], reason: 'fish', approved: '2026-12-14' },
    ]);
    // the builds repo's own template example
    expect(readLooseOk('loose_ok:\n  - group: ["axe:404", "axe:406"]\n    reason: axe held in a minifig hand\n    approved: 2026-12-13\n')[0].group).toEqual(['axe:404', 'axe:406']);
  });
  it('adds a block at the end when there is none', () => {
    const out = addLooseOk('title: Cart\nstatus: draft\n\n', e);
    expect(out).toBe('title: Cart\nstatus: draft\nloose_ok:            # floating groups approved as loose by design (DECISIONS J3)\n  - group: ["rock door:1981", "rock door:1983"]\n    reason: "a door: \\"opens\\" by design"\n    approved: 2026-12-13\n');
    expect(readLooseOk(out)).toEqual([e]);
  });
  it('appends to an existing block, keeping what follows', () => {
    const out = addLooseOk(YAML, e);
    expect(readLooseOk(out)).toEqual([COIN, e]);
    expect(out.endsWith('    approved: 2026-12-13\nnotes: |\n  A cart.\n')).toBe(true);
  });
  it('turns loose_ok: [] into a list, keeps CRLF, and never adds a group twice (in any order)', () => {
    const out = addLooseOk('title: x\r\nloose_ok: []\r\npool: []\r\n', e);
    expect(out).toBe('title: x\r\nloose_ok:\r\n  - group: ["rock door:1981", "rock door:1983"]\r\n    reason: "a door: \\"opens\\" by design"\r\n    approved: 2026-12-13\r\npool: []\r\n');
    expect(addLooseOk(out, { ...e, group: ['rock door:1983', 'rock door:1981'], reason: 'other' })).toBe(out);
  });
  it('commit message in parts terms', () => {
    expect(looseMessage('serpent-island', ['3023.dat', '3020.dat', '3684c.dat', '3678b.dat', '3040b.dat', '3023.dat'], 'rock door', 'a door').split('\n')[0]).toBe(
      'serpent-island: loose_ok for 6 parts in rock door (3023, 3020, 3684c, 3678b, …): a door',
    );
  });
});

/** A builds repo that takes Git Data API commits; build.yaml is `yaml`. */
function server(opts: { yaml: string; conflicts?: number; readOnly?: boolean }) {
  const calls: { method: string; path: string; body?: any }[] = [];
  let heads = 0;
  let conflicts = opts.conflicts ?? 0;
  const fetch = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const p = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds', '');
    calls.push({ method, path: p, body });
    const accept = String((init?.headers as Record<string, string>)?.Accept ?? '');
    if (p === '/repos/me/builds' || p === '') return json({ full_name: 'me/builds', private: true, default_branch: 'main' });
    if (p === '/git/ref/heads/main') return json({ object: { sha: `head${++heads}` } });
    if (p === '/contents/models/cart/build.yaml')
      return accept.includes('raw') ? new Response(opts.yaml) : json({ type: 'file', sha: 'y1', encoding: 'base64', content: b64(opts.yaml) });
    if (p === '/contents/models/cart/packed.mpd') return new Response(CART);
    if (p === '/contents/models/cart/check.json') return json(LOOSE_REPORT);
    if (p.startsWith('/git/commits/')) return json({ tree: { sha: 'tree0' } });
    if (method === 'POST' && opts.readOnly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    if (p === '/git/blobs') return json({ sha: 'blob1' }, 201);
    if (p === '/git/trees') return json({ sha: 'tree1' }, 201);
    if (p === '/git/commits') return json({ sha: 'c0ffee123456' }, 201);
    if (p === '/git/refs/heads/main') return conflicts-- > 0 ? json({ message: 'Update is not a fast forward' }, 422) : json({ object: { sha: 'c0ffee123456' } });
    return json({ message: 'Not Found' }, 404);
  };
  return { fetch, calls };
}
const committedYaml = (calls: { path: string; body?: any }[]) => new TextDecoder().decode(fromBase64(calls.find((c) => c.path === '/git/blobs')!.body.content));

describe('saveLooseOk', () => {
  const entry = { group: ['cab.ldr:28', 'cab.ldr:29'], reason: 'cargo', approved: '2026-12-13' };
  const client = (s: ReturnType<typeof server>) => new GitHubClient({ repo: 'me/builds', token: 'tok', branch: 'main' }, { fetch: s.fetch });

  it('commits build.yaml with the new entry, under the given message', async () => {
    const s = server({ yaml: YAML });
    const r = await saveLooseOk(client(s), 'cart', entry, 'cart: loose_ok for 2 parts');
    expect(r).toEqual({ commit: 'c0ffee123456', message: 'cart: loose_ok for 2 parts', changed: true });
    expect(readLooseOk(committedYaml(s.calls)).map((x) => x.group)).toEqual([['small-cart.ldr:10'], ['cab.ldr:28', 'cab.ldr:29']]);
    expect(s.calls.find((c) => c.path === '/git/trees')!.body.tree.map((t: any) => t.path)).toEqual(['models/cart/build.yaml']);
    expect(s.calls.find((c) => c.path === '/git/commits')!.body.message).toBe('cart: loose_ok for 2 parts');
  });
  it('commits nothing for a group already approved, and never changes a locked model', async () => {
    const s = server({ yaml: YAML });
    expect((await saveLooseOk(client(s), 'cart', { ...entry, group: ['small-cart.ldr:10'] }, 'm')).changed).toBe(false);
    expect(s.calls.some((c) => c.method !== 'GET')).toBe(false);
    const locked = server({ yaml: 'title: Cart\nlocked: true\n' });
    await expect(saveLooseOk(client(locked), 'cart', entry, 'm')).rejects.toThrow(/locked/);
    expect(locked.calls.some((c) => c.method !== 'GET')).toBe(false);
  });
  it('retries when the branch moved; a read-only token says so', async () => {
    const s = server({ yaml: YAML, conflicts: 1 });
    expect((await saveLooseOk(client(s), 'cart', entry, 'm')).changed).toBe(true);
    expect(s.calls.filter((c) => c.path === '/git/ref/heads/main')).toHaveLength(2);
    const ro = server({ yaml: YAML, readOnly: true });
    const err = await saveLooseOk(client(ro), 'cart', entry, 'm').catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.kind).toBe('read-only');
  });
});

describe('Check tab: Approve / Leave', () => {
  let s: ReturnType<typeof server>;
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 'tok', branch: 'main', tokenExpires: '' });
    s = server({ yaml: YAML });
    vi.stubGlobal('fetch', s.fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  async function open() {
    const page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'check' });
    document.body.append(page.el);
    await until(() => page.el.querySelectorAll('.loose-review').length === 3);
    const rows = [...page.el.querySelectorAll<HTMLLIElement>('.levels .items li')];
    return { page, rows };
  }
  const buttons = (el: Element) => [...el.querySelectorAll('.loose-review button')].map((b) => b.textContent);

  it('shows each recommendation with its reason; groups already in loose_ok: show as approved', async () => {
    const { page, rows } = await open();
    expect(rows[0].querySelector('.badge.rec')!.textContent).toBe('Likely loose by design');
    expect(rows[0].querySelector('.rec-reason')!.textContent).toBe(' cargo: two loose tiles in the bed, like crates');
    expect(buttons(rows[0])).toEqual(['Approve', 'Leave']);
    expect(rows[1].querySelector('.badge.rec')!.textContent).toBe('Likely a mistake');
    expect(buttons(rows[1])).toEqual(['Approve anyway', 'Leave']);
    expect(rows[2].querySelector('.loose-review')).toBeNull();
    expect(rows[3].querySelector('.rec-state')!.textContent).toBe('Approved as loose (2026-12-12).');
    // the parts can still be shown in 3D
    expect(rows[0].querySelector('button.issue')).not.toBeNull();
    page.dispose();
  });

  it('Leave keeps the group as it is on this device, with Undo; nothing is committed', async () => {
    const { page, rows } = await open();
    (rows[1].querySelectorAll('.loose-review button')[1] as HTMLButtonElement).click();
    expect(rows[1].querySelector('.rec-state')!.textContent).toBe('Left as it is. ');
    expect(buttons(rows[1])).toEqual(['Undo']);
    page.dispose();
    const again = await open();
    expect(buttons(again.rows[1])).toEqual(['Undo']);
    (again.rows[1].querySelector('.loose-review button') as HTMLButtonElement).click();
    expect(buttons(again.rows[1])).toEqual(['Approve anyway', 'Leave']);
    expect(s.calls.some((c) => c.method !== 'GET')).toBe(false);
    again.page.dispose();
  });

  it('Approve asks, then commits a loose_ok: entry (group, reason, approved date) to build.yaml', async () => {
    const { page, rows } = await open();
    const ask = vi.fn(() => true);
    vi.stubGlobal('confirm', ask);
    (rows[0].querySelector('.loose-review button') as HTMLButtonElement).click();
    await until(() => !!rows[0].querySelector('.rec-saved'));
    expect(ask.mock.calls[0]).toEqual([expect.stringMatching(/^Approve these 2 parts as loose by design\? .*models\/cart\/build\.yaml loose_ok:/)]);
    const today = new Date().toISOString().slice(0, 10);
    expect(readLooseOk(committedYaml(s.calls)).at(-1)).toEqual({ group: ['cab.ldr:28', 'cab.ldr:29'], reason: 'cargo: two loose tiles in the bed, like crates', approved: today });
    expect(committedYaml(s.calls)).toContain('  - group: ["cab.ldr:28", "cab.ldr:29"]\n    reason: "cargo: two loose tiles in the bed, like crates"\n    approved: ' + today + '\nnotes: |');
    expect(s.calls.find((c) => c.path === '/git/commits')!.body.message.split('\n')[0]).toBe('cart: loose_ok for 2 parts in cab.ldr (3024): cargo: two loose tiles in the bed, like crates');
    expect(rows[0].querySelector('.rec-state')!.textContent).toBe(`Approved as loose (${today}).`);
    expect(rows[0].querySelector('.rec-saved')!.textContent).toMatch(/^Commit c0ffee1 added it to build\.yaml/);
    page.dispose();
  });

  it('a cancelled Approve changes nothing; a failed one says why', async () => {
    const { page, rows } = await open();
    vi.stubGlobal('confirm', () => false);
    (rows[0].querySelector('.loose-review button') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 50));
    expect(s.calls.some((c) => c.method !== 'GET')).toBe(false);
    expect(buttons(rows[0])).toEqual(['Approve', 'Leave']);
    page.dispose();

    s = server({ yaml: YAML, readOnly: true });
    vi.stubGlobal('fetch', s.fetch);
    vi.stubGlobal('confirm', () => true);
    const ro = await open();
    (ro.rows[0].querySelector('.loose-review button') as HTMLButtonElement).click();
    await until(() => !!ro.rows[0].querySelector('.loose-review .error'));
    expect(ro.rows[0].querySelector('.loose-review .error')!.textContent).toMatch(/^Not saved\. This token is read-only/);
    expect(buttons(ro.rows[0])).toEqual(['Approve', 'Leave']);
    ro.page.dispose();
  });
});
