import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCheck } from '../src/lib/check.ts';
import { ColorTable } from '../src/lib/colors.ts';
import { diffParts } from '../src/lib/diff.ts';
import { GitHubClient, GitHubError, MemoryTextCache } from '../src/lib/github.ts';
import { loadModel, partsByStep } from '../src/lib/model.ts';
import { buildPartRows, toBrickLinkXml, toCsv } from '../src/lib/parts.ts';
import { loadSettings, saveSettings, tokenExpiry, type KV } from '../src/lib/settings.ts';

const fx = (n: string) => readFileSync(new URL(`../test-fixtures/${n}`, import.meta.url), 'utf8');

describe('loadModel', async () => {
  const m = await loadModel(fx('small-cart.mpd'));
  it('lists the main model then submodels, with step counts', () => {
    expect(m.files.map((f) => [f.name, f.stepCount, f.isMain])).toEqual([
      ['small-cart.ldr', 3, true],
      ['cab.ldr', 2, false],
    ]);
    expect(m.missing.size).toBe(0);
  });
  it('flattens the whole build and a submodel on its own', () => {
    expect(m.flatten()).toHaveLength(9);
    const cab = m.flatten('cab.ldr');
    expect(cab).toHaveLength(5);
    expect(partsByStep(cab, 2).map((s) => s.length)).toEqual([2, 3]);
  });
  it('groups parts by top-level step; a submodel lands in the step that places it', () => {
    expect(partsByStep(m.flatten(), 3).map((s) => s.length)).toEqual([2, 2, 5]);
  });
  it('names parts from their description and reads colors from the preamble', () => {
    expect(m.partName('3001.dat')).toBe('Brick  2 x  4');
    expect(m.colors.get(71).value).toBe('#A0A5A9');
    expect(m.colors.get(71).bricklink).toBe(86);
    expect(m.colors.get(47).alpha).toBe(128);
  });
  it('follows "~Moved to" aliases for names and the parts list', async () => {
    const mv = await loadModel(
      '0 FILE a.ldr\n1 0 0 0 0 1 0 0 0 1 0 0 0 1 old.dat\n1 0 0 -8 0 1 0 0 0 1 0 0 0 1 new.dat\n0 NOFILE\n' +
        '0 FILE old.dat\n0 ~Moved to new\n0 !LDRAW_ORG Part UPDATE 2020-01\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 new.dat\n0 NOFILE\n' +
        '0 FILE new.dat\n0 Technic Bush 1/2 Smooth\n0 !LDRAW_ORG Part\n0 NOFILE\n',
    );
    expect(mv.canonical('old.dat')).toBe('new.dat');
    expect(mv.partName('old.dat')).toBe('Technic Bush 1/2 Smooth');
    const rows = buildPartRows(mv.flatten(), { colors: mv.colors, partName: mv.partName, canonical: mv.canonical });
    expect(rows.map((r) => [r.ldrawId, r.qty])).toEqual([['new', 2]]);
  });
  it('reports parts missing from the packed file', async () => {
    const bad = await loadModel('0 FILE a.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 nope.dat\n');
    expect([...bad.missing.keys()]).toEqual(['nope.dat']);
  });
});

describe('colors', () => {
  it('falls back to the built-in table, direct colors and an unknown marker', () => {
    const c = new ColorTable();
    expect(c.get(4).name).toBe('Red');
    expect(c.get(0x2ff0000).value).toBe('#FF0000');
    expect(c.get(99999).name).toMatch(/Unknown/);
  });
  it('knows the codes parts use inside their own files, such as rubber tires and metal contacts', () => {
    const c = new ColorTable();
    expect(c.get(256)).toMatchObject({ name: 'Rubber Black', value: '#1B2A34', edge: '#808080' });
    expect(c.get(494)).toMatchObject({ name: 'Electric Contact Alloy', value: '#D0D0D0' });
    expect(c.get(495).value).not.toBe('#FF00FF');
    expect(c.get(4).bricklink).toBe(5);
  });
});

