// @vitest-environment happy-dom
/** The model list (DECISIONS J7): folders, Move to folder…, Delete model…, and the included model hidden once connected. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demosShown, loadShowDemos, saveSettings, saveShowDemos } from '../src/lib/settings.ts';
import { fromBase64, toBase64 } from '../src/lib/github.ts';
import { homePage } from '../src/ui/home.ts';
import { settingsPage } from '../src/ui/settings.ts';
import { FOLDERS_YAML } from './folders-yaml.ts';

const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });

async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const YAMLS: Record<string, string> = {
  alphy: 'title: Alphy\nstatus: draft\nlocked: false\nfolder: My builds      # a folder in folders.yaml (DECISIONS J7b)\nsources: ["refs/alphy-front.jpg"]\n',
  island: 'title: Serpent Island\nstatus: draft\nlocked: false\nfolder: My builds\nsources: ["refs/Serpent Island Submitted.io"]\n',
  'island-v2': 'title: Serpent Island (new version)\nstatus: draft\nlocked: false\nfolder: My builds\nsources: ["models/island"]\n',
  'omr-889-1-radar-truck': 'title: 889-1 Radar Truck (OMR)\nstatus: ready\nlocked: true\nsources: ["https://library.ldraw.org/omr/sets/98"]\n',
  'eval-t01-2026-12-12': 'title: "Eval t01: red staircase"\nstatus: draft\nlocked: false\nfolder: Evals\n',
  'omr-8270-1-rough-terrain-crane': 'title: 8270-1 Rough Terrain Crane (OMR)\nstatus: draft\nlocked: false\nfolder: Held-out\nholdout: 3\n',
  'omr-374-1-fire-station': 'title: 374-1 Fire Station (OMR)\nstatus: draft\nlocked: false\nfolder: Held-out\nholdout: 1\n',
  scratch: 'title: Scratch\nstatus: draft\n',
};

/** A builds repo behind a stubbed fetch: contents reads, plus the Git Data API for the move and delete commits. */
function stubBuilds(opts: { folders?: string | null; readOnly?: boolean } = {}) {
  saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: 'main', tokenExpires: '' });
  const calls: { method: string; path: string; body?: any }[] = [];
  const yamls = { ...YAMLS };
  const b64 = (s: string) => toBase64(new TextEncoder().encode(s));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname.replace('/repos/me/builds', '')) + (u.searchParams.get('recursive') ? '?recursive=1' : '');
    calls.push({ method, path: p, body });
    const raw = ((init?.headers as Record<string, string>)?.Accept ?? '').includes('raw');
    if (p === '/contents/models') return json(Object.keys(yamls).map((name) => ({ name, path: `models/${name}`, type: 'dir', sha: name, size: 0 })));
    if (p === '/contents/folders.yaml') return opts.folders === null ? json({ message: 'Not Found' }, 404) : new Response(opts.folders ?? FOLDERS_YAML);
    const y = /^\/contents\/models\/([^/]+)\/build\.yaml$/.exec(p);
    if (y && yamls[y[1]] != null) return raw ? new Response(yamls[y[1]]) : json({ type: 'file', sha: 'y', encoding: 'base64', content: b64(yamls[y[1]]) });
    if (p === '/git/ref/heads/main') return json({ object: { sha: 'head1' } });
    if (p.startsWith('/git/commits/')) return json({ tree: { sha: 'root' } });
    if (p === '/git/trees/root') return json({ tree: [{ path: 'models', type: 'tree', sha: 'models' }] });
    if (p === '/git/trees/models') return json({ tree: Object.keys(yamls).map((s) => ({ path: s, type: 'tree', sha: `t-${s}` })) });
    if (/^\/git\/trees\/t-.*\?recursive=1$/.test(p)) return json({ tree: [{ path: 'build.yaml', type: 'blob' }, { path: 'model.mpd', type: 'blob' }, { path: 'renders', type: 'tree' }, { path: 'renders/front.png', type: 'blob' }] });
    if (method === 'POST' && opts.readOnly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    if (p === '/git/blobs') return json({ sha: 'blob1' }, 201);
    if (p === '/git/trees') return json({ sha: 'tree1' }, 201);
    if (p === '/git/commits') return json({ sha: 'c0ffee123456' }, 201);
    if (p === '/git/refs/heads/main') return json({ object: { sha: 'c0ffee123456' } });
    return json({ message: 'Not Found' }, 404);
  });
  return calls;
}

