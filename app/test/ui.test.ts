// @vitest-environment happy-dom
/** UI tests: fixes from the first look at the live app (settings note, no-model page; the included model); D7 state badges. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings, saveShowDemos } from '../src/lib/settings.ts';
import { DemoSource } from '../src/source.ts';
import { homePage } from '../src/ui/home.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { settingsPage, TOKEN_SCOPE_HINT, TOKEN_SCOPE_NOTE } from '../src/ui/settings.ts';
import { deviceOf, GitHubClient, parseRepoInput } from '../src/lib/github.ts';
import CART from '../test-fixtures/small-cart.mpd?raw';
import { failingReport, passingReport } from './check-reports.ts';
import { noNetwork } from './included.ts';
import { SPIKE_NOTES, SPIKE_YAML } from './spike-rover-yaml.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => vi.unstubAllGlobals());

describe('settings: token test', () => {
  it('shows the neutral scope note, not a push warning, even when the API reports push for the owner', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/repos/me/builds')) return json({ full_name: 'me/builds', private: true, default_branch: 'main', permissions: { admin: true, push: true, pull: true } });
      if (url.includes('/contents/models')) return json([{ name: 'spike-rover', path: 'models/spike-rover', type: 'dir', sha: 'x', size: 0 }]);
      return json({ message: 'Not Found' }, 404);
    });
    const page = settingsPage(() => {});
    document.body.append(page);
    (page.querySelector('#repo') as HTMLInputElement).value = 'me/builds';
    (page.querySelector('#token') as HTMLInputElement).value = 'github_pat_test';
    [...page.querySelectorAll('button')].find((b) => b.textContent === 'Test connection')!.click();
    const status = page.querySelector('.status')!;
    await until(() => /Token works/.test(status.textContent ?? ''));
    expect(status.textContent).toContain(TOKEN_SCOPE_NOTE);
    expect(TOKEN_SCOPE_NOTE).toBe("GitHub doesn't report a fine-grained token's scopes; make sure it has Contents read and write on the builds repo only, and nothing else.");
    expect(status.textContent).not.toMatch(/can push/i);
    expect(status.querySelector('.warn')).toBeNull();
  });
});

describe('token text (plan D16 amended: Contents read and write on the builds repo only)', () => {
  it('Settings: label, scope note and steps ask for read and write on the builds repo only', () => {
    const page = settingsPage(() => {});
    const text = page.textContent ?? '';
    expect(page.querySelector('label[for="token"]')!.textContent).toBe('Access token');
    expect(page.querySelector('.token-hint')!.textContent).toBe(TOKEN_SCOPE_HINT);
    const steps = [...page.querySelectorAll('.help li')].map((li) => li.textContent);
    expect(steps).toContain('Permissions → Repository → Contents: Read and write. Nothing else (GitHub adds Metadata: Read-only by itself).');
    expect(steps.some((x) => /Only select repositories → your builds repo \(AlphaBrick-Builds\) and no other/.test(x ?? ''))).toBe(true);
    expect(text).not.toMatch(/Read-only token|Contents: Read-only\./);
  });
  it('home page asks for the same token', () => {
    const text = homePage().textContent ?? '';
    expect(text).toContain('Connect this device to the builds repo with a fine-grained token: Contents read and write on the builds repo only.');
    expect(text).not.toMatch(/read-only token/i);
  });
  it('error messages ask for read and write; a write with an older read-only token still says it is read-only', async () => {
    const client = new GitHubClient({ repo: 'me/builds', token: 't' }, { fetch: async () => json({ message: 'Bad credentials' }, 401) });
    await expect(client.text('models')).rejects.toThrow(/Contents read and write on me\/builds only/);
    await expect(new GitHubClient({ repo: 'me/builds', token: '' }).text('x')).rejects.toThrow(/Contents read and write/);
    const ro = new GitHubClient({ repo: 'me/builds', token: 't' });
    const err = await ro.toWriteError(json({ message: 'Resource not accessible by personal access token' }, 403), 'the swap');
    expect(err.kind).toBe('read-only');
    expect(err.message).toMatch(/^This token is read-only/);
  });
});

describe('Settings: GitHub sync (kept like HarkenJot’s)', () => {
  const button = (page: Element, name: string) => [...page.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
  it('fields and buttons, in order; the how-to is folded', () => {
    const sync = settingsPage(() => {}).querySelector('.github-sync')!;
    expect([...sync.querySelectorAll('.form label')].map((l) => l.textContent)).toEqual(['Repository', 'Branch', 'Access token', 'Token expires on', 'This device’s name']);
    expect([...sync.querySelectorAll('.form > .actions button')].map((b) => b.textContent)).toEqual(['Save', 'Test connection', 'Forget token']);
    const branch = sync.querySelector('#branch') as HTMLInputElement;
    expect([branch.value, branch.placeholder]).toEqual(['', 'Almost always main']);
    expect((sync.querySelector('details.help') as HTMLDetailsElement).open).toBe(false);
  });
  it('saves the device name; Show reveals the token; Forget asks first and keeps the rest', async () => {
    saveSettings(localStorage, { repo: 'me/builds', token: 'github_pat_x', branch: 'main', tokenExpires: '2027-03-01' });
    const page = settingsPage(() => {});
    document.body.append(page);
    const token = page.querySelector('#token') as HTMLInputElement;
    expect([token.type, token.value]).toEqual(['password', 'github_pat_x']);
    button(page, 'Show').click();
    expect(token.type).toBe('text');
    (page.querySelector('#device') as HTMLInputElement).value = 'kitchen tablet';
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(loadSettings(localStorage).device).toBe('kitchen tablet');
    button(page, 'Forget token').click();
    expect(loadSettings(localStorage).token).toBe('github_pat_x'); // only asked so far
    button(page, 'Forget it').click();
    await until(() => /Token and cached files removed/.test(page.querySelector('.status')!.textContent ?? ''));
    expect(loadSettings(localStorage)).toEqual({ repo: 'me/builds', token: '', branch: 'main', device: 'kitchen tablet', tokenExpires: '' });
    expect(token.value).toBe('');
  });
  it('a branch left empty is saved as main', () => {
    const page = settingsPage(() => {});
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(loadSettings(localStorage).branch).toBe('main');
    expect((page.querySelector('#branch') as HTMLInputElement).value).toBe('main');
  });
  it('a branch that isn’t there is named, with the repo’s own main branch', async () => {
    vi.stubGlobal('fetch', async (url: string) => (url.endsWith('/repos/me/builds') ? json({ full_name: 'me/builds', private: true, default_branch: 'trunk' }) : json({ message: 'Not Found' }, 404)));
    saveSettings(localStorage, { repo: 'me/builds', token: 'github_pat_t', branch: '', tokenExpires: '' });
    const page = settingsPage(() => {});
    button(page, 'Test connection').click();
    await until(() => /main branch is called trunk/.test(page.querySelector('.status')!.textContent ?? ''));
  });
  it('Save and Test refuse a classic token; one saved earlier is still used until replaced', async () => {
    saveSettings(localStorage, { repo: 'me/builds', token: 'ghp_old', branch: 'main', tokenExpires: '' });
    const auth: (string | null)[] = [];
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => (auth.push(new Headers(init?.headers).get('authorization')), json({ full_name: 'me/builds', private: true, default_branch: 'main' })));
    const page = settingsPage(() => {});
    const status = () => page.querySelector('.status')!.textContent;
    (page.querySelector('#device') as HTMLInputElement).value = 'phone';
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(status()).toMatch(/^Use a fine-grained token \(it starts with github_pat_\)/);
    button(page, 'Test connection').click();
    expect(status()).toMatch(/^Use a fine-grained token/);
    expect(auth).toEqual([]);
    expect(loadSettings(localStorage)).toMatchObject({ token: 'ghp_old' });
    expect(loadSettings(localStorage).device).not.toBe('phone');
    await new GitHubClient(loadSettings(localStorage)).repoInfo();
    expect(auth[0]).toMatch(/ghp_old$/);
  });
  it('Test refuses a public repo', async () => {
    vi.stubGlobal('fetch', async () => json({ full_name: 'me/builds', private: false, default_branch: 'main' }));
    saveSettings(localStorage, { repo: 'me/builds', token: 'github_pat_t', branch: '', tokenExpires: '' });
    const page = settingsPage(() => {});
    button(page, 'Test connection').click();
    await until(() => /me\/builds is public\. Your builds only ever go into a private repo\./.test(page.querySelector('.status')!.textContent ?? ''));
    expect(page.querySelector('.status')!.textContent).not.toMatch(/Token works/);
  });
  it('a pasted github.com address is saved as owner/name', () => {
    const page = settingsPage(() => {});
    const repo = page.querySelector('#repo') as HTMLInputElement;
    repo.value = ' https://github.com/me/builds.git ';
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect([repo.value, loadSettings(localStorage).repo]).toEqual(['me/builds', 'me/builds']);
    expect(['me/builds', 'github.com/me/builds/', 'www.github.com/me/a.b'].map(parseRepoInput)).toEqual(['me/builds', 'me/builds', 'me/a.b']);
    expect(['builds', 'https://gitlab.com/me/builds', 'https://github.com/me/builds/tree/main', ''].map(parseRepoInput)).toEqual([null, null, null, null]);
  });
  it('the device’s name is the last line of each commit message', async () => {
    const sent: string[] = [];
    const fetch = async (_: string, init?: RequestInit) => (sent.push(JSON.parse(String(init!.body)).message), json({ commit: { sha: 'c' }, content: { sha: 'b' } }));
    await new GitHubClient({ repo: 'me/builds', token: 't', device: 'phone' }, { fetch }).putFile('main', 'a', new Uint8Array(), 'x: y\n\nSaved from the AlphaBrick app.', null);
    await new GitHubClient({ repo: 'me/builds', token: 't' }, { fetch }).createFile('main', 'a', new Uint8Array(), 'x: y');
    expect(sent).toEqual(['x: y\n\nSaved from the AlphaBrick app.\n\nDevice: phone', 'x: y']);
    expect(sent.map(deviceOf)).toEqual(['phone', null]);
  });
});

describe('the included model (Alphy)', () => {
  const PACKED = '0 FILE model.ldr\n0 Alphy, packed\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n0 STEP\n';
  it('opens the copy packed with its parts when the site has one', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response(PACKED)));
    expect(await new DemoSource().packed('alphy')).toEqual({ kind: 'model', text: PACKED, file: 'packed.mpd' });
    expect(asked[0]).toMatch(/models\/alphy\.mpd$/);
  });
  it('falls back to model.mpd: no packed copy, a web page in its place, or offline', async () => {
    for (const reply of [async () => new Response('', { status: 404 }), async () => new Response('<!doctype html>'), async () => { throw new TypeError('offline'); }]) {
      vi.stubGlobal('fetch', reply);
      const r = await new DemoSource().packed('alphy');
      expect(r).toMatchObject({ kind: 'model', file: 'model.mpd' });
      expect(r.kind === 'model' && r.text).toMatch(/4733\.dat/);
    }
  });
  it('a model that no longer comes with the app says so', async () => {
    await expect(new DemoSource().packed('small-cart')).rejects.toThrow('No model “small-cart” comes with the app.');
  });
});

describe('a model folder with build.yaml but no model.mpd', () => {
  it('shows title, status and notes with "No model yet", not an error', async () => {
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const path = decodeURIComponent(new URL(url).pathname);
      seen.push(path.replace('/repos/me/builds/contents/', ''));
      if (path.endsWith('models/spike-rover/build.yaml')) return new Response(SPIKE_YAML, { status: 200 });
      return json({ message: 'Not Found' }, 404);
    });
    const page = new ModelPage({ kind: 'repo', slug: 'spike-rover', tab: 'view' });
    document.body.append(page.el);
    await until(() => !!window.__alphabrick?.empty || !!window.__alphabrick?.error);
    expect(window.__alphabrick?.error).toBeUndefined();
    expect([...new Set(seen.filter((p) => p.endsWith('.mpd')))]).toEqual(['models/spike-rover/packed.mpd', 'models/spike-rover/model.mpd']);
    expect(seen.filter((p) => p.endsWith('build.yaml'))).toHaveLength(1); // shared by the header and the page
    const text = page.el.textContent ?? '';
    expect(page.el.querySelector('h1')?.textContent).toBe('SPIKE rover (as built)');
    await until(() => !page.el.querySelector('.check-pending'));
    expect(badges(page.el)).toEqual(['Draft', 'not checked yet']);
    expect(page.el.querySelector('.no-model-label')?.textContent).toMatch(/^No model yet\./);
    expect(page.el.querySelector('.notes')?.textContent).toContain(SPIKE_NOTES);
    expect(page.el.querySelector('.error')).toBeNull();
    expect(page.el.querySelector('.stage')).toBeNull();
    expect(page.el.querySelector('.tabs')).toBeNull();
    expect(text).not.toMatch(/Could not load/);
    page.dispose();
  });
});

const badges = (el: Element) => [...el.querySelectorAll('.badge')].map((b) => b.textContent);

/** A builds repo behind a stubbed fetch: path -> body (string, or JSON for objects). */
function stubRepo(files: Record<string, unknown>) {
  saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
    const body = files[path];
    if (body == null) return json({ message: 'Not Found' }, 404);
    return typeof body === 'string' ? new Response(body, { status: 200 }) : json(body);
  });
}

