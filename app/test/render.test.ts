// @vitest-environment happy-dom
/** 3D view settings: storage, helpers, what the scene draws, and the on-screen panel. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import CART from '../test-fixtures/small-cart.mpd?raw';
import { loadModel } from '../src/lib/model.ts';
import {
  backgroundFor, DEFAULT_RENDER, effectiveEdges, loadRender, normalizeRender, NO_SUBMODEL_COLOR, orthoHalfHeight, PALETTE,
  perspectiveDistance, pixelRatioFor, RENDER_KEY, saveRender, SAVER_EDGE_LIMIT, type RenderSettings,
} from '../src/lib/render-settings.ts';
import { SCENE_COLORS } from '../src/lib/theme.ts';
import { renderPanel } from '../src/ui/render-panel.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ModelScene } from '../src/viewer/scene.ts';

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});
afterEach(() => vi.unstubAllGlobals());

/** A builds repo holding one model, the small cart. */
function stubCart() {
  saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: 'main', tokenExpires: '' });
  vi.stubGlobal('fetch', async (url: string) => (url.includes('/contents/models/cart/packed.mpd') ? new Response(CART) : new Response('{"message":"Not Found"}', { status: 404 })));
}

describe('render settings', () => {
  it('defaults, and tolerant reading of stored values', () => {
    expect(loadRender()).toEqual(DEFAULT_RENDER);
    localStorage.setItem(RENDER_KEY, '{not json');
    expect(loadRender()).toEqual(DEFAULT_RENDER);
    expect(normalizeRender({ edges: 'purple', fade: 9, transOpacity: -1, shadow: 'yes', camera: 'ortho', extra: 1 })).toEqual({
      ...DEFAULT_RENDER,
      fade: 1.5,
      transOpacity: 0.1,
      camera: 'ortho',
    });
  });
  it('starts with soft edges and the ground shadow on', () => {
    expect(loadRender()).toMatchObject({ edges: 'soft', shadow: true });
  });
  it('settings saved before 0.30.0 take the new defaults, keeping what was changed', () => {
    const old = (o: object) => localStorage.setItem('alphabrick.render.v1', JSON.stringify({ ...DEFAULT_RENDER, edges: 'on', shadow: false, ...o }));
    old({ lighting: 'bright', fade: 0.5 });
    expect(loadRender()).toEqual({ ...DEFAULT_RENDER, lighting: 'bright', fade: 0.5 });
    old({ edges: 'off' });
    expect(loadRender()).toEqual({ ...DEFAULT_RENDER, edges: 'off' });
    saveRender({ ...DEFAULT_RENDER, edges: 'on', shadow: false }); // chosen since: it stays
    expect(loadRender()).toMatchObject({ edges: 'on', shadow: false });
  });
  it('reads settings stored with the old colourBy spelling', () => {
    expect(normalizeRender({ colourBy: 'colour' }).colorBy).toBe('color');
    expect(normalizeRender({ colourBy: 'step' }).colorBy).toBe('step');
    expect(normalizeRender({ colourBy: 'step', colorBy: 'submodel' }).colorBy).toBe('submodel');
  });
  it('round-trips through storage', () => {
    const s: RenderSettings = { edges: 'soft', lighting: 'bright', background: 'gradient', colorBy: 'submodel', camera: 'ortho', shadow: true, smooth: false, transOpacity: 0.3, fade: 0.5, quality: 'saver' };
    saveRender(s);
    expect(loadRender()).toEqual(s);
  });
  it('background: "theme" follows the theme; faded parts blend toward a color near the background', () => {
    for (const t of ['light', 'dark'] as const) expect(backgroundFor('theme', t)).toEqual({ clear: SCENE_COLORS[t].clear, gradient: null, fadeTo: SCENE_COLORS[t].fadeTo });
    expect(backgroundFor('white', 'dark').clear).toBe(0xffffff);
    expect(backgroundFor('gradient', 'light').gradient).not.toEqual(backgroundFor('gradient', 'dark').gradient);
  });
  it('quality: pixel ratio, and Saver drops edges only on very large models', () => {
    expect(pixelRatioFor('saver', 3, true)).toBe(1);
    expect(pixelRatioFor('auto', 3, true)).toBe(2);
    expect(pixelRatioFor('high', 3, true)).toBe(3);
    expect(effectiveEdges({ edges: 'on', quality: 'saver' }, SAVER_EDGE_LIMIT + 1)).toBe('off');
    expect(effectiveEdges({ edges: 'soft', quality: 'saver' }, 1000)).toBe('soft');
    expect(effectiveEdges({ edges: 'on', quality: 'auto' }, 10 * SAVER_EDGE_LIMIT)).toBe('on');
  });
  it('switching camera keeps the apparent size', () => {
    expect(perspectiveDistance(orthoHalfHeight(500, 35), 35)).toBeCloseTo(500);
  });
});

