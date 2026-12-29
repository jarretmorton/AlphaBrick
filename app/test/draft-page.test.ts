// @vitest-environment happy-dom
/**
 * The shared draft in the page: the palette adds a part and it saves by
 * itself, a part pushed by Claude appears next to it, Undo takes back only
 * our own, and finishing puts the draft on main.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mat } from '@alphabrick/core';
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
    cancelDrag() {}
    pickAt() {
      return null;
    }
    // straight from above, one pixel per LDU
    screenOf([x, , z]: number[]) {
      return [x, z];
    }
    levelAt(x: number, z: number, y: number) {
      return [x, y, z];
    }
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
    expect(document.querySelector('.stage-log')!.textContent).toMatch(/Save this as the finished model\?/);
    button('Tap again to save').click();
    await until('main has the draft', () => refs(gh.read('main', FILE)).length === 2);
    expect(gh.read('main', FILE)).toBe(gh.read(DRAFT, FILE));
  }, 30_000);

  it('Redo brings back an undone step next to what Claude added since, and a new edit clears it', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    const p = page as any;
    await p.model.resolver.loadTree('3001.dat');
    const at = (x: number) => Float64Array.of(x, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
    const key = (k: string, more = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, ...more }));
    expect(button('Redo').disabled).toBe(true);
    p.putPart('3001', 4, at(100));
    await until('it saves', () => refs(gh.read(DRAFT, FILE)).includes('3001.dat'));
    button('Undo').click();
    expect(refs(p.draftText)).toEqual(['3020.dat']);
    await until('the undo saves', () => !refs(gh.read(DRAFT, FILE)).includes('3001.dat'));
    gh.push(DRAFT, FILE, `${gh.read(DRAFT, FILE)!.trimEnd()}\n1 4 200 0 0 1 0 0 0 1 0 0 0 1 3022.dat\n`, 'cart: add 3022');
    await until('the pushed part shows', () => refs(p.draftText).includes('3022.dat'));
    button('Redo').click();
    expect(refs(p.draftText).sort()).toEqual(['3001.dat', '3020.dat', '3022.dat']);
    expect(button('Redo').disabled).toBe(true);
    // the same from the keyboard
    key('z');
    expect(refs(p.draftText)).not.toContain('3001.dat');
    key('Z', { shiftKey: true });
    expect(refs(p.draftText)).toContain('3001.dat');
    key('z');
    p.putPart('3001', 4, at(300));
    expect(button('Redo').disabled).toBe(true);
    expect(refs(p.draftText).filter((r) => r === '3001.dat')).toHaveLength(1);
  }, 30_000);

  it('Discard draft asks on the page first; Cancel keeps the draft', async () => {
    gh.push(DRAFT, FILE, `${MODEL}1 4 200 0 0 1 0 0 0 1 0 0 0 1 3022.dat\n`, 'x');
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    button('Discard draft').click();
    expect(document.querySelector('.ask')!.textContent).toMatch(/^Drop everything in this shared draft/);
    expect(document.activeElement!.textContent).toBe('Cancel');
    button('Cancel').click();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector('.ask')).toBeNull();
    expect(gh.refs.has(DRAFT)).toBe(true);
    button('Discard draft').click();
    button('Discard it').click();
    await until('the draft is gone', () => !gh.refs.has(DRAFT) || !refs(gh.read(DRAFT, FILE)).includes('3022.dat'));
  });

  it('a model marked draft opens ready to build on, and looking makes no branch', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view' });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part'));
    expect(page.el.textContent).not.toContain('Open the shared draft');
    expect(gh.refs.has(DRAFT)).toBe(false);
  });

  it.each([
    ['locked', 'status: draft\nlocked: true\n', {}],
    ['ready', 'status: ready\nlocked: false\n', {}],
    ['imported', 'status: draft\nlocked: false\nsources: ["https://example.com/sets/1"]\n', {}],
    ['asked for as saved', 'status: draft\nlocked: false\n', { saved: true }],
  ])('a model that is %s opens as it was saved', async (_, yaml, route) => {
    gh.push('main', 'models/cart/build.yaml', `title: Cart\n${yaml}`, 'x');
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', ...route });
    document.body.append(page.el);
    await until('the model shows', () => page!.el.querySelector('.draft-card'));
    expect(button('Add part')).toBeUndefined();
  });

  it('never places a part where it would clash, whichever spot or turn is asked for', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    button('Add part').click();
    await until('the palette opens', () => document.querySelector('.palette'));
    const p = page as any;
    await p.model.resolver.loadTree('3001.dat');
    const at = (x: number) => ({ local: Float64Array.of(x, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), world: Float64Array.of(x, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), key: String(x), quarter: 0, links: 1, collides: false, score: 0 });
    const xs = () => (p.draftText as string).split('\n').filter((l) => l.endsWith('3001.dat')).map((l) => Number(l.split(' ')[2]));
    const blocked = new Set([200, 400]);
    p.collider = (a: { matrix: Mat }) => blocked.has(a.matrix[0]);
    p.putPart('3001', 4, at(100).world);
    const ref = p.refOf(p.picked);
    p.spots = { ref, on: 'x', list: [at(100), at(200), at(300), at(400), at(500)], at: 0, matrix: ref.matrix, step: null };
    const other = async () => {
      button('Other spot').click();
      await new Promise((r) => setTimeout(r, 0));
    };
    expect(xs()).toEqual([100]);
    await other();
    expect(xs()).toEqual([300]);
    await other();
    expect(xs()).toEqual([500]);
    // however many places were tried, one Undo goes back to the first, the next takes the part back
    const undo = () => ([...document.querySelectorAll('.palette button')].find((b) => b.textContent === 'Undo') as HTMLElement).click();
    undo();
    expect(xs()).toEqual([100]);
    undo();
    expect(xs()).toEqual([]);
    // nothing else free: the part stays put, and it says so
    p.putPart('3001', 4, at(100).world);
    p.spots = { ref: p.refOf(p.picked), on: 'x', list: [at(100), at(200), at(400)], at: 0, matrix: p.refOf(p.picked).matrix, step: null };
    await other();
    expect(xs()).toEqual([100]);
    expect(document.querySelector('.pal-status')!.textContent).toContain('No other free spot');
  }, 30_000);

  it('gives a part the same buttons on its card and in Add part, and a tool goes back to where it was opened', async () => {
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    const p = page as any;
    const names = (el: Element) => [...el.querySelectorAll('.part-tools button')].map((b) => b.textContent);
    const all = ['Other spot', 'Copy', 'Undo', 'Redo', 'Rotate', 'Connect', 'Color', 'Swap', 'Select', 'Delete'];
    p.onPick(p.current.parts[0]);
    expect(names(p.infoCard)).toEqual(['‹', '›', 'New step', ...all]);
    button('Rotate').click();
    button('Done').click();
    expect(p.infoCard.hidden).toBe(false);
    button('Add part').click();
    await until('the palette opens', () => document.querySelector('.palette'));
    expect(p.infoCard.hidden).toBe(true);
    expect(names(document.querySelector('.palette')!)).toEqual(all.filter((n) => n !== 'Select'));
    (document.querySelector('.palette [data-tool=rotate]') as HTMLElement).click();
    expect(document.querySelector('.palette')).toBeNull();
    (document.querySelector('.rot-btn') as HTMLElement).click();
    button('Done').click();
    expect(names(document.querySelector('.palette')!)).toEqual(all.filter((n) => n !== 'Select'));
    (document.querySelector('.palette [data-tool=delete]') as HTMLElement).click();
    await until('the part goes', () => !refs(p.draftText).length);
    expect(document.querySelector('.palette')).not.toBeNull();
  }, 30_000);

  it('makes a submodel that is selected, copied, changed inside and ungrouped as one piece', async () => {
    const at = (x: number, part: string) => `1 4 ${x} 0 0 1 0 0 0 1 0 0 0 1 ${part}`;
    gh.push('main', FILE, `0 FILE cart.ldr\n0 cart\n${at(0, '3020.dat')}\n0 STEP\n${at(100, '3020.dat')}\n${at(200, '3020.dat')}\n`, 'x');
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
    document.body.append(page.el);
    await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
    const p = page as any;
    const lib = await import('../src/lib/connect.ts');
    p.collider = () => false;
    p.loadConnect = async () => ({ lib, cm: { preload: async () => {}, snaps: () => [] } });
    p.go = (patch: object) => p.update({ ...p.route, ...patch });
    p.onPick(p.current.parts[1]);
    p.onPick(p.current.parts[2], true);
    button('Make submodel').click();
    const field = document.querySelector('.name-form input') as HTMLInputElement;
    expect(field.value).toBe('Submodel 1');
    field.value = 'Rear';
    // a change from Claude while the name is typed leaves the field alone
    p.drawTools();
    expect(document.querySelector('.name-form input')).toBe(field);
    (document.querySelector('.name-form') as HTMLFormElement).dispatchEvent(new Event('submit', { cancelable: true }));
    expect(refs(p.draftText)).toEqual(['3020.dat', 'Rear.ldr', '3020.dat', '3020.dat']);
    expect(p.infoCard.textContent).toContain('Submodel · 2 parts · used once');
    // any of its parts selects the whole of it
    p.onPick(null);
    p.onPick(p.current.parts[2]);
    expect(p.selectedParts()).toHaveLength(2);
    await p.copyParts(p.selectedRefs());
    expect(p.infoCard.textContent).toContain('used 2 times');
    expect(p.current.parts).toHaveLength(5);
    expect(p.selectedParts().map((x: any) => x.topLine)).toEqual([p.picked.topLine, p.picked.topLine]);
    // open it, take one part out: both copies change
    button('Open').click();
    expect(p.insideEl.hidden).toBe(false);
    expect(p.insideEl.textContent).toContain('A change here shows in both.');
    p.onPick(p.current.parts[0]);
    p.deleteSelected();
    await new Promise((r) => setTimeout(r, 0));
    button('Back to whole build').click();
    expect(p.current.parts).toHaveLength(3);
    p.onPick(p.current.parts[2]);
    button('Ungroup').click();
    expect(refs(p.draftText).filter((r) => r === 'Rear.ldr')).toHaveLength(1);
    // the last copy takes the submodel with it, and Undo brings both back
    p.onPick(p.current.parts[1]);
    p.deleteSelected();
    await new Promise((r) => setTimeout(r, 0));
    expect(p.draftText).not.toContain('Rear');
    button('Undo').click();
    expect(p.draftText).toContain('0 FILE Rear.ldr');
    for (let i = 0; i < 4; i++) p.userUndo();
    expect(refs(p.draftText)).toEqual(['3020.dat', '3020.dat', '3020.dat']);
  }, 30_000);

  it('changes the steps, and puts new parts in the shown one', async () => {
    gh.push('main', FILE, `${MODEL}0 STEP\n1 4 100 0 0 1 0 0 0 1 0 0 0 1 3020.dat\n`, 'x');
    page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'steps', draft: true });
    document.body.append(page.el);
    await until('the steps show', () => button('+ Step after this'));
    const p = page as any;
    p.go = (patch: object) => p.update({ ...p.route, ...patch });
    await p.model.resolver.loadTree('3001.dat');
    const body = () => (p.draftText as string).split('\n').filter((l) => /^1|^0 STEP/.test(l)).map((l) => l.split(' ').pop());
    button('+ Step after this').click();
    expect(p.el.querySelector('.step-label').textContent).toBe('Step 3 of 3');
    p.putPart('3001', 4, Float64Array.of(200, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1));
    expect(body()).toEqual(['3020.dat', 'STEP', '3020.dat', 'STEP', '3001.dat']);
    // the arrow moves it, its step goes, and the page follows
    p.drawCard();
    (p.infoCard.querySelector('.step-to') as HTMLElement).click();
    expect(body()).toEqual(['3020.dat', 'STEP', '3020.dat', '3001.dat']);
    expect(p.infoCard.textContent).toContain('Now in step 2 of 2.');
    p.onPick(null);
    button('Move earlier').click();
    expect(body()).toEqual(['3020.dat', '3001.dat', 'STEP', '3020.dat']);
    expect(p.route.step).toBe(0);
    p.go({ step: 1 });
    button('Join with step 1').click();
    expect(body()).toEqual(['3020.dat', '3001.dat', '3020.dat']);
  }, 30_000);

  describe('several parts', () => {
    const L = (x: number, y: number, z: number, part: string) => `1 4 ${x} ${y} ${z} 1 0 0 0 1 0 0 0 1 ${part}`;
    const places = (t: string) => t.split('\n').filter((l) => /^1 /.test(l)).map((l) => l.split(' ').slice(1, 5).join(' ') + ' ' + l.split(' ').pop());
    let p: any;
    beforeEach(async () => {
      gh.push('main', FILE, `0 FILE cart.ldr\n0 cart\n${L(0, 0, 0, '3020.dat')}\n${L(100, 0, 0, '3020.dat')}\n${L(200, 0, 0, '3020.dat')}\n`, 'x');
      page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view', draft: true });
      document.body.append(page.el);
      await until('the draft opens', () => button('Add part') && !button('Add part').disabled);
      p = page as any;
      const lib = await import('../src/lib/connect.ts');
      p.collider = () => false;
      p.loadConnect = async () => ({ lib, cm: { preload: async () => {}, snaps: () => [] } });
    });
    const frame = () => new Promise((r) => setTimeout(r, 40));

    it('selects by tapping, colors and deletes them as one step', async () => {
      const at = (i: number) => p.current.parts[i];
      p.onPick(at(0));
      (p.infoCard.querySelector('[data-tool=select]') as HTMLElement).click();
      p.onPick(at(1));
      p.onPick(null); // a miss changes nothing
      expect(p.infoCard.textContent).toContain('2 parts selected');
      p.onPick(at(2));
      p.onPick(at(1));
      expect(p.infoCard.textContent).toContain('2 parts selected');
      (p.infoCard.querySelector('[data-tool=delete]') as HTMLElement).click();
      await until('they go', () => places(p.draftText).length === 1);
      expect(places(p.draftText)).toEqual(['4 100 0 0 3020.dat']);
      p.userUndo();
      expect(places(p.draftText)).toHaveLength(3);
      // Ctrl-click adds without the button, a plain tap starts over
      p.onPick(at(0));
      p.onPick(at(2), true);
      expect(p.selectedRefs()).toHaveLength(2);
      p.onPick(at(1));
      expect(p.selectedRefs()).toHaveLength(1);
    });

    it('drags the selection as one, and keeps what Claude pushed meanwhile', async () => {
      p.onPick(p.current.parts[0]);
      p.onPick(p.current.parts[1], true);
      p.view.pickAt = () => p.picked;
      const d = p.grab(100, 0, false);
      p.view.pickAt = () => null;
      d.start();
      d.move(3, 58);
      await frame();
      gh.push(DRAFT, FILE, `${p.draftText.trimEnd()}\n${L(300, 0, 0, '3022.dat')}\n`, 'cart: add 3022');
      await until('it arrives', () => p.held.length, 12_000);
      expect(places(p.draftText)).toHaveLength(3); // not in the middle of a drag
      d.end();
      await until('all of it shows', () => places(p.draftText).includes('4 0 0 60 3020.dat'));
      expect(places(p.draftText).sort()).toEqual(['4 0 0 60 3020.dat', '4 100 0 60 3020.dat', '4 200 0 0 3020.dat', '4 300 0 0 3022.dat']);
      expect(p.selectedRefs()).toHaveLength(2);
      button('Undo').click();
      expect(places(p.draftText).sort()).toEqual(['4 0 0 0 3020.dat', '4 100 0 0 3020.dat', '4 200 0 0 3020.dat', '4 300 0 0 3022.dat']);
    }, 30_000);

    it('goes back when there is no room, and on Escape', async () => {
      const before = p.draftText;
      p.collider = () => true;
      p.onPick(p.current.parts[0]);
      for (const stop of ['end', 'cancel'] as const) {
        p.view.pickAt = () => p.picked;
        const d = p.grab(0, 0, false);
        p.view.pickAt = () => null;
        d.start();
        d.move(100, 0);
        await frame();
        d[stop]();
        await frame();
        expect(p.draftText).toBe(before);
        expect(p.cardNote).toBe(stop === 'end' ? 'No room there, so it went back.' : '');
        p.cardNote = '';
      }
    });

    it('copies the selection next to it and selects the copy', async () => {
      p.onPick(p.current.parts[0]);
      p.onPick(p.current.parts[1], true);
      (p.infoCard.querySelector('[data-tool=copy]') as HTMLElement).click();
      await until('the copies show', () => places(p.draftText).length === 5);
      const refs = p.selectedRefs();
      expect(refs).toHaveLength(2);
      expect(Math.abs(refs[1].matrix[0] - refs[0].matrix[0])).toBe(100);
      expect(p.draftText.split('\n').slice(2, 5)).toEqual([L(0, 0, 0, '3020.dat'), L(100, 0, 0, '3020.dat'), L(200, 0, 0, '3020.dat')]);
      button('Undo').click();
      expect(places(p.draftText)).toHaveLength(3);
    });
  });
});