describe('D7 model states and check results', () => {
  const dir = (name: string) => ({ name, path: `models/${name}`, type: 'dir', sha: name, size: 0 });

  it('model list: a state badge and a check badge per model; missing fields count as draft', async () => {
    stubRepo({
      models: [dir('island'), dir('rover'), dir('verified'), dir('bare'), dir('noyaml')],
      'models/island/build.yaml': 'title: Serpent Island\nstatus: draft\nlocked: false\n',
      'models/island/check.json': failingReport,
      'models/rover/build.yaml': 'title: Rover\nstatus: ready\n',
      'models/rover/check.json': passingReport,
      'models/verified/build.yaml': 'title: Verified rover\nstatus: ready\nlocked: true\n',
      'models/verified/check.json': passingReport,
      'models/bare/build.yaml': 'title: Bare\n',
    });
    saveShowDemos(localStorage, true); // the included model is hidden once a repo is connected, unless shown (J7d)
    const page = homePage();
    document.body.append(page);
    await until(() => page.querySelectorAll('li[data-slug]').length > 5 && !page.querySelector('.check-pending'));
    const row = (slug: string) => badges(page.querySelector(`li[data-slug="${slug}"]`)!);
    expect(row('island')).toEqual(['Draft', 'failing (6 blocking)']);
    expect(row('rover')).toEqual(['Ready', 'passing']);
    expect(row('verified')).toEqual(['Locked', 'passing']);
    expect(row('bare')).toEqual(['Draft', 'not checked yet']);
    expect(row('noyaml')).toEqual(['Draft', 'not checked yet']);
    expect(page.querySelector('li[data-slug="island"] .badge.check-failing')).not.toBeNull();
    // the included model keeps its own badge and gets a check badge from its check.json
    expect(row('alphy')).toEqual(['included', 'passing']);
  });

  it('model page: a failing draft shows the badges and a blocking summary that opens the Check tab', async () => {
    stubRepo({ 'models/island/packed.mpd': CART, 'models/island/build.yaml': 'title: Serpent Island\nstatus: draft\n', 'models/island/check.json': failingReport });
    location.hash = '#/repo/island/view';
    const page = new ModelPage({ kind: 'repo', slug: 'island', tab: 'view' });
    document.body.append(page.el);
    const line = page.el.querySelector('.check-line') as HTMLElement;
    await until(() => !line.hidden);
    expect(badges(page.el.querySelector('.model-bar')!)).toEqual(['Draft', 'failing (6 blocking)']);
    expect(line.textContent).toBe('6 blocking: L1 2, L2 1, L3 3');
    line.querySelector('button')!.click();
    expect(location.hash).toBe('#/repo/island/check');
    await until(() => !!window.__alphabrick?.error || window.__alphabrick?.timing.total != null);
    // build.yaml's title wins over the model file's own ("Small cart (test fixture)"), whichever arrives last
    expect(page.el.querySelector('h1')?.textContent).toBe('Serpent Island');
    expect(document.title).toBe('Serpent Island · AlphaBrick');
    page.dispose();
  });

  it('model page: a passing ready model and a locked one show no blocking line', async () => {
    for (const [yaml, label] of [
      ['status: ready\n', 'Ready'],
      ['status: ready\nlocked: true\n', 'Locked'],
    ]) {
      stubRepo({ 'models/r/packed.mpd': CART, 'models/r/build.yaml': yaml, 'models/r/check.json': passingReport });
      window.__alphabrick = undefined;
      const page = new ModelPage({ kind: 'repo', slug: 'r', tab: 'view' });
      await until(() => !page.el.querySelector('.check-pending'));
      expect(badges(page.el.querySelector('.model-bar')!)).toEqual([label, 'passing']);
      expect((page.el.querySelector('.check-line') as HTMLElement).hidden).toBe(true);
      await until(() => !!window.__alphabrick?.error || window.__alphabrick?.timing.total != null);
      expect(page.el.querySelector('h1')?.textContent).toBe('Small cart (test fixture)'); // no title in build.yaml: the model's own
      page.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('included model page: check badge, no state badge or blocking line', async () => {
    noNetwork();
    const page = new ModelPage({ kind: 'demo', slug: 'alphy', tab: 'view' });
    await until(() => !page.el.querySelector('.check-pending'));
    expect(badges(page.el.querySelector('.model-bar')!)).toEqual(['passing']);
    expect((page.el.querySelector('.check-line') as HTMLElement).hidden).toBe(true);
    await until(() => !!window.__alphabrick?.error || window.__alphabrick?.timing.total != null);
    page.dispose();
  });
});
