import { readFileSync } from 'node:fs';
import { parseLDraw } from '@alphabrick/core';
import { describe, expect, it } from 'vitest';
import { decodeText, encodeText, fromBase64, GitHubClient, GitHubError, toBase64 } from '../src/lib/github.ts';
import { LibrarySource } from '../src/lib/library.ts';
import { loadModel } from '../src/lib/model.ts';
import { makeIndex, searchParts, sizes, suggestAlternates } from '../src/lib/part-index.ts';
import { saveSwaps } from '../src/lib/save.ts';
import {
  applySwaps,
  isImported,
  nextVersionSlug,
  readAlternates,
  readSources,
  saveMode,
  setLinePart,
  swapMessage,
  SwapError,
  targetsFor,
  versionBuildYaml,
  type Swap,
} from '../src/lib/swap.ts';

const fx = (n: string) => readFileSync(new URL(`../test-fixtures/${n}`, import.meta.url), 'utf8');
/** small-cart.mpd is packed (color lines, parts inline); model.mpd is just its two model files. */
const packed = fx('small-cart.mpd');
const modelText = packed.slice(packed.indexOf('0 FILE small-cart.ldr'), packed.indexOf('0 FILE parts/3001.dat'));

describe('setLinePart', () => {
  it('replaces only the part, keeping spacing and line ending', () => {
    expect(setLinePart('1  71 -40 0 0 1 0 0 0 1 0 0 0 1   3001.dat\r', '3002.dat')).toBe('1  71 -40 0 0 1 0 0 0 1 0 0 0 1   3002.dat\r');
    expect(setLinePart('  1 4 0 0 0 1 0 0 0 1 0 0 0 1 s\\weird name.dat', '3003.dat')).toBe('  1 4 0 0 0 1 0 0 0 1 0 0 0 1 3003.dat');
  });
  it('refuses other lines', () => {
    expect(() => setLinePart('0 STEP', '3001.dat')).toThrow(SwapError);
  });
});

describe('applySwaps', () => {
  const doc = parseLDraw(packed, 'packed.mpd');
  const main = doc.files.get(doc.main)!;
  const cab = doc.files.get('cab.ldr')!;

  it('finds packed lines in model.mpd by file and ordinal, though line numbers differ', () => {
    const swaps: Swap[] = [
      { to: '3002.dat', targets: targetsFor(doc, [{ file: doc.main, ref: main.refs[2] }]) },
      { to: '3070b.dat', targets: targetsFor(doc, cab.refs.slice(2, 4).map((ref) => ({ file: 'cab.ldr', ref }))) },
    ];
    expect(main.refs[2].line).not.toBe(parseLDraw(modelText).files.get('small-cart.ldr')!.refs[2].line);
    const r = applySwaps(modelText, swaps);
    const out = r.text.split('\n');
    expect(r.lines).toHaveLength(3);
    expect(out[r.lines[0] - 1]).toBe('1 4 -40 -24 0 1 0 0 0 1 0 0 0 1 3002.dat');
    expect(out.filter((l) => l.endsWith('3070b.dat'))).toEqual(['1 47 -10 -8 0 1 0 0 0 1 0 0 0 1 3070b.dat', '1 47 10 -8 0 1 0 0 0 1 0 0 0 1 3070b.dat']);
    // everything else unchanged
    expect(out.filter((l, i) => l !== modelText.split('\n')[i])).toHaveLength(3);
  });

  it('follows a line that moved, and refuses one that changed', () => {
    const t = targetsFor(doc, [{ file: doc.main, ref: main.refs[3] }]);
    const moved = modelText.replace('1 71 -40 0 0', '1 71 -40 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n0 // a new comment\n1 71 -80 0 0');
    const r = applySwaps(moved, [{ to: '3002.dat', targets: t }]);
    expect(r.text).toContain('1 4 40 -24 0 1 0 0 0 1 0 0 0 1 3002.dat');
    const changed = modelText.replace('1 4 40 -24 0', '1 4 40 -32 0');
    expect(() => applySwaps(changed, [{ to: '3002.dat', targets: t }])).toThrow(/not where it was/);
  });

  it('writes a commit message in parts terms', () => {
    const swaps: Swap[] = [{ to: '3070b.dat', targets: targetsFor(doc, cab.refs.slice(2, 4).map((ref) => ({ file: 'cab.ldr', ref }))) }];
    expect(swapMessage('cart', swaps, (c) => (c === 47 ? 'Trans_Clear' : '?'))).toBe('cart: swap 2x 3024 -> 3070b (trans_clear)');
  });
});

