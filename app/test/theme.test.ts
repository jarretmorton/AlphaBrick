// @vitest-environment happy-dom
/** Light, dark and system themes: storage, resolution, Settings picker, pre-paint script, CSS, 3D fade. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import HTML from '../index.html?raw';
import CART from '../test-fixtures/small-cart.mpd?raw';
import { loadModel } from '../src/lib/model.ts';
import { backgroundFor } from '../src/lib/render-settings.ts';
import { applyTheme, currentTheme, loadThemeMode, resolveTheme, saveThemeMode, SCENE_COLORS, THEME_EVENT, THEME_KEY, type ThemeMode } from '../src/lib/theme.ts';
import { settingsPage } from '../src/ui/settings.ts';
import { ModelScene } from '../src/viewer/scene.ts';

// vitest hands CSS imports to its CSS pipeline, even with ?raw: read the file itself
const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8');

/** Stub prefers-color-scheme; returns a function that flips it and notifies listeners. */
function systemDark(dark: boolean) {
  const listeners: (() => void)[] = [];
  const mq = { get matches() { return dark; }, media: '(prefers-color-scheme: dark)', addEventListener: (_: string, f: () => void) => listeners.push(f), removeEventListener() {} };
  vi.stubGlobal('matchMedia', () => mq);
  return (d: boolean) => {
    dark = d;
    listeners.forEach((f) => f());
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  delete document.documentElement.dataset.theme;
});
afterEach(() => vi.unstubAllGlobals());

describe('theme mode', () => {
  it('defaults to system; light and dark are stored, system clears the key', () => {
    expect(loadThemeMode()).toBe('system');
    saveThemeMode('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(loadThemeMode()).toBe('dark');
    saveThemeMode('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    localStorage.setItem(THEME_KEY, 'purple');
    expect(loadThemeMode()).toBe('system');
  });
  it('resolves system from the device setting', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('applies to <html>, tells listeners only on a change, and follows the system in system mode', async () => {
    const flip = systemDark(false);
    const seen: string[] = [];
    addEventListener(THEME_EVENT, (e) => seen.push((e as CustomEvent).detail));
    const { initTheme } = await import('../src/lib/theme.ts');
    expect(initTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    flip(true);
    expect(currentTheme()).toBe('dark');
    applyTheme();
    expect(seen).toEqual(['light', 'dark']); // the repeat apply did not fire
    saveThemeMode('light');
    flip(false);
    flip(true); // light chosen: the device setting no longer matters
    expect(currentTheme()).toBe('light');
  });
});

describe('Settings: theme picker', () => {
  it('Light · Dark · System buttons switch the theme at once and remember it', () => {
    systemDark(true);
    applyTheme();
    const page = settingsPage(() => {});
    document.body.append(page);
    const btn = (m: ThemeMode) => page.querySelector(`.theme-picker button[data-mode="${m}"]`) as HTMLButtonElement;
    expect([...page.querySelectorAll('.theme-picker button')].map((b) => b.textContent)).toEqual(['Light', 'Dark', 'System']);
    expect(btn('system').getAttribute('aria-pressed')).toBe('true');
    expect(currentTheme()).toBe('dark');
    btn('light').click();
    expect(currentTheme()).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(btn('light').getAttribute('aria-pressed')).toBe('true');
    expect(btn('system').getAttribute('aria-pressed')).toBe('false');
    btn('dark').click();
    expect(currentTheme()).toBe('dark');
    btn('system').click();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(currentTheme()).toBe('dark'); // device is dark
  });
});

describe('index.html sets the theme before first paint', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(HTML)![1];
  for (const stored of [null, 'light', 'dark', 'junk'])
    for (const dark of [false, true])
      it(`stored ${stored}, device ${dark ? 'dark' : 'light'}: same answer as theme.ts`, () => {
        systemDark(dark);
        if (stored) localStorage.setItem(THEME_KEY, stored);
        const bar = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
        bar.content = '';
        new Function(script)();
        expect(document.documentElement.dataset.theme).toBe(resolveTheme(loadThemeMode(), dark));
        const early = bar.content;
        applyTheme();
        expect(early).toBe(bar.content); // the phone's bar doesn't change color once the app starts
      });
});

describe('styles', () => {
  it('the dark theme sets every color variable the light theme sets', () => {
    const vars = (block: string) => new Set([...block.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
    const light = vars(/:root \{([\s\S]*?)\}/.exec(CSS)![1]);
    const dark = vars(/:root\[data-theme='dark'\] \{([\s\S]*?)\}/.exec(CSS)![1]);
    const layoutOnly = new Set(['--top-h', '--accent', '--accent-fg']);
    expect([...light].filter((v) => !layoutOnly.has(v) && !dark.has(v))).toEqual([]);
  });
});

describe('3D view: faded parts blend toward the theme background', () => {
  it('white in light mode, dark grey in dark mode', async () => {
    const model = await loadModel(CART, 'packed.mpd');
    const scene = new ModelScene(model, model.flatten(model.doc.main));
    const mesh = () => scene.root.getObjectsByProperty('isInstancedMesh', true)[0] as THREE.InstancedMesh;
    const colorAt0 = (fade: number) => {
      scene.apply(() => ({ visible: true, fade }));
      return mesh().getColorAt(0, new THREE.Color());
    };
    // fades are capped at 95% so parts never vanish into the background: compare with that blend
    const fadedColor = () => colorAt0(0).lerp(new THREE.Color(scene.opts.fadeTo), 0.95).getHex() === colorAt0(1).getHex() && scene.opts.fadeTo;
    // the page sets the fade color from the background setting ("theme" by default) and the theme
    scene.opts = { ...scene.opts, fadeTo: backgroundFor('theme', 'light').fadeTo };
    expect(fadedColor()).toBe(SCENE_COLORS.light.fadeTo);
    scene.opts = { ...scene.opts, fadeTo: backgroundFor('theme', 'dark').fadeTo };
    expect(fadedColor()).toBe(SCENE_COLORS.dark.fadeTo);
    scene.dispose();
  });
});