describe('parts list and export', async () => {
  const m = await loadModel(fx('small-cart.mpd'));
  const rows = buildPartRows(m.flatten(), { colors: m.colors, partName: m.partName });
  it('counts by part and color', () => {
    expect(rows.map((r) => [r.ldrawId, r.color, r.qty])).toEqual([
      ['3001', 4, 2],
      ['3001', 71, 2],
      ['3003', 15, 2],
      ['3024', 47, 3],
    ]);
    expect(rows.every((r) => !r.partMapped)).toBe(true);
  });
  it('writes BrickLink wanted-list XML', () => {
    const xml = toBrickLinkXml(rows.slice(0, 1));
    expect(xml).toBe(
      '<INVENTORY>\n  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>3001</ITEMID>\n    <COLOR>5</COLOR>\n    <MINQTY>2</MINQTY>\n  </ITEM>\n</INVENTORY>\n',
    );
  });
  it('omits COLOR and notes it when there is no BrickLink color', () => {
    const xml = toBrickLinkXml([{ ...rows[0], bricklinkColor: null, colorName: 'Odd <color>' }]);
    expect(xml).not.toContain('<COLOR>');
    expect(xml).toContain('<REMARKS>LDraw color 4 Odd &lt;color&gt;: no BrickLink color</REMARKS>');
  });
  it('uses data/part-map.json when given', () => {
    const r = buildPartRows(m.flatten(), {
      colors: m.colors,
      partName: m.partName,
      partMap: { parts: { '3024': ['3024', '3024x'] }, colors: { '47': [32, 12, 'Trans-Clear'] } },
    }).find((x) => x.ldrawId === '3024')!;
    expect([r.bricklinkId, r.bricklinkColor, r.colorName, r.partMapped, r.colorMapped]).toEqual(['3024x', 12, 'Trans-Clear', true, true]);
  });
  it('writes CSV with quoting', () => {
    const csv = toCsv([{ ...rows[0], name: 'Brick, "big"' }]);
    expect(csv.split('\r\n')[1]).toBe('3001,"Brick, ""big""",4,Red,2,3001,5,3001,no,no');
  });
});

describe('diff', async () => {
  const a = await loadModel(fx('small-cart.mpd'));
  const b = await loadModel(fx('small-cart-v2.mpd'));
  const d = diffParts(a.flatten(), b.flatten());
  it('finds added, removed, moved and recolored parts', () => {
    expect(d.counts).toEqual({ same: 6, added: 1, removed: 1, moved: 1, recolored: 1 });
    const moved = d.entries.find((e) => e.kind === 'moved')!;
    expect(moved.b!.part).toBe('3001.dat');
    expect(moved.distance).toBeCloseTo(20);
    expect(d.entries.find((e) => e.kind === 'recolored')!.b!.color).toBe(1);
    expect(d.entries.find((e) => e.kind === 'added')!.b!.matrix[1]).toBe(-72);
  });
  it('is empty for identical models', () => {
    const same = diffParts(a.flatten(), a.flatten());
    expect(same.counts.same).toBe(9);
    expect(same.entries.every((e) => e.kind === 'same')).toBe(true);
  });
  it('pairs moved parts by shortest distance', () => {
    const mk = (id: number, x: number) => ({ ...a.flatten()[0], id, matrix: Float64Array.of(x, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1) });
    const r = diffParts([mk(0, 0), mk(1, 100)], [mk(0, 102), mk(1, 3)]);
    expect(r.entries.filter((e) => e.kind === 'moved').map((e) => e.distance)).toEqual([2, 3]);
  });
});

