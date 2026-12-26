// @vitest-environment happy-dom
/**
 * The Color tool: color line edits (one undo stack, one save), scope,
 * submodels placed more than once, color 16, read-only colors, the grouped
 * list with produced colors first, and match mode in the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLDraw, type PartInstance } from '@alphabrick/core';
import { colorWarnings, groupColors, l4Warning, lineUses, readOnlyColor, sameColorRefs, sharedSubmodels, type PickColor } from '../src/lib/color-edit.ts';
import { colorKey, colorShard } from '../src/lib/color-shard.ts';
import { ColorTable } from '../src/lib/colors.ts';
import { fromBase64, GitHubClient, toBase64 } from '../src/lib/github.ts';
import { loadModel } from '../src/lib/model.ts';
import { saveEdits } from '../src/lib/save.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { applyEdits, editKind, editSummary, setLineColor, targetsFor, type LineEdit } from '../src/lib/swap.ts';

vi.mock('../src/viewer/view3d.ts', () => ({
  // no WebGL here: a view that does nothing, so the page's own edit code runs
  View3D: class {
    onPick = null;
    onFrame = null;
    onTheme = null;
    applyRender() {}
    setModel() {}
    fit() {}
    setInsetRight() {}
    requestRender() {}
    renderNow() {}
    dispose() {}
  },
}));
const { ModelPage } = await import('../src/ui/model-page.ts');

async function until(cond: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A cart: four white 3023 on the base, a wheel submodel placed twice (one line in color 16), and an edge-colored line. */
const MODEL = [
  '0 FILE cart.ldr', // 1
  '0 cart',
  '1 15 0 0 0 1 0 0 0 1 0 0 0 1 3023.dat', // 3
  '1 15 20 0 0 1 0 0 0 1 0 0 0 1 3023.dat',
  '1 15 40 0 0 1 0 0 0 1 0 0 0 1 3023.dat',
  '1 15 60 0 0 1 0 0 0 1 0 0 0 1 3023.dat',
  '1 4 0 -8 0 1 0 0 0 1 0 0 0 1 3001.dat', // 7
  '1 0 0 0 40 1 0 0 0 1 0 0 0 1 wheel.ldr',
  '1 0 0 0 -40 1 0 0 0 1 0 0 0 1 wheel.ldr',
  '1 24 0 -32 0 1 0 0 0 1 0 0 0 1 3024.dat', // 10
  '0 FILE wheel.ldr', // 11
  '0 wheel',
  '1 16 0 0 0 1 0 0 0 1 0 0 0 1 3024.dat', // 13
  '1 72 0 8 0 1 0 0 0 1 0 0 0 1 3024.dat', // 14
  '',
].join('\n');

const LIST: PickColor[] = [
  { code: 0, name: 'Black', value: '#1B2A34', group: 'solid' },
  { code: 4, name: 'Red', value: '#B40000', group: 'solid' },
  { code: 15, name: 'White', value: '#F4F4F4', group: 'solid' },
  { code: 72, name: 'Dark Bluish Grey', value: '#646464', group: 'solid' },
  { code: 47, name: 'Trans Clear', value: '#FCFCFC', group: 'transparent', alpha: 128 },
  { code: 383, name: 'Chrome Silver', value: '#CECECE', group: 'chrome-metallic' },
  { code: 256, name: 'Rubber Black', value: '#212121', group: 'other' },
];
const names = new ColorTable();
const name = (c: number) => names.get(c).name;

