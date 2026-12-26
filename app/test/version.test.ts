// @vitest-environment happy-dom
/** The app version string: injected at build time, shown in the header, About and Settings. */
import { beforeEach, describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { buildInfo } from '../build-info.ts';
import { APP_BUILD, commitUrl, versionText } from '../src/lib/version.ts';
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
  it('renders in About, at the bottom of Settings', () => {
    const page = settingsPage(() => {});
    const about = page.querySelector('#about')!;
    expect(page.lastElementChild).toBe(about);
    expect((about as HTMLDetailsElement).open).toBe(false); // folded until tapped
    const v = about.querySelector('.app-version')!;
    expect(v.textContent).toBe(versionText());
    expect(v.textContent).toMatch(SHOWN);
    expect(v.querySelector('a')?.getAttribute('href')).toBe(commitUrl());
  });
  it('renders in the header of every page', async () => {
    document.body.append(Object.assign(document.createElement('div'), { id: 'app' }));
    for (const hash of ['#/', '#/settings', '#/about']) {
      location.hash = hash;
      await import('../src/main.ts'); // first time renders; later hashchange re-renders
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      // the header shows the version alone, inside the reload button; the commit and date are in About
      const inHeader = document.querySelectorAll('header.top .app-version');
      expect(inHeader).toHaveLength(1);
      expect(inHeader[0].textContent).toBe(versionText().split(' · ')[0]);
      expect(inHeader[0].closest('button.brand')).not.toBeNull();
      expect(document.querySelectorAll('header.top nav [aria-current="page"]')).toHaveLength(1);
      if (hash === '#/about') expect(document.querySelector<HTMLDetailsElement>('main #about')?.open).toBe(true);
      expect(document.querySelector('footer')).toBeNull();
      expect(document.querySelector('main')!.childElementCount).toBe(1);
    }
  });
});