describe('build.yaml', () => {
  const yaml = `title: Alphy
status: draft
locked: false
pool: ["45678-1"]
sources: ["refs/a.jpg", "refs/b.jpg"]
alternates:
  "3023": ["3024 plate 1 x 1: shorter legs", "3004 brick 1 x 2"]
  99780: [99781, '3956 bracket 2 x 2']   # base
notes: |
  hello
`;
  it('reads alternates with notes', () => {
    const a = readAlternates(yaml);
    expect(a.get('3023')).toEqual([
      { part: '3024', note: 'plate 1 x 1: shorter legs' },
      { part: '3004', note: 'brick 1 x 2' },
    ]);
    expect(a.get('99780')).toEqual([
      { part: '99781', note: '' },
      { part: '3956', note: 'bracket 2 x 2' },
    ]);
    expect(readAlternates('title: x\n').size).toBe(0);
  });
  it('reads sources in flow and block form', () => {
    expect(readSources(yaml)).toEqual(['refs/a.jpg', 'refs/b.jpg']);
    expect(readSources('sources:\n  - "refs/Serpent Island Submitted.io"\n  - x.jpg\nnotes: y')).toEqual(['refs/Serpent Island Submitted.io', 'x.jpg']);
    expect(readSources('sources: []')).toEqual([]);
  });
  it('saves photo builds in place; locked and imported models as a new version', () => {
    expect(saveMode({ sources: ['refs/a.jpg'] }).mode).toBe('in-place');
    expect(saveMode({ sources: ['models/alphy'] }).mode).toBe('in-place');
    expect(saveMode({ locked: true }).mode).toBe('new-version');
    expect(isImported({ sources: ['refs/Serpent Island Submitted.io'] })).toBe(true);
    expect(isImported({ sources: ['https://library.ldraw.org/omr/sets/295'] })).toBe(true);
  });
  it('names the next free version and writes its build.yaml', () => {
    expect(nextVersionSlug('serpent-island', ['serpent-island'])).toBe('serpent-island-v2');
    expect(nextVersionSlug('serpent-island', ['serpent-island-v2', 'serpent-island-v3'])).toBe('serpent-island-v4');
    expect(nextVersionSlug('rover-v2', ['rover-v3'])).toBe('rover-v4');
    const y = versionBuildYaml(yaml, 'alphy', 'Alphy', 'Changes: swap 3023 -> 3024.', '2026-12-13');
    expect(y).toContain('status: draft');
    expect(y).toContain('locked: false');
    expect(y).toContain('pool: ["45678-1"]');
    expect(y).toContain('sources: ["models/alphy"]');
    expect(readSources(y)).toEqual(['models/alphy']);
  });
});

describe('part index', () => {
  const idx = makeIndex({
    parts: {
      '3023': ['Plate 1 x 2'],
      '3023a': ['Plate 1 x 2 with Flat Pin'],
      '3024': ['Plate 1 x 1'],
      '3623': ['Plate 1 x 3'],
      '3004': ['Brick 1 x 2'],
      '3069b': ['Tile 1 x 2 with Groove'],
      '2540': ['Plate 1 x 2 with Handle'],
      '3011': ['Duplo Brick 2 x 4', 'Duplo'],
      '32316': ['Technic Beam 5'],
    },
  });
  it('searches by number and words', () => {
    expect(searchParts(idx, '3023').map((p) => p.id)).toEqual(['3023', '3023a']);
    expect(searchParts(idx, 'plate 1 x 2').map((p) => p.id)).toEqual(['3023', '2540', '3023a']);
    expect(searchParts(idx, 'plate 1x2 handle').map((p) => p.id)).toEqual(['2540']);
    expect(searchParts(idx, '1 x 1').map((p) => p.id)).toEqual(['3024']);
    expect(searchParts(idx, '  ')).toEqual([]);
  });
  it('reads sizes', () => {
    expect(sizes('Bracket 1 x 2 - 2 x 2 Up')).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });
  it('suggests a mix: same number family, same size, other categories, nearby sizes', () => {
    const s = suggestAlternates(idx, '3023.dat');
    const ids = s.map((x) => x.id);
    expect(ids.slice(0, 3)).toEqual(['3023a', '2540', '3004']);
    expect(ids).toEqual(expect.arrayContaining(['3024', '3623']));
    expect(ids).toContain('3069b');
    expect(ids).not.toContain('3011'); // Duplo is not suggested for System parts
    expect(ids).not.toContain('3023');
    expect(suggestAlternates(idx, 'nope.dat')).toEqual([]);
  });
});