describe('check.json', () => {
  it('reads a brick check v1 report', () => {
    const c = readCheck(JSON.parse(fx('small-cart.check.json')));
    expect([c.ok, c.checker, c.blocking, c.warnings]).toEqual([false, 'brick 0.1.0, inset 0.5 LDU', 1, 2]);
    expect(c.levels.map((l) => [l.id, l.status, l.items.length])).toEqual([
      ['L1', 'pass', 0],
      ['L2', 'fail', 1],
      ['L3', 'warn', 1],
      ['L4', 'skip', 0],
      ['step', 'warn', 1],
      ['pool', 'skip', 0],
    ]);
    const col = c.levels[1].items[0];
    expect([col.severity, col.code, col.where]).toEqual(['error', 'collision', undefined]);
    expect(col.refs).toEqual([
      { id: 7, part: '3024.dat', color: 47, file: 'cab.ldr', line: 28 },
      { id: 8, part: '3024.dat', color: 47, file: 'cab.ldr', line: 29 },
    ]);
    const st = c.levels[4].items[0];
    expect([st.severity, st.model, st.step, st.where]).toEqual(['warning', 'cab.ldr', 1, 'cab.ldr · step 1']);
    expect(c.levels[3].note).toMatch(/Rebrickable/);
    expect(c.levels[1].stats?.collisions).toBe(1);
  });
  it('accepts level arrays, top-level keys and tagged warnings', () => {
    const c = readCheck({
      L1: true,
      L2: { pass: false, errors: ['3001.dat collides with 3003.dat'] },
      warnings: [{ level: 'pool', message: '2 x 3001 over the pool' }],
    });
    expect(c.levels.map((l) => l.status)).toEqual(['pass', 'fail', 'unknown', 'unknown', 'unknown', 'warn']);
    expect(c.ok).toBe(false);
    const d = readCheck({ levels: [{ id: 'L3', status: 'failed', floating: [{ message: 'floating', part: '3024.dat' }] }] });
    expect(d.levels[2].status).toBe('fail');
    expect(d.levels[2].items[0].severity).toBe('error');
  });
  it('copes with junk', () => {
    expect(readCheck(null).ok).toBeNull();
    expect(readCheck('x').levels.every((l) => l.status === 'unknown')).toBe(true);
  });
});

describe('settings and token expiry', () => {
  const mem = (): KV => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  it('round-trips and trims', () => {
    const s = mem();
    expect(loadSettings(s).repo).toBe('jarretmorton/AlphaBrick-Builds');
    saveSettings(s, { repo: ' a/b ', token: ' t ', branch: '', device: ' phone ', tokenExpires: '2027-01-01' });
    expect(loadSettings(s)).toEqual({ repo: 'a/b', token: 't', branch: '', device: 'phone', tokenExpires: '2027-01-01' });
  });
  it('classifies expiry', () => {
    const now = new Date('2026-12-12T15:00:00Z');
    expect(tokenExpiry('', now).state).toBe('unknown');
    expect(tokenExpiry('2026-12-11', now)).toMatchObject({ state: 'expired', days: -1 });
    expect(tokenExpiry('2026-12-12', now).state).toBe('today');
    expect(tokenExpiry('2026-12-19', now)).toMatchObject({ state: 'soon', days: 7 });
    expect(tokenExpiry('2027-03-12', now)).toMatchObject({ state: 'ok', days: 90 });
  });
});

