// @vitest-environment happy-dom
/** The app version string: injected at build time, shown in the header, About and Settings. */
import { beforeEach, describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { buildInfo } from '../build-info.ts';
import { APP_BUILD, commitUrl, versionText } from '../src/lib/version.ts';
import { aboutPage } from '../src/ui/about.ts';
import { settingsPage } from '../src/ui/settings.ts';
import { versionEl } from '../src/ui/version.ts';

const SHA = 'abc1234def5678abc1234def5678abc1234def56';
const B = { version: '0.2.0', commit: SHA, date: '2026-12-13' };
const SHOWN = /^v\d+\.\d+\.\d+ · [0-9a-f]{7} · \d{4}-\d{2}-\d{2}$/;

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

describe('build info', () => {
  it('takes the version from package.json, the commit from GITHUB_SHA, the date in UTC', () => {
    const b = buildInfo({ GITHUB_SHA: SHA }, new Date('2026-12-13T23:30:00Z'));
    expect(b).toEqual({ version: pkg.version, commit: SHA, date: '2026-12-13' });
  });
  it('falls back to git locally, and leaves out a commit that is not a SHA', () => {
    expect(buildInfo({}).commit).toMatch(/^[0-9a-f]{40}$/); // this checkout
    expect(buildInfo({ GITHUB_SHA: 'not a sha' }).commit).toMatch(/^([0-9a-f]{40})?$/);
  });
  it('is injected into the app (Vite define) and matches package.json', () => {
    expect(APP_BUILD.version).toBe(pkg.version);
    expect(versionText()).toMatch(SHOWN);
  });
});

describe('version string', () => {
  it('reads "v0.2.0 · abc1234 · 2026-12-13" and the SHA links to the commit', () => {
    expect(versionText(B)).toBe('v0.2.0 · abc1234 · 2026-12-13');
    const el = versionEl(B);
    expect(el.textContent).toBe('v0.2.0 · abc1234 · 2026-12-13');
    const a = el.querySelector('a')!;
    expect(a.textContent).toBe('abc1234');
    expect(a.getAttribute('href')).toBe(`https://github.com/jarretmorton/AlphaBrick/commit/${SHA}`);
    expect(commitUrl(B)).toBe(a.getAttribute('href'));
  });
  it('without a known commit: no link, no empty separator', () => {
    const el = versionEl({ ...B, commit: '' });
    expect(el.textContent).toBe('v0.2.0 · 2026-12-13');
    expect(el.querySelector('a')).toBeNull();
  });
  it('renders on the About and Settings pages', () => {
    for (const page of [aboutPage(), settingsPage(() => {})]) {
      const v = page.querySelector('.app-version')!;
      expect(v.textContent).toBe(versionText());
      expect(v.textContent).toMatch(SHOWN);
      expect(v.querySelector('a')?.getAttribute('href')).toBe(commitUrl());
    }
  });
  it('renders in the header of every page', async () => {
    document.body.append(Object.assign(document.createElement('div'), { id: 'app' }));
    for (const hash of ['#/', '#/settings', '#/about']) {
      location.hash = hash;
      await import('../src/main.ts'); // first time renders; later hashchange re-renders
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      const inHeader = document.querySelectorAll('header.top .app-version');
      expect(inHeader).toHaveLength(1);
      expect(inHeader[0].textContent).toBe(versionText());
      expect(inHeader[0].querySelector('a')?.getAttribute('href')).toBe(commitUrl());
      expect(document.querySelector('footer')).toBeNull();
      expect(document.querySelector('main')!.childElementCount).toBe(1);
    }
  });
});