describe('scene options', async () => {
  const model = await loadModel(CART, 'packed.mpd');
  const make = () => new ModelScene(model, model.flatten(model.doc.main));
  /** Instance color of part id `id` (sRGB hex), and the edge colors (sRGB triples) drawn. */
  const colorOf = (s: ModelScene, id: number) => {
    for (const m of s.root.getObjectsByProperty('isInstancedMesh', true) as THREE.InstancedMesh[]) {
      const ids = m.userData.ids as Int32Array;
      for (let i = 0; i < m.count; i++) if (ids[i] === id) return m.getColorAt(i, new THREE.Color()).getHex();
    }
    return null;
  };
  const edges = (s: ModelScene) => (s.root.children.filter((o) => (o as THREE.LineSegments).isLineSegments) as THREE.LineSegments[]);
  const drawnEdges = (s: ModelScene) => edges(s).reduce((n, l) => n + (l.visible ? (l.geometry as THREE.InstancedBufferGeometry).instanceCount : 0), 0);

  it('edges: on draws one set per part, off draws none, soft moves edge colors toward the part color', () => {
    const s = make();
    s.apply(() => ({ visible: true }));
    expect(drawnEdges(s)).toBe(9);
    const on = [...(edges(s)[0].geometry.getAttribute('iColor').array as Float32Array).slice(0, 3)];
    s.opts = { ...s.opts, edges: 'soft' };
    s.apply(() => ({ visible: true }));
    const soft = [...(edges(s)[0].geometry.getAttribute('iColor').array as Float32Array).slice(0, 3)];
    expect(soft).not.toEqual(on);
    s.opts = { ...s.opts, edges: 'off' };
    s.apply(() => ({ visible: true }));
    expect(drawnEdges(s)).toBe(0);
  });
  it('color by step and by submodel; tints (highlights, diff) still win', () => {
    const s = make();
    s.opts = { ...s.opts, colorBy: 'step' };
    s.apply(() => ({ visible: true }));
    for (const p of s.parts) expect(colorOf(s, p.id)).toBe(new THREE.Color(PALETTE[p.step % 12]).getHex());
    s.opts = { ...s.opts, colorBy: 'submodel' };
    s.apply((p) => (p.id === 0 ? { visible: true, tint: 0xef4444 } : { visible: true }));
    expect(colorOf(s, 0)).toBe(new THREE.Color(0xef4444).getHex());
    expect(colorOf(s, 1)).toBe(new THREE.Color(NO_SUBMODEL_COLOR).getHex()); // placed directly in the main model
    expect(colorOf(s, 4)).toBe(new THREE.Color(PALETTE[0]).getHex()); // in cab.ldr
    expect(s.submodelLegend()).toEqual([{ name: 'cab.ldr', color: PALETTE[0] }]);
  });
  it('fade strength scales fading; 0 turns it off', () => {
    const s = make();
    s.apply(() => ({ visible: true }));
    const natural = colorOf(s, 0);
    s.apply(() => ({ visible: true, fade: 0.6 }));
    const faded = colorOf(s, 0);
    expect(faded).not.toBe(natural);
    s.opts = { ...s.opts, fadeStrength: 0 };
    s.apply(() => ({ visible: true, fade: 0.6 }));
    expect(colorOf(s, 0)).toBe(natural);
  });
  it('see-through opacity and flat shading reach the materials; apply bumps the version (shadow redraw)', () => {
    const s = make();
    s.apply(() => ({ visible: true }));
    const v = s.version;
    s.setTransOpacity(0.3);
    s.setFlat(true);
    s.apply(() => ({ visible: true }));
    expect(s.version).toBe(v + 1);
    const mats = (s.root.getObjectsByProperty('isInstancedMesh', true) as THREE.InstancedMesh[]).map((m) => m.material as THREE.MeshStandardMaterial);
    expect(mats.every((m) => m.flatShading)).toBe(true);
    // small-cart has no see-through parts: check the shared trans material through a scene that draws one
    s.apply(() => ({ visible: true, ghost: true }));
    expect((s.root.getObjectsByProperty('isInstancedMesh', true) as THREE.InstancedMesh[]).some((m) => (m.material as THREE.Material).transparent)).toBe(true);
  });
});

