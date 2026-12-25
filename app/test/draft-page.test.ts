// @vitest-environment happy-dom
/**
 * The shared draft in the page: the palette adds a part and it saves by
 * itself, a part pushed by Claude appears next to it, Undo takes back only
 * our own, and finishing puts the draft on main.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettings } from '../src/lib/settings.ts';
import { FakeGitHub } from './fake-github.ts';

vi.mock('../src/viewer/view3d.ts', () => ({
  // no WebGL here: a view that does nothing, so the page's own edit code runs
  View3D: class {
    onPick = null;
    onFrame = null;
    onTheme = null;
    applyRender() {}
    setModel() {}
    fit() {}
    reveal() {}
    setInsetRight() {}
    requestRender() {}
    renderNow() {}
    dispose() {}
  },
}));
const { ModelPage } = await import('../src/ui/model-page.ts');

const FILE = 'models/cart/model.mpd';
const DRAFT = 'drafts/cart';
const BOX = '3 16 -20 0 -10 20 0 -10 20 8 10\n';
const MODEL = '0 FILE cart.ldr\n0 cart\n1 15 0 0 0 1 0 0 0 1 0 0 0 1 3020.dat\n';
const PACKED = `${MODEL}0 FILE 3020.dat\n0 Plate  2 x  4\n0 !LDRAW_ORG Part\n${BOX}`;
const refs = (t: string | null) => (t ?? '').split('\n').filter((l) => /^1 /.test(l)).map((l) => l.split(/\s+/).pop());

let gh: FakeGitHub;
let page: InstanceType<typeof ModelPage> | null = null;

async function until(what: string, cond: () => unknown, ms = 8000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.includes(text)) as HTMLButtonElement;

describe('the shared draft in the page', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    gh = new FakeGitHub({ [FILE]: MODEL, 'models/cart/packed.mpd': PACKED, 'models/cart/build.yaml': 'title: Cart\nstatus: draft\nlocked: false\n' });
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('Worker', class { postMessage() {} terminate() {} });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).startsWith('https://api.github.com/')) return gh.fetch(url, init);
      if (/\/parts\/(3001|3022)\.dat$/.test(url)) return new Response(`0 Brick\n0 !LDRAW_ORG Part\n${BOX}`);
      return new Response('', { status: 404 });
    });
  });
  afterEach(() => {
    page?.dispose();
    page = null;
    vi.unstubAllGlobals();
  });

  it('adds from the palette, shows a pushed part, undoes only its own, and finishes', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    button('Add part').click();
    await until('the palette lists parts', () => document.querySelector('.palette .pk-row'));
    const search = document.querySelector('.palette input[type=search]') as HTMLInputElement;
    search.value = '3001';
    search.dispatchEvent(new Event('input'));
    (document.querySelector('.palette .pk-row[data-part="3001"]') as HTMLElement).click();
    await until('it saves by itself', () => refs(gh.read(DRAFT, FILE)).includes('3001.dat'));
    expect(refs(gh.read('main', FILE))).toEqual(['3020.dat']);

    const theirs = `${gh.read(DRAFT, FILE)!.trimEnd()}\n1 4 200 0 0 1 0 0 0 1 0 0 0 1 3022.dat\n`;
    gh.push(DRAFT, FILE, theirs, 'cart: add 3022');
    const p = page as unknown as { draftText: string };
    await until('the pushed part shows', () => refs(p.draftText).includes('3022.dat'));

    button('Undo').click();
    expect(refs(p.draftText)).toEqual(['3020.dat', '3022.dat']);
    await until('the undo saves', () => !refs(gh.read(DRAFT, FILE)).includes('3001.dat'));
    button('Save finished').click();
    await until('main has the draft', () => refs(gh.read('main', FILE)).length === 2);
    expect(gh.read('main', FILE)).toBe(gh.read(DRAFT, FILE));
  }, 30_000);

  it('never places a part where it would clash, whichever spot or turn is asked for', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    button('Add part').click();
    await until('the palette opens', () => document.querySelector('.palette'));
    const p = page as any;
    await p.model.resolver.loadTree('3001.dat');
    const { nextRotation } = await import('../src/lib/connect.ts');
    const at = (x: number, key: string, quarter: number) => ({ local: [], world: [x, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], key, quarter, links: 1, collides: false, score: 0 });
    const xs = () => (p.draftText as string).split('\n').filter((l) => l.endsWith('3001.dat')).map((l) => Number(l.split(' ')[2]));
    const blocked = new Set([200, 400, 500]);
    p.connectLib = { nextRotation };
    p.collider = (a: { matrix: number[] }) => blocked.has(a.matrix[0]);
    // 400 is the first spot's quarter turn, 500 its half turn, 600 its three-quarter turn
    p.adding = { id: '3001', color: 4, at: -1, list: [at(100, 'a', 0), at(200, 'b', 0), at(300, 'c', 0), at(400, 'a', 1), at(500, 'a', 2), at(600, 'a', 3)] };
    p.placeAt(0);
    expect(xs()).toEqual([100]);
    button('Rotate 90°').click();
    expect(xs()).toEqual([600]);
    button('Other spot').click();
    expect(xs()).toEqual([100]);
    button('Other spot').click();
    expect(xs()).toEqual([300]);
    for (const x of [100, 300, 600]) blocked.add(x);
    button('Other spot').click();
    expect(xs()).toEqual([]);
    expect(document.querySelector('.pal-status')!.textContent).toContain('No free spot');
  }, 30_000);
});
