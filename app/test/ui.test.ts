// @vitest-environment happy-dom
/** UI tests for fixes from the first look at the live app (settings note, demo label, no-model page). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettings } from '../src/lib/settings.ts';
import { DEMO_NOTE, demoNotice } from '../src/source.ts';
import { homePage } from '../src/ui/home.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { settingsPage, TOKEN_SCOPE_NOTE } from '../src/ui/settings.ts';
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
    expect(TOKEN_SCOPE_NOTE).toBe("GitHub doesn't report a fine-grained token's scopes; make sure it has read-only Contents only.");
    expect(status.textContent).not.toMatch(/can push/i);
    expect(status.querySelector('.warn')).toBeNull();
  });
});

describe('demo models are labelled as box stand-ins', () => {
  it('on the models page', () => {
    const page = homePage();
    expect(DEMO_NOTE).toBe('Demo: parts shown as boxes. Real parts appear for models in AlphaBrick-Builds.');
    expect(page.querySelector('.demo-note')?.textContent).toBe(DEMO_NOTE);
  });
  it('on a demo model page, but not for local real-part fixtures or repo models', async () => {
    const demo = new ModelPage({ kind: 'demo', slug: 'small-cart', tab: 'view' });
    expect(demo.el.querySelector('.demo-note')?.textContent).toBe(DEMO_NOTE);
    demo.dispose();
    expect(demoNotice('packed~rover-like')).toBeNull();
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    vi.stubGlobal('fetch', async () => json({ message: 'Not Found' }, 404));
    const repo = new ModelPage({ kind: 'repo', slug: 'x', tab: 'view' });
    expect(repo.el.querySelector('.demo-note')).toBeNull();
    // let it finish (it fails: nothing in the stubbed repo) before fetch is unstubbed
    await until(() => !!window.__alphabrick?.error);
    repo.dispose();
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
    expect(seen).toEqual(['models/spike-rover/packed.mpd', 'models/spike-rover/model.mpd', 'models/spike-rover/build.yaml']);
    const text = page.el.textContent ?? '';
    expect(page.el.querySelector('h1')?.textContent).toBe('SPIKE rover (as built)');
    expect(page.el.querySelector('.no-model .badge.status-draft')?.textContent).toBe('draft');
    expect(page.el.querySelector('.no-model-label')?.textContent).toMatch(/^No model yet\./);
    expect(page.el.querySelector('.notes')?.textContent).toContain(SPIKE_NOTES);
    expect(page.el.querySelector('.error')).toBeNull();
    expect(page.el.querySelector('.stage')).toBeNull();
    expect(page.el.querySelector('.tabs')).toBeNull();
    expect(text).not.toMatch(/Could not load/);
    page.dispose();
  });
});
