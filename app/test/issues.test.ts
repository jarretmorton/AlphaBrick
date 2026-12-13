// @vitest-environment happy-dom
/** Check tab, L1: issues zoom to their parts (unresolved ones by name); Studio-only and unresolved parts open the Alternates picker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCheck } from '../src/lib/check.ts';
import { checkedAs, issueInstanceIds, offersAlternates, unresolvedName } from '../src/lib/issue-parts.ts';
import { loadModel } from '../src/lib/model.ts';
import { baseCandidates, makeIndex } from '../src/lib/part-index.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { ModelPage } from '../src/ui/model-page.ts';

async function until(cond: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A Serpent-Island-like model: a Studio print, a part only Studio knows, and a part that uses a missing primitive. */
const MODEL = [
  '0 FILE boat.ldr',
  '0 boat',
  '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 1 0 0 40 1 0 0 0 1 0 0 0 1 deck.ldr',
  '0 STEP',
  '1 70 0 -24 0 1 0 0 0 1 0 0 0 1 bl_2431pb848.dat',
  '1 70 0 -24 40 1 0 0 0 1 0 0 0 1 bl_2431pb848.dat',
  '1 14 0 -48 0 1 0 0 0 1 0 0 0 1 4790b.dat',
  '0 FILE deck.ldr',
  '0 deck',
  '1 16 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 15 0 -24 0 1 0 0 0 1 0 0 0 1 odd.dat',
  '0 FILE 3001.dat',
  '0 Brick 2 x 4',
  '4 16 -40 0 -20 40 0 -20 40 0 20 -40 0 20',
  '0 FILE odd.dat',
  '0 Odd part',
  '1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud-missing.dat',
  '',
].join('\n');

const L1 = {
  status: 'fail',
  issues: [
    {
      level: 'L1',
      severity: 'warn',
      code: 'studio-part',
      message: 'bl_2431pb848.dat is not an LDraw part (a Studio/BrickLink name); checked as 2431.dat (Tile  1 x  4 with Groove) ×2',
      parts: [
        { id: 2, part: 'bl_2431pb848.dat', color: 70, file: 'boat.ldr', line: 6 },
        { id: 3, part: 'bl_2431pb848.dat', color: 70, file: 'boat.ldr', line: 7 },
      ],
    },
    { level: 'L1', severity: 'block', code: 'unresolved', message: 'unresolved file 4790b.dat (referenced by boat.ldr)' },
    { level: 'L1', severity: 'block', code: 'unresolved', message: 'unresolved file stud-missing.dat (referenced by odd.dat)' },
    { level: 'L1', severity: 'block', code: 'parse', message: 'boat.ldr:9 bad line' },
  ],
};
const REPORT = { version: 1, summary: { pass: false, blocking: 3, warnings: 1 }, levels: { L1 } };

const INDEX = makeIndex({
  parts: {
    '2431': ['Tile 1 x 4 with Groove', 'Tile'],
    '2431pb848': ['Tile 1 x 4 with Groove with Print', 'Tile'],
    '2412b': ['Tile 1 x 2 Grille with Groove', 'Tile'],
    '3069b': ['Tile 1 x 2 with Groove', 'Tile'],
    '6636': ['Tile 1 x 6', 'Tile'],
    '3626c': ['Minifig Head with Hollow Stud', 'Minifig'],
    '52395': ['Boat Ship Wheel with Pin', 'Boat'],
  },
});