describe('text encoding', () => {
  it('round-trips UTF-8 and Latin-1 bytes unchanged', () => {
    const utf = encodeText('0 Author: Ø ü\n', 'utf-8');
    expect(decodeText(utf)).toEqual({ text: '0 Author: Ø ü\n', encoding: 'utf-8' });
    const latin = new Uint8Array([0x30, 0x20, 0xd8, 0x80, 0x9f, 0x0a]);
    const d = decodeText(latin);
    expect(d.encoding).toBe('latin1');
    expect([...encodeText(d.text, d.encoding)]).toEqual([...latin]);
    expect([...fromBase64(toBase64(latin))]).toEqual([...latin]);
  });
});

describe('model.setPart', () => {
  it('fetches a new part from the library only once swaps are on, and shows it', async () => {
    const seen: string[] = [];
    const lib = new LibrarySource('https://lib.test/ldraw', async (u) => {
      seen.push(u);
      if (u.endsWith('parts/3002.dat')) return new Response('0 Brick  2 x  3\n1 16 0 12 0 30 0 0 0 12 0 0 0 20 box.dat\n');
      return new Response('', { status: 404 });
    });
    const m = await loadModel(packed, 'packed.mpd', { library: lib });
    expect(seen).toEqual([]);
    const ref = m.doc.files.get(m.doc.main)!.refs[0];
    expect(await m.setPart([ref], '3002.dat')).toBe(true);
    expect(seen).toEqual(['https://lib.test/ldraw/parts/3002.dat']); // box.dat is in the packed file
    expect(m.flatten()[0].part).toBe('3002.dat');
    expect(m.partName('3002.dat')).toBe('Brick  2 x  3');
    expect(await m.setPart([ref], 'nothere.dat')).toBe(false);
  });

  it('takes files the mirror lacks from the app itself, and does without when it ships none', async () => {
    const seen: string[] = [];
    const make = (index: Response) => {
      seen.length = 0;
      const lib = new LibrarySource('https://lib.test/ldraw', async (u) => {
        seen.push(u);
        return u.endsWith('index.json') ? index : new Response('0 part\n');
      });
      lib.enabled = true;
      lib.site = 'https://app.test/ldraw/';
      return lib;
    };
    const lib = make(new Response('["parts/3023b.dat"]'));
    await lib.read('parts/3023b.dat');
    await lib.read('parts/3001.dat');
    expect(seen).toEqual(['https://app.test/ldraw/index.json', 'https://app.test/ldraw/parts/3023b.dat', 'https://lib.test/ldraw/parts/3001.dat']);
    expect(await make(new Response('', { status: 404 })).read('parts/3023b.dat')).toBe('0 part\n');
    expect(seen).toEqual(['https://app.test/ldraw/index.json', 'https://lib.test/ldraw/parts/3023b.dat']);
  });
});