async function openList(): Promise<HTMLElement> {
  const page = homePage();
  document.body.append(page);
  await until(() => !!page.querySelector('details.folder'));
  return page;
}

const folderOfRow = (page: HTMLElement, slug: string) => page.querySelector(`li[data-slug="${slug}"]`)?.closest('details')?.getAttribute('data-folder');
const button = (el: Element, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
function manage(page: HTMLElement, slug: string) {
  const li = page.querySelector(`li[data-slug="${slug}"]`)!;
  (li.querySelector('.manage-toggle') as HTMLButtonElement).click();
  return li.querySelector('.manage') as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => vi.unstubAllGlobals());

describe('model list grouped by folder (J7b)', () => {
  it('shows folders.yaml folders in order with descriptions; locked sets by slug; others and unfiled last', async () => {
    stubBuilds();
    const page = await openList();
    const groups = [...page.querySelectorAll('details.folder')].map((d) => [
      d.getAttribute('data-folder'),
      d.querySelector('.folder-count')!.textContent,
      [...d.querySelectorAll('li[data-slug]')].map((li) => li.getAttribute('data-slug')),
    ]);
    expect(groups).toEqual([
      ['My builds', '3 models', ['alphy', 'island', 'island-v2']],
      ['Reference', '1 model', ['omr-889-1-radar-truck']],
      ['Evals', '1 model', ['eval-t01-2026-12-12']],
      ['Held-out', '2 models', ['omr-374-1-fire-station', 'omr-8270-1-rough-terrain-crane']],
      ['Unfiled', '1 model', ['scratch']],
    ]);
    expect(page.querySelector('details[data-folder="Reference"] .folder-desc')!.textContent).toBe('Locked OMR sets the checker is calibrated against; never edited.');
    expect(page.querySelector('li[data-slug="omr-374-1-fire-station"] .batch')!.textContent).toBe('batch 1');
  });

  it('folders start closed, and stay open on this device once opened', async () => {
    stubBuilds();
    let page = await openList();
    expect(page.querySelectorAll('details.folder[open]')).toHaveLength(0);
    const evals = page.querySelector('details[data-folder="Evals"]') as HTMLDetailsElement;
    evals.open = true;
    evals.dispatchEvent(new Event('toggle'));
    page.remove();
    page = await openList();
    expect((page.querySelector('details[data-folder="Evals"]') as HTMLDetailsElement).open).toBe(true);
    expect((page.querySelector('details[data-folder="My builds"]') as HTMLDetailsElement).open).toBe(false);
  });

  it('without folders.yaml, groups by folder: lines alone', async () => {
    stubBuilds({ folders: null });
    const page = await openList();
    expect([...page.querySelectorAll('details.folder')].map((d) => d.getAttribute('data-folder'))).toEqual(['Evals', 'Held-out', 'My builds', 'Unfiled']);
  });
});

describe('Move to folder… (J7b)', () => {
  it('commits build.yaml with the new folder and moves the row', async () => {
    const calls = stubBuilds();
    const page = await openList();
    const panel = manage(page, 'alphy');
    button(panel, 'Move to folder…').click();
    const select = panel.querySelector('select') as HTMLSelectElement;
    expect([...select.options].map((o) => [o.value, o.disabled])).toEqual([
      ['My builds', true],
      ['Reference', false],
      ['Evals', false],
      ['Held-out', false],
    ]);
    select.value = 'Evals';
    button(panel, 'Move').click();
    await until(() => folderOfRow(page, 'alphy') === 'Evals');
    expect(page.querySelector('.manage-status')!.textContent).toBe('Moved alphy to Evals (commit c0ffee1).');
    const blob = calls.find((c) => c.method === 'POST' && c.path === '/git/blobs')!;
    expect(new TextDecoder().decode(fromBase64(blob.body.content))).toContain('folder: Evals          # a folder in folders.yaml');
    expect(calls.find((c) => c.path === '/git/commits' && c.method === 'POST')!.body.message).toMatch(/^alphy: move to folder Evals \(from My builds\)/);
  });

  it('explains that a locked model can’t be moved, and offers no folder list', async () => {
    const calls = stubBuilds();
    const page = await openList();
    const panel = manage(page, 'omr-889-1-radar-truck');
    button(panel, 'Move to folder…').click();
    expect(panel.querySelector('select')).toBeNull();
    expect(panel.querySelector('.note')!.textContent).toMatch(/^omr-889-1-radar-truck is locked, so it can't be moved: .* It is in Reference because folders\.yaml lists it there\./);
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('shows a read-only token’s message where the move failed', async () => {
    stubBuilds({ readOnly: true });
    const page = await openList();
    const panel = manage(page, 'scratch');
    button(panel, 'Move to folder…').click();
    expect(panel.querySelector('label')!.textContent).toBe('Move scratch from Unfiled to:');
    button(panel, 'Move').click();
    await until(() => !!panel.querySelector('.error'));
    expect(panel.querySelector('.error')!.textContent).toMatch(/^This token is read-only/);
    expect(folderOfRow(page, 'scratch')).toBe('Unfiled');
  });
});

describe('Delete model… (J7a)', () => {
  it('asks for the slug, then removes the folder in one commit and the row from the list', async () => {
    const calls = stubBuilds();
    const page = await openList();
    const panel = manage(page, 'alphy');
    button(panel, 'Delete model…').click();
    const input = panel.querySelector('input') as HTMLInputElement;
    const del = button(panel, 'Delete model');
    // the red question, with Cancel selected, which goes back to the actions
    expect(del.closest('.ask.loses')).not.toBeNull();
    expect(document.activeElement!.textContent).toBe('Cancel');
    expect(del.disabled).toBe(true);
    input.value = 'alph';
    input.dispatchEvent(new Event('input'));
    expect(del.disabled).toBe(true);
    input.value = 'alphy';
    input.dispatchEvent(new Event('input'));
    expect(del.disabled).toBe(false);
    del.click();
    await until(() => !page.querySelector('li[data-slug="alphy"]'));
    expect(page.querySelector('.manage-status')!.textContent).toBe('Deleted alphy: 3 files in one commit (c0ffee1). History keeps it.');
    expect(page.querySelector('details[data-folder="My builds"] .folder-count')!.textContent).toBe('2 models');
    const tree = calls.find((c) => c.method === 'POST' && c.path === '/git/trees')!.body.tree;
    expect(tree.map((e: any) => [e.path, e.sha])).toEqual([
      ['models/alphy/build.yaml', null],
      ['models/alphy/model.mpd', null],
      ['models/alphy/renders/front.png', null],
    ]);
    expect(calls.find((c) => c.method === 'POST' && c.path === '/git/commits')!.body.message.split('\n')[0]).toBe('Delete model alphy (Alphy)');
  });

  it('is blocked, with the reason, for a locked model and for a model a new version names', async () => {
    const calls = stubBuilds();
    const page = await openList();
    for (const [slug, why] of [
      ['omr-889-1-radar-truck', "Can’t delete. omr-889-1-radar-truck is locked, so it can't be deleted"],
      ['island', "Can’t delete. island can't be deleted while island-v2 names it in sources: (a new version of it). Delete island-v2 first."],
    ]) {
      const panel = manage(page, slug);
      button(panel, 'Delete model…').click();
      expect(panel.querySelector('input')).toBeNull();
      expect(button(panel, 'Delete model')).toBeUndefined();
      expect(panel.querySelector('.note.blocked')!.textContent).toContain(why);
    }
    // the new version itself may go
    const panel = manage(page, 'island-v2');
    button(panel, 'Delete model…').click();
    expect(panel.querySelector('input')).not.toBeNull();
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
});

describe('the included model (J7d)', () => {
  it('is Alphy, shown with no builds repo connected, hidden once one is, and shown again by the Settings switch', async () => {
    expect([...homePage().querySelectorAll('.card.demos li')].map((li) => li.getAttribute('data-slug'))).toEqual(['alphy']);
    stubBuilds();
    let page = await openList();
    expect(page.querySelector('.card.demos')).toBeNull();
    expect(page.querySelector('.demos-hidden')!.textContent).toBe('The included model is hidden while a builds repo is connected. Show it in Settings.');
    const settings = settingsPage(() => {});
    const box = settings.querySelector('#show-demos') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(settings.querySelector('label[for="show-demos"]')!.textContent).toBe('Show the included model');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(loadShowDemos(localStorage)).toBe(true);
    page.remove();
    page = await openList();
    expect(page.querySelector('.card.demos li[data-slug="alphy"]')).not.toBeNull();
    expect(page.querySelector('.demos-hidden')).toBeNull();
    saveShowDemos(localStorage, false);
    expect(loadShowDemos(localStorage)).toBe(false);
  });
  it('demosShown: no token, or the switch on', () => {
    expect(demosShown({ token: '' }, false)).toBe(true);
    expect(demosShown({ token: 't' }, false)).toBe(false);
    expect(demosShown({ token: 't' }, true)).toBe(true);
  });
});