describe('render panel', () => {
  function setup() {
    let s: RenderSettings = { ...DEFAULT_RENDER };
    const set = vi.fn((next: RenderSettings) => (s = next));
    const close = vi.fn();
    const p = renderPanel({ get: () => s, set, legend: () => [{ name: 'cab.ldr', color: PALETTE[0] }], close });
    document.body.append(p.el);
    const btn = (key: string, value: string) => p.el.querySelector(`button[data-key="${key}"][data-value="${value}"]`) as HTMLButtonElement;
    return { get: () => s, set, close, p, btn };
  }
  it('shows every setting with the current value pressed', () => {
    const { p, btn } = setup();
    expect([...p.el.querySelectorAll('.rp-label')].map((l) => l.textContent)).toEqual([
      'Edges', 'Lighting', 'Background', 'Color by', 'Camera', 'Ground shadow', 'Smooth shading', 'See-through parts', 'Fade strength', 'Quality',
    ]);
    expect(btn('edges', 'soft').getAttribute('aria-pressed')).toBe('true');
    expect(btn('shadow', 'true').getAttribute('aria-pressed')).toBe('true');
  });
  it('a tap changes the setting at once; sliders change it while dragging; Reset restores defaults', () => {
    const t = setup();
    t.btn('edges', 'off').click();
    expect(t.get().edges).toBe('off');
    expect(t.btn('edges', 'off').getAttribute('aria-pressed')).toBe('true');
    t.btn('shadow', 'false').click();
    t.btn('camera', 'ortho').click();
    expect(t.get()).toMatchObject({ edges: 'off', shadow: false, camera: 'ortho' });
    const slider = t.p.el.querySelector('input[data-key="transOpacity"]') as HTMLInputElement;
    slider.value = '30';
    slider.dispatchEvent(new Event('input'));
    expect(t.get().transOpacity).toBeCloseTo(0.3);
    expect(t.p.el.querySelector('input[data-key="transOpacity"]')).toBe(slider); // not redrawn mid-drag
    [...t.p.el.querySelectorAll('button')].find((b) => b.textContent === 'Reset')!.click();
    expect(t.get()).toEqual(DEFAULT_RENDER);
  });
  it('color by submodel shows a legend; close calls back', () => {
    const t = setup();
    expect(t.p.el.querySelector('.rp-legend')).toBeNull();
    t.btn('colorBy', 'submodel').click();
    expect(t.p.el.querySelector('.rp-legend')?.textContent).toBe('cab');
    t.btn('colorBy', 'step').click();
    expect(t.p.el.querySelector('.rp-legend')?.textContent).toMatch(/repeat every 12 steps/);
    (t.p.el.querySelector('.rp-close') as HTMLButtonElement).click();
    expect(t.close).toHaveBeenCalled();
  });
});

