// @vitest-environment happy-dom
/** The test record in the app (DECISIONS J9c): score history in the Held-out and Reference folders; verdicts and Fixed since on the Check tab. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettings } from '../src/lib/settings.ts';
import { homePage } from '../src/ui/home.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { FOLDERS_YAML } from './folders-yaml.ts';

async function until(cond: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const MODEL = [
  '0 FILE boat.ldr',
  '0 boat',
  '1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 1 0 -24 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 2 0 -200 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '1 14 0 -300 0 1 0 0 0 1 0 0 0 1 3001.dat',
  '0 FILE 3001.dat',
  '0 Brick 2 x 4',
  '4 16 -40 0 -20 40 0 -20 40 0 20 -40 0 20',
  '',
].join('\n');

const ref = (line: number) => ({ id: line - 3, part: '3001.dat', color: 4, file: 'boat.ldr', line });
const CHECK = {
  version: 1,
  summary: { pass: false, blocking: 3, warnings: 0 },
  levels: {
    L2: { status: 'fail', issues: [{ level: 'L2', severity: 'block', code: 'collision', message: '3001.dat (line 3) intersects 3001.dat (line 4)', parts: [ref(4), ref(3)] }] },
    L3: {
      status: 'fail',
      issues: [
        { level: 'L3', severity: 'block', code: 'floating', model: 'boat.ldr', message: '1 part not connected to the main body in boat.ldr: 3001.dat (line 5)', parts: [ref(5)] },
        { level: 'L3', severity: 'block', code: 'floating', model: 'boat.ldr', message: '1 part not connected to the main body in boat.ldr: 3001.dat (line 6)', parts: [ref(6)] },
      ],
    },
  },
};

const VERDICTS = `set: 1-1
runs:
  - date: 2026-12-13
    commit: 63dbb24
    blocking: 9
    official: true
  - date: 2026-12-15
    commit: 7bc62a9
    blocking: 3
entries:
  - code: collision
    parts: ["boat.ldr:3", "boat.ldr:4"]
    message: "3001.dat (line 3) intersects 3001.dat (line 4)"
    verdict: model-error
    note: "the red brick sits 1 LDU into the blue one"
    commit: dd4deb4
    date: 2026-12-14
  - code: floating
    parts: ["BOAT.LDR:5"]
    message: "1 part not connected: 3001.dat (line 5)"
    verdict: open
    note: "not geometry-checked yet"
    decision: J8a
    date: 2026-12-14
  - code: floating
    parts: ["boat.ldr:7"]
    message: "1 part not connected: 4092a.dat (line 7)"
    verdict: data-fixed
    note: "collar under the pin had no snap"
    commit: 858d782
    date: 2026-12-14
`;

function stub(files: Record<string, string>) {
  saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
    if (path === 'models') {
      const dirs = [...new Set(Object.keys(files).filter((f) => f.startsWith('models/')).map((f) => f.split('/')[1]))];
      return new Response(JSON.stringify(dirs.map((name) => ({ name, path: `models/${name}`, type: 'dir', sha: name, size: 0 }))), { headers: { 'content-type': 'application/json' } });
    }
    return files[path] != null ? new Response(files[path]) : new Response('{"message":"Not Found"}', { status: 404 });
  });
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => vi.unstubAllGlobals());

describe('Held-out and Reference folders: score history (J9c)', () => {
  it('shows the official run, then the latest, with the latest issues counted by verdict', async () => {
    stub({
      'folders.yaml': FOLDERS_YAML,
      'models/omr-1-1-boat/build.yaml': 'title: 1-1 Boat (OMR)\nstatus: draft\nlocked: false\nfolder: Held-out\nholdout: 2\n',
      'models/omr-1-1-boat/check.json': JSON.stringify(CHECK),
      'models/omr-1-1-boat/verdicts.yaml': VERDICTS,
      'models/omr-889-1-radar-truck/build.yaml': 'title: 889-1 Radar Truck (OMR)\nstatus: ready\nlocked: true\n',
      'models/omr-889-1-radar-truck/check.json': JSON.stringify({ version: 1, summary: { pass: true, blocking: 0 }, levels: {} }),
      'models/omr-889-1-radar-truck/verdicts.yaml': 'set: 889-1\nruns:\n  - date: 2026-12-12\n    commit: d207c3f\n    blocking: 0\nentries: []\n',
      'models/alphy/build.yaml': 'title: Alphy\nstatus: draft\nfolder: My builds\n',
      'models/alphy/verdicts.yaml': VERDICTS,
    });
    const page = homePage();
    document.body.append(page);
    await until(() => page.querySelectorAll('.score-history:not([hidden])').length === 2);
    const line = (slug: string) => page.querySelector(`li[data-slug="${slug}"] .score-history`) as HTMLElement | null;
    expect(line('omr-1-1-boat')!.querySelector('strong')!.textContent).toBe('9 → 3, 1 model error, 1 open, 1 without a verdict');
    expect(line('omr-1-1-boat')!.textContent).toContain('official run 2026-12-13 (63dbb24)');
    expect(line('omr-1-1-boat')!.textContent).toContain('3 recorded failures, 1 open');
    expect(line('omr-1-1-boat')!.title).toContain('2026-12-13 63dbb24: 9 blocking (official)');
    expect(line('omr-889-1-radar-truck')!.querySelector('strong')!.textContent).toBe('0 → 0, passing');
    expect(line('omr-889-1-radar-truck')!.textContent).toContain('first run 2026-12-12');
    // only the test-set folders show it
    expect(line('alphy')).toBeNull();
  });
});

describe('Check tab: a verdict on each issue, and the failures fixed since (J9c)', () => {
  it('badges and notes by code and parts; no verdict where none is recorded; entries gone from check.json listed below', async () => {
    stub({ 'models/boat/packed.mpd': MODEL, 'models/boat/build.yaml': 'title: Boat\nstatus: draft\n', 'models/boat/check.json': JSON.stringify(CHECK), 'models/boat/verdicts.yaml': VERDICTS });
    const page = new ModelPage({ kind: 'repo', slug: 'boat', tab: 'check' });
    document.body.append(page.el);
    await until(() => page.el.querySelectorAll('.levels .items li').length === 3);
    const rows = [...page.el.querySelectorAll<HTMLLIElement>('.levels .items li')];
    expect(rows.map((r) => r.querySelector('.badge.verdict')!.textContent)).toEqual(['model error', 'open', 'no verdict']);
    expect(rows[0].querySelector('.verdict')!.textContent).toBe('model error the red brick sits 1 LDU into the blue one (dd4deb4, 2026-12-14)');
    expect(rows[1].querySelector('.verdict')!.textContent).toContain('(J8a, 2026-12-14)');
    expect(page.el.querySelector('.score-history strong')!.textContent).toBe('9 → 3, 1 model error, 1 open, 1 without a verdict');
    const fixed = page.el.querySelector('.fixed-since') as HTMLElement;
    expect(fixed.querySelector('h3')!.textContent).toBe('Fixed since (1)');
    expect(fixed.querySelector('.badge.verdict-data-fixed')!.textContent).toBe('data fixed');
    expect(fixed.textContent).toContain('4092a.dat (line 7)');
    expect(fixed.textContent).toContain('collar under the pin had no snap (858d782, 2026-12-14)');
    page.dispose();
  });

  it('without verdicts.yaml the Check tab is as before', async () => {
    stub({ 'models/boat/packed.mpd': MODEL, 'models/boat/build.yaml': 'title: Boat\nstatus: draft\n', 'models/boat/check.json': JSON.stringify(CHECK) });
    const page = new ModelPage({ kind: 'repo', slug: 'boat', tab: 'check' });
    document.body.append(page.el);
    await until(() => page.el.querySelectorAll('.levels .items li').length === 3);
    expect(page.el.querySelector('.verdict, .fixed-since, .score-history')).toBeNull();
    page.dispose();
  });
});