describe('GitHub client', () => {
  const resp = (status: number, body: string, headers: Record<string, string> = {}) => new Response(status === 304 ? null : body, { status, headers });
  const client = (handler: (url: string, init?: RequestInit) => Response, cache = new MemoryTextCache()) =>
    new GitHubClient({ repo: 'me/builds', token: 'tok', branch: 'main' }, { fetch: async (u, i) => handler(u, i), cache });

  it('reads raw file text with the token and ref', async () => {
    let seen: { url: string; headers: Record<string, string> } | null = null;
    const c = client((url, init) => {
      seen = { url, headers: init!.headers as Record<string, string> };
      return resp(200, 'hello', { etag: '"e1"' });
    });
    expect(await c.text('models/rover/packed.mpd')).toBe('hello');
    expect(seen!.url).toBe('https://api.github.com/repos/me/builds/contents/models/rover/packed.mpd?ref=main');
    expect(seen!.headers.Authorization).toBe('Bearer tok');
    expect(seen!.headers.Accept).toBe('application/vnd.github.raw+json');
  });
  it('revalidates with the ETag and reuses cached text on 304', async () => {
    const cache = new MemoryTextCache();
    let n = 0;
    const c = client((_u, init) => {
      n++;
      const h = init!.headers as Record<string, string>;
      return h['If-None-Match'] === '"e1"' ? resp(304, '') : resp(200, 'body', { etag: '"e1"' });
    }, cache);
    expect(await c.text('a.mpd')).toBe('body');
    expect(await c.text('a.mpd')).toBe('body');
    expect(n).toBe(2);
  });
  it('returns null for a missing file', async () => {
    expect(await client(() => resp(404, '{"message":"Not Found"}')).text('x')).toBeNull();
  });
  it('explains a rejected token', async () => {
    const e = await client(() => resp(401, '{"message":"Bad credentials"}')).text('x').catch((e) => e);
    expect(e).toBeInstanceOf(GitHubError);
    expect(e.kind).toBe('unauthorized');
    expect(e.message).toMatch(/expired, been revoked/);
  });
  it('separates rate limits from missing permission', async () => {
    const rl = await client(() => resp(403, '{}', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' })).list('models').catch((e) => e);
    expect(rl.kind).toBe('rate-limited');
    const fb = await client(() => resp(403, '{"message":"Resource not accessible by personal access token"}')).list('models').catch((e) => e);
    expect(fb.kind).toBe('forbidden');
    expect(fb.message).toMatch(/Contents/);
  });
  it('explains a repo the token cannot see', async () => {
    const e = await client(() => resp(404, '{}')).repoInfo().catch((e) => e);
    expect(e.kind).toBe('not-found');
    expect(e.message).toMatch(/repository access/);
  });
  it('reuses cached text on a 304 as browsers give it, with an empty body rather than none', async () => {
    const cache = new MemoryTextCache();
    await cache.put('https://api.github.com/repos/me/builds/contents/a.txt?ref=main#me/builds', 'saved', '"e1"');
    const c = client(() => Object.defineProperty(new Response(''), 'status', { value: 304 }), cache);
    expect(await c.text('a.txt')).toBe('saved');
  });
  it('gives up when GitHub never answers, or stops partway', async () => {
    const hang = (init?: RequestInit) => new Promise<never>((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)));
    const late = (fetch: (u: string, i?: RequestInit) => Promise<Response>) => new GitHubClient({ repo: 'me/builds', token: 'tok', branch: 'main' }, { fetch, timeoutMs: 20 });
    const stalled = late(async (_u, i) => new Response(new ReadableStream({ start: (c) => void hang(i).catch((e) => c.error(e)) })));
    for (const client of [late((_u, i) => hang(i)), stalled])
      await expect(client.text('a.txt')).rejects.toMatchObject({ kind: 'network', message: expect.stringContaining('didn’t answer in time. Check') });
    await expect(late((_u, i) => hang(i)).createFile('main', 'a', new Uint8Array(1), 'm')).rejects.toThrow('may still have gone through');
  });

  it('refuses without a token and flags network failures', async () => {
    const none = await new GitHubClient({ repo: 'a/b', token: '' }).text('x').catch((e) => e);
    expect(none.kind).toBe('no-token');
    const net = await client(() => {
      throw new TypeError('Failed to fetch');
    }).text('x').catch((e) => e);
    expect(net.kind).toBe('network');
  });
  it('lists commits and marks bot commits', async () => {
    const c = client((url) => {
      expect(url).toContain('/commits?path=models%2Frover&per_page=30&sha=main');
      return resp(200, JSON.stringify([
        { sha: 's2', commit: { message: 'Generated: check.json', author: { name: 'github-actions[bot]', date: 'd2' } }, author: { login: 'github-actions[bot]', type: 'Bot' } },
        { sha: 's1', commit: { message: 'rover: add beams', author: { name: 'Claude', date: 'd1' } }, author: null },
      ]));
    });
    const l = await c.commits('models/rover');
    expect(l.map((x) => [x.sha, x.bot])).toEqual([['s2', true], ['s1', false]]);
  });
});