describe('settings panel placement on the model page', () => {
  /** Stub the desktop-width media query; returns a function that crosses the breakpoint. */
  function width(wide: boolean) {
    const listeners: (() => void)[] = [];
    vi.stubGlobal('matchMedia', (q: string) => ({
      get matches() { return q.includes('min-width: 900px') ? wide : false; },
      media: q,
      addEventListener: (_: string, f: () => void) => listeners.push(f),
      removeEventListener() {},
    }));
    return (w: boolean) => {
      wide = w;
      listeners.forEach((f) => f());
    };
  }
  async function page() {
    stubCart();
    const p = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view' });
    document.body.append(p.el);
    // the 3D view can't start without WebGL here; the stage and gear exist regardless
    await new Promise((r) => setTimeout(r, 50));
    return p;
  }
  const stage = (p: ModelPage) => p.el.querySelector('.stage')!;

  it('desktop: the panel floats in the 3D view, which keeps its full size (no rp-open)', async () => {
    width(true);
    const p = await page();
    (p.el.querySelector('.render-toggle') as HTMLButtonElement).click();
    expect(stage(p).querySelector('.render-panel')).not.toBeNull();
    expect(p.el.classList.contains('rp-open')).toBe(false);
    p.dispose();
    vi.unstubAllGlobals();
  });
  it('phone: the panel opens under the view, which is pinned; crossing the width while open moves it', async () => {
    const cross = width(false);
    const p = await page();
    (p.el.querySelector('.render-toggle') as HTMLButtonElement).click();
    expect(stage(p).nextElementSibling?.classList.contains('render-panel')).toBe(true);
    expect(p.el.classList.contains('rp-open')).toBe(true);
    cross(true);
    expect(stage(p).querySelector('.render-panel')).not.toBeNull();
    expect(p.el.querySelectorAll('.render-panel')).toHaveLength(1);
    expect(p.el.classList.contains('rp-open')).toBe(false);
    (p.el.querySelector('.render-toggle') as HTMLButtonElement).click();
    expect(p.el.querySelector('.render-panel')).toBeNull();
    p.dispose();
    vi.unstubAllGlobals();
  });
  it('the pinned, shorter view is a phone-only style', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/styles.css'), 'utf8');
    const rule = css.indexOf('.model-page.rp-open .stage');
    const media = css.lastIndexOf('@media', rule);
    expect(css.slice(media, rule)).toMatch(/^@media \(max-width: 899px\) \{\s*$/);
  });
});

describe('full screen', () => {
  async function page(tab: 'view' | 'steps') {
    stubCart();
    const p = new ModelPage({ kind: 'repo', slug: 'cart', tab, ...(tab === 'steps' ? { step: 0 } : {}) });
    document.body.append(p.el);
    await new Promise((r) => setTimeout(r, 50));
    return p;
  }
  const btn = (p: ModelPage) => p.el.querySelector('.fs-toggle') as HTMLButtonElement;
  it('the button covers the window with the 3D view, and again or Esc leaves', async () => {
    const p = await page('view');
    btn(p).click();
    expect(p.el.classList.contains('fs')).toBe(true);
    expect(document.documentElement.classList.contains('fs-lock')).toBe(true);
    expect(btn(p).getAttribute('aria-label')).toBe('Exit full screen');
    expect(btn(p).getAttribute('aria-pressed')).toBe('true');
    btn(p).click();
    expect(p.el.classList.contains('fs')).toBe(false);
    btn(p).click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(p.el.classList.contains('fs')).toBe(false);
    expect(document.documentElement.classList.contains('fs-lock')).toBe(false);
    p.dispose();
  });
  it('on the Steps tab, step controls show over the view and follow the step', async () => {
    const p = await page('steps');
    const bar = p.el.querySelector('.fs-steps') as HTMLElement;
    expect(bar.hidden).toBe(true);
    p.setFullscreen(true);
    expect(bar.hidden).toBe(false);
    expect(bar.textContent).toMatch(/^‹Step 1 of \d+›$/);
    (bar.querySelector('[aria-label="Next step"]') as HTMLButtonElement).click();
    expect(bar.textContent).toMatch(/Step 2 of/);
    p.setFullscreen(false);
    expect(bar.hidden).toBe(true);
    p.dispose();
  });
  it('leaving the page leaves full screen', async () => {
    const p = await page('view');
    p.setFullscreen(true);
    p.dispose();
    expect(document.documentElement.classList.contains('fs-lock')).toBe(false);
  });

  it('a clash glows in a color that shows on any part, over the part\'s own color', async () => {
    const { glowColor } = await import('../src/viewer/scene.ts');
    const { Color } = await import('three');
    const dist = (a: number, b: number) => Math.hypot(...[16, 8, 0].map((k) => (((a >> k) & 255) - ((b >> k) & 255)) / 255));
    // red, bright green, white, black, yellow, magenta, light grey, dark grey
    for (const c of [0xc91a09, 0x4b9f4a, 0xffffff, 0x05131d, 0xf2cd37, 0x923978, 0xa0a5a9, 0x6c6e68])
      for (const kind of ['clash', 'new'] as const) expect(dist(glowColor(kind, new Color(c)), c), `${kind} on ${c.toString(16)}`).toBeGreaterThan(0.5);
  });
});