describe('which parts an L1 issue is about', () => {
  it('reads unresolved-file and checked-as messages', () => {
    expect(unresolvedName('unresolved file stud-missing.dat (referenced by odd.dat, b.dat, …)')).toEqual({ name: 'stud-missing.dat', from: ['odd.dat', 'b.dat'] });
    expect(unresolvedName('unresolved file my part.dat')).toEqual({ name: 'my part.dat', from: [] });
    expect(checkedAs(L1.issues[0].message)).toBe('2431');
    expect(checkedAs('4790b.dat is not an LDraw part (a Studio/BrickLink name); checked as 52395.dat (Boat Ship Wheel with Pin) ×1')).toBe('52395');
  });

  it('Studio parts by their refs, unresolved parts by name or by the parts that use them', async () => {
    const m = await loadModel(MODEL, 'model.mpd');
    const parts = m.flatten(m.doc.main);
    const items = readCheck(REPORT).levels[0].items;
    const names = (ids: number[]) => ids.map((id) => `${parts[id].part}@${parts[id].file}`);
    expect(names(issueInstanceIds(items[0], parts))).toEqual(['bl_2431pb848.dat@boat.ldr', 'bl_2431pb848.dat@boat.ldr']);
    expect(names(issueInstanceIds(items[1], parts))).toEqual(['4790b.dat@boat.ldr']);
    // the missing file is inside odd.dat: the odd.dat placed in the deck submodel is shown
    expect(names(issueInstanceIds(items[2], parts))).toEqual(['odd.dat@deck.ldr']);
    expect(issueInstanceIds(items[3], parts)).toEqual([]);
    expect(items.map(offersAlternates)).toEqual([true, true, true, false]);
  });

  it('official ids behind a Studio name: without bl_, then without the print', () => {
    expect(baseCandidates(INDEX, 'bl_2431pb848.dat')).toEqual(['2431pb848', '2431']);
    expect(baseCandidates(INDEX, '3626cpb2145.dat')).toEqual(['3626c']);
    expect(baseCandidates(INDEX, '4790b.dat')).toEqual([]);
  });
});

describe('Check tab', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    const files: Record<string, string> = {
      'models/boat/packed.mpd': MODEL,
      'models/boat/build.yaml': 'title: Boat\nstatus: draft\n',
      'models/boat/check.json': JSON.stringify(REPORT),
    };
    vi.stubGlobal('fetch', async (url: string) => {
      const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
      return files[path] != null ? new Response(files[path]) : new Response('{"message":"Not Found"}', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  async function checkTab() {
    const page = new ModelPage({ kind: 'repo', slug: 'boat', tab: 'check' });
    document.body.append(page.el);
    await until(() => page.el.querySelectorAll('.levels .items li').length === 4);
    const rows = [...page.el.querySelectorAll<HTMLLIElement>('.levels .items li')];
    return { page, rows };
  }

  it('every L1 issue that names parts can be tapped, unresolved ones included', async () => {
    const { page, rows } = await checkTab();
    expect(rows.map((r) => !!r.querySelector('button.issue'))).toEqual([true, true, true, false]);
    const btn = rows[1].querySelector('button.issue') as HTMLButtonElement;
    btn.click();
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    btn.click();
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    page.dispose();
  });

  it('Studio-only and unresolved parts open the Alternates picker from their issue, the check’s stand-in first', async () => {
    const { page, rows } = await checkTab();
    expect(rows.map((r) => r.querySelector('button.alt-link')?.textContent ?? null)).toEqual(['Alternates…', 'Alternates…', 'Alternates…', null]);
    (rows[0].querySelector('button.alt-link') as HTMLButtonElement).click();
    await until(() => !!document.querySelector('.picker h4'));
    const picker = document.querySelector('.picker') as HTMLElement;
    // the issue's parts are shown too
    expect(rows[0].querySelector('button.issue')!.getAttribute('aria-pressed')).toBe('true');
    expect(picker.querySelector('.pk-current')!.textContent).toMatch(/bl_2431pb848/);
    expect(picker.querySelector('h4')!.textContent).toBe('From the check');
    const first = picker.querySelector('.pk-list .pk-row') as HTMLElement;
    expect(first.dataset.part).toBe('2431');
    expect(first.textContent).toMatch(/what the check used for it/);
    // both tiles share part and colour: "all 2" is offered
    expect(picker.textContent).toMatch(/All 2 /);
    page.dispose();
  });
});