describe('color line edits', () => {
  const doc = parseLDraw(MODEL, 'model.mpd');
  const main = doc.files.get(doc.main)!;
  const wheel = doc.files.get('wheel.ldr')!;
  const edit = (file: string, ref: (typeof main.refs)[0], color: number, part = ref.file): LineEdit => ({
    target: targetsFor(doc, [{ file, ref }])[0],
    part,
    matrix: ref.matrix,
    deleted: false,
    color,
  });

  it('rewrites only the color field; a swap and a color change go together', () => {
    const r = applyEdits(MODEL, [edit(doc.main, main.refs[0], 72), edit(doc.main, main.refs[4], 0, '3002.dat')]);
    const out = r.text.split('\n');
    expect(out[2]).toBe('1 72 0 0 0 1 0 0 0 1 0 0 0 1 3023.dat');
    expect(out[6]).toBe('1 0 0 -8 0 1 0 0 0 1 0 0 0 1 3002.dat');
    expect(r.lines).toEqual([3, 7]);
    expect(setLineColor('  1 16 0 0 0 1 0 0 0 1 0 0 0 1 x.dat\r', 0x2ff0000)).toBe('  1 0x2FF0000 0 0 0 1 0 0 0 1 0 0 0 1 x.dat\r');
  });

  it('save bar and commit text: "color 3023 white -> dark bluish grey ×4", beside other edits', () => {
    const four = main.refs.slice(0, 4).map((r) => edit(doc.main, r, 72));
    expect(four.map(editKind)).toEqual(['color', 'color', 'color', 'color']);
    expect(editSummary(four, name)).toBe('color 3023 white -> dark bluish grey ×4');
    const swapAndColor = edit(doc.main, main.refs[4], 0, '3002.dat');
    expect(editSummary([...four, swapAndColor], name)).toBe('color 3023 white -> dark bluish grey ×4; swap 3001 -> 3002 (red); color 3002 red -> black');
    expect(editKind(edit(doc.main, main.refs[0], 15))).toBe('none');
  });

  it('scope "all" is every line of that part in that written color, hidden lines left out', () => {
    const refs = [...main.refs, ...wheel.refs];
    expect(sameColorRefs(refs, main.refs[0])).toHaveLength(4);
    expect(sameColorRefs(refs, main.refs[0], new Set([main.refs[1]]))).toHaveLength(3);
    // 3024 in 16, 72 and 24 are three different scopes
    expect(sameColorRefs(refs, wheel.refs[1])).toEqual([wheel.refs[1]]);
  });

  it('a submodel placed twice: its lines reach 2 parts, and the warning says so', async () => {
    const m = await loadModel(MODEL, 'model.mpd');
    const parts = m.flatten(m.doc.main);
    expect(lineUses(parts, 'wheel.ldr', 14)).toBe(2);
    expect(lineUses(parts, 'cart.ldr', 3)).toBe(1);
    const uses = sharedSubmodels(parts, [{ file: 'wheel.ldr', line: 14 }, { file: 'cart.ldr', line: 3 }], 'cart.ldr');
    expect(uses).toEqual([{ file: 'wheel.ldr', uses: 2 }]);
    expect(colorWarnings({ from: 72, to: 0, uses })).toEqual(['This changes all 2 uses of wheel.ldr.']);
  });

  it('color 16 warns that a fixed color breaks inheritance; 24 and direct colors are read-only', () => {
    const w = colorWarnings({ from: 16, to: 4, uses: [] });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/color 16 .* A fixed color breaks that/);
    expect(colorWarnings({ from: 16, to: 16, uses: [] })).toEqual([]);
    expect([24, 0x2ff0000, 16, 0, 72].map(readOnlyColor)).toEqual([true, true, false, false, false]);
  });

  it('commits color edits with any others, through the same save', async () => {
    const calls: { path: string; method: string; body?: any }[] = [];
    const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
    const fetch = async (url: string, init?: RequestInit) => {
      const p = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds', '');
      const method = init?.method ?? 'GET';
      calls.push({ path: p, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (p === '' || p === '/') return json({ default_branch: 'main' });
      if (p === '/git/ref/heads/main') return json({ object: { sha: 'head1' } });
      if (p === '/contents/models/cart/model.mpd') return json({ type: 'file', encoding: 'base64', content: toBase64(new TextEncoder().encode(MODEL)) });
      if (p === '/contents/models/cart/build.yaml') return json({ type: 'file', encoding: 'base64', content: toBase64(new TextEncoder().encode('title: Cart\nstatus: draft\n')) });
      if (p.startsWith('/git/commits/')) return json({ tree: { sha: 't0' } });
      if (p === '/git/blobs') return json({ sha: 'b1' }, 201);
      if (p === '/git/trees') return json({ sha: 't1' }, 201);
      if (p === '/git/commits') return json({ sha: 'c0ffee123456' }, 201);
      if (p === '/git/refs/heads/main') return json({ object: { sha: 'c0ffee123456' } });
      return json({ message: 'Not Found' }, 404);
    };
    const client = new GitHubClient({ repo: 'me/builds', token: 't', branch: 'main' }, { fetch });
    const edits = [...main.refs.slice(0, 4).map((r) => edit(doc.main, r, 72)), { ...edit(doc.main, main.refs[4], 4), deleted: true }];
    const r = await saveEdits(client, 'cart', edits, name);
    expect(r.message.split('\n')[0]).toBe('cart: color 3023 white -> dark bluish grey ×4; delete 3001 (red)');
    const text = new TextDecoder().decode(fromBase64(calls.find((c) => c.path === '/git/blobs')!.body.content));
    expect(text.split('\n').filter((l) => l.startsWith('1 72 ') && l.endsWith('3023.dat'))).toHaveLength(4);
    expect(text).not.toContain('3001.dat');
  });
});

describe('color list and produced colors', () => {
  const produced = { available: true, codes: [0, 15, 47] };
  it('groups solid / transparent / chrome-metallic / other, produced first in each, searchable by name or number', () => {
    const g = groupColors(LIST, produced);
    expect(g.map((x) => x.group)).toEqual(['solid', 'transparent', 'chrome-metallic', 'other']);
    expect(g[0].rows.map((r) => [r.code, r.produced])).toEqual([
      [0, true],
      [15, true],
      [4, false],
      [72, false],
    ]);
    expect(groupColors(LIST, produced, 'bluish grey').flatMap((x) => x.rows.map((r) => r.code))).toEqual([72]);
    expect(groupColors(LIST, produced, '383').flatMap((x) => x.rows.map((r) => r.code))).toEqual([383]);
    expect(groupColors(LIST, produced, 'nothing')).toEqual([]);
  });
  it('the L4 warning for a color the part was not produced in; nothing when unknown', () => {
    expect(l4Warning('3023.dat', 72, produced, name)).toBe('L4 will warn: 3023 was never produced in Dark Bluish Grey (Rebrickable lists it in 3 colors).');
    expect(l4Warning('3023.dat', 15, produced, name)).toBeNull();
    expect(l4Warning('3023.dat', 72, { available: true, codes: null }, name)).toBeNull();
    expect(l4Warning('3023.dat', 72, { available: false, codes: null }, name)).toBeNull();
  });
  it('one shard per part, same key whatever the path or case', () => {
    expect(colorKey('parts/3023.DAT')).toBe('3023');
    expect(colorShard('3023.dat')).toMatch(/^[0-9a-f]{2}$/);
  });
});

describe('Color tool in the page', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    const files: Record<string, string> = { 'models/cart/packed.mpd': MODEL, 'models/cart/build.yaml': 'title: Cart\nstatus: draft\n' };
    vi.stubGlobal('fetch', async (url: string) => {
      const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
      return files[path] != null ? new Response(files[path]) : new Response('{"message":"Not Found"}', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function open() {
    const page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view' });
    document.body.append(page.el);
    const p = page as any;
    await until(() => !!p.current);
    const parts: PartInstance[] = p.current.parts;
    const at = (file: string, line: number) => parts.find((q) => q.file === file && q.line === line)!;
    return { page, p, at };
  }
  const panel = () => document.querySelector('.picker[aria-label^="Color"]') as HTMLElement;
  const btn = (el: Element, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

  it('the card has Color… beside the other tools; the panel shows the current color and the "All 4" scope', async () => {
    const { page, p, at } = await open();
    p.onPick(at('cart.ldr', 3));
    const tools = [...p.infoCard.querySelectorAll('.actions button.tool-btn')] as HTMLButtonElement[];
    // each tool: an icon, its name as the label, and a word (hidden on phones)
    expect(tools.map((b) => b.getAttribute('aria-label'))).toEqual(['Rotate', 'Connect', 'Color', 'Alternates', 'Delete']);
    expect(tools.map((b) => b.textContent)).toEqual(['Rotate', 'Connect', 'Color', 'Swap', 'Delete']);
    expect(tools.every((b) => b.querySelector('svg.icon'))).toBe(true);
    // the Color drop is filled with the part's color (white)
    expect(tools[2].querySelector('.icon-fill')!.getAttribute('fill')!.toLowerCase()).toBe(p.model.colors.get(15).value.toLowerCase());
    btn(p.infoCard, 'Color').click();
    await until(() => !!panel()?.querySelector('.cl-row'));
    expect(panel().querySelector('.cl-current')!.textContent).toBe('Current White · LDraw 15');
    expect(panel().querySelector('.pk-scope')!.textContent).toBe(' This one All 4 white 3023');
    expect([...panel().querySelectorAll('h4')].map((x) => x.textContent)).toContain('Solid');
    page.dispose();
  });

  it('match mode: a tap shows the source color first; Apply changes it as one undoable edit; Esc or Cancel leaves', async () => {
    const { page, p, at } = await open();
    p.onPick(at('cart.ldr', 3));
    btn(p.infoCard, 'Color').click();
    await until(() => !!panel()?.querySelector('.cl-row'));
    btn(panel(), 'Match a part').click();
    expect(p.stage.classList.contains('matching')).toBe(true);
    // the tap is not a pick while matching
    p.onPick(at('cart.ldr', 7));
    expect(panel().querySelector('.cl-source')!.textContent).toBe(' Copy Red (LDraw 4) from 3001? ');
    expect(at('cart.ldr', 3).color).toBe(15);
    expect(document.querySelector('.save-bar')!.hasAttribute('hidden') || (document.querySelector('.save-bar') as HTMLElement).hidden).toBe(true);
    btn(panel(), 'Apply').click();
    await until(() => !(document.querySelector('.save-bar') as HTMLElement).hidden);
    expect(p.stage.classList.contains('matching')).toBe(false);
    expect(document.querySelector('.save-bar')!.textContent).toMatch(/^1 unsaved change: color 3023 white → red/);
    expect(panel().querySelector('.cl-current')!.textContent).toBe('Current Red · LDraw 4');
    // Undo on the bar puts it back, and the panel follows
    btn(document.querySelector('.save-bar')!, 'Undo').click();
    expect((document.querySelector('.save-bar') as HTMLElement).hidden).toBe(true);
    expect(panel().querySelector('.cl-current')!.textContent).toBe('Current White · LDraw 15');
    // Esc leaves match mode, keeping the panel; Cancel too
    btn(panel(), 'Match a part').click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(p.stage.classList.contains('matching')).toBe(false);
    expect(panel()).not.toBeNull();
    btn(panel(), 'Match a part').click();
    btn(panel(), 'Cancel').click();
    expect(p.matching).toBeNull();
    // with matching off, a tap picks again
    p.onPick(at('cart.ldr', 7));
    expect(p.picked.line).toBe(7);
    page.dispose();
  });

  it('scope All, a submodel placed twice, color 16 and read-only colors', async () => {
    const { page, p, at } = await open();
    const question = () => panel()?.querySelector('.ask');
    p.onPick(at('cart.ldr', 3));
    btn(p.infoCard, 'Color').click();
    await until(() => !!panel()?.querySelector('.cl-row'));
    (panel().querySelectorAll('.pk-scope input')[1] as HTMLInputElement).click();
    (panel().querySelector('.cl-row[data-code="72"]') as HTMLButtonElement).click();
    await until(() => !(document.querySelector('.save-bar') as HTMLElement).hidden);
    expect(document.querySelector('.save-bar')!.textContent).toMatch(/^4 unsaved changes: color 3023 white → dark bluish grey ×4/);
    expect(question()).toBeNull();

    // a line in wheel.ldr, which the cart places twice: asked first, both wheels change
    p.onPick(at('wheel.ldr', 14));
    btn(p.infoCard, 'Color').click();
    await until(() => !!panel()?.querySelector('.cl-row'));
    (panel().querySelector('.cl-row[data-code="0"]') as HTMLButtonElement).click();
    await until(() => !!question());
    expect(question()!.textContent).toMatch(/^This changes all 2 uses of wheel\.ldr\./);
    expect(question()!.closest('li')!.querySelector('.cl-row')!.getAttribute('data-code')).toBe('0');
    expect(at('wheel.ldr', 14).color).not.toBe(0);
    btn(question()!, 'Change color').click();
    await until(() => p.current.parts.filter((q: PartInstance) => q.file === 'wheel.ldr' && q.line === 14 && q.color === 0).length === 2);

    // color 16: warned; cancelling changes nothing
    p.onPick(at('wheel.ldr', 13));
    btn(p.infoCard, 'Color').click();
    await until(() => !!panel()?.querySelector('.cl-row'));
    expect(panel().querySelector('.cl-current')!.textContent).toBe('Current Main color · LDraw 16 (shows as Black)');
    (panel().querySelector('.cl-row[data-code="4"]') as HTMLButtonElement).click();
    await until(() => !!question());
    expect(question()!.textContent).toMatch(/color 16/);
    // Escape answers no, and leaves the color panel open
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(question()).toBeNull();
    expect(panel()).not.toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(at('wheel.ldr', 13).color).toBe(0);

    // edge color 24: read-only
    p.onPick(at('cart.ldr', 10));
    btn(p.infoCard, 'Color').click();
    expect(panel().textContent).toMatch(/Edge color 24 is left as written/);
    expect(panel().querySelector('.cl-row')).toBeNull();
    expect(btn(panel(), 'Match a part')).toBeUndefined();
    page.dispose();
  });
});