describe('saveSwaps', () => {
  const b64 = (s: string) => toBase64(new TextEncoder().encode(s));
  const doc = parseLDraw(packed, 'packed.mpd');
  const swaps: Swap[] = [{ to: '3002.dat', targets: targetsFor(doc, [{ file: doc.main, ref: doc.files.get(doc.main)!.refs[0] }]) }];

  function server(opts: { yaml: string; conflicts?: number; readOnly?: boolean; models?: string[] }) {
    const calls: { method: string; url: string; body?: any }[] = [];
    let heads = 0;
    let conflicts = opts.conflicts ?? 0;
    const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
    const fetch = async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      const u = new URL(url);
      const p = u.pathname.replace('/repos/me/builds', '');
      if (p === '/git/ref/heads/main') return json({ object: { sha: `head${++heads}` } });
      if (p === '/contents/models/cart/model.mpd') return json({ type: 'file', sha: 'm1', encoding: 'base64', content: b64(modelText) });
      if (p === '/contents/models/cart/build.yaml') return json({ type: 'file', sha: 'y1', encoding: 'base64', content: b64(opts.yaml) });
      if (p === '/contents/models') return json((opts.models ?? ['cart']).map((name) => ({ name, path: `models/${name}`, type: 'dir', sha: 'd', size: 0 })));
      if (p.startsWith('/git/commits/')) return json({ tree: { sha: 'tree0' } });
      if (method === 'POST' && opts.readOnly) return json({ message: 'Resource not accessible by personal access token' }, 403);
      if (p === '/git/blobs') return json({ sha: `blob${calls.length}` }, 201);
      if (p === '/git/trees') return json({ sha: 'tree1' }, 201);
      if (p === '/git/commits') return json({ sha: 'c0ffee123456' }, 201);
      if (p === '/git/refs/heads/main') return conflicts-- > 0 ? json({ message: 'Update is not a fast forward' }, 422) : json({ object: { sha: 'c0ffee123456' } });
      return json({ message: 'Not Found' }, 404);
    };
    const client = new GitHubClient({ repo: 'me/builds', token: 'tok', branch: 'main' }, { fetch });
    return { client, calls };
  }
  const blobText = (c: { body?: any }) => new TextDecoder().decode(fromBase64(c.body.content));

  it('commits model.mpd in place for an unlocked photo build', async () => {
    const { client, calls } = server({ yaml: 'title: Cart\nlocked: false\nsources: ["refs/cart.jpg"]\n' });
    const r = await saveSwaps(client, 'cart', swaps, () => 'Light_Bluish_Grey');
    expect(r).toMatchObject({ commit: 'c0ffee123456', slug: 'cart', mode: 'in-place' });
    expect(r.message.split('\n')[0]).toBe('cart: swap 3001 -> 3002 (light_bluish_grey)');
    const blobs = calls.filter((c) => c.url.endsWith('/git/blobs'));
    expect(blobs).toHaveLength(1);
    expect(blobText(blobs[0])).toContain('1 71 -40 0 0 1 0 0 0 1 0 0 0 1 3002.dat');
    expect(calls.find((c) => c.url.endsWith('/git/trees'))!.body.tree[0]).toMatchObject({ path: 'models/cart/model.mpd', mode: '100644' });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ sha: 'c0ffee123456', force: false });
  });

  it('saves a locked or imported model as a new draft folder and never touches the original', async () => {
    const { client, calls } = server({ yaml: 'title: Cart\nlocked: true\npool: []\nsources: ["refs/cart.io"]\n', models: ['cart', 'cart-v2'] });
    const r = await saveSwaps(client, 'cart', swaps, () => 'Light_Bluish_Grey', { today: '2026-12-13' });
    expect(r).toMatchObject({ slug: 'cart-v3', mode: 'new-version' });
    const paths = calls.find((c) => c.url.endsWith('/git/trees'))!.body.tree.map((t: any) => t.path);
    expect(paths).toEqual(['models/cart-v3/model.mpd', 'models/cart-v3/build.yaml']);
    const yaml = blobText(calls.filter((c) => c.url.endsWith('/git/blobs'))[1]);
    expect(yaml).toContain('sources: ["models/cart"]');
    expect(yaml).toContain('locked: false');
    expect(r.message).toMatch(/^cart-v3: new version of cart; swap 3001 -> 3002/);
  });

  it('starts over when the branch moved, then gives up', async () => {
    const one = server({ yaml: 'locked: false\n', conflicts: 1 });
    expect((await saveSwaps(one.client, 'cart', swaps, () => 'x')).commit).toBe('c0ffee123456');
    expect(one.calls.filter((c) => c.url.endsWith('/git/ref/heads/main'))).toHaveLength(2);
    const many = server({ yaml: 'locked: false\n', conflicts: 5 });
    await expect(saveSwaps(many.client, 'cart', swaps, () => 'x')).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('says plainly when the token is read-only', async () => {
    const { client } = server({ yaml: 'locked: false\n', readOnly: true });
    const err = await saveSwaps(client, 'cart', swaps, () => 'x').catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.kind).toBe('read-only');
    expect(err.message).toMatch(/read-only.*Contents read and write/);
  });
});
