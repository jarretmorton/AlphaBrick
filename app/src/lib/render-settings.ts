/**
 * 3D view settings, kept per device and changed from the model screen's
 * render panel. Pure data and helpers here; the scene and view apply them.
 */
import type { Theme } from './theme.ts';
import { SCENE_COLORS } from './theme.ts';

export type EdgeMode = 'on' | 'soft' | 'off';
export type Lighting = 'studio' | 'soft' | 'bright';
export type Background = 'theme' | 'white' | 'grey' | 'gradient';
export type ColorBy = 'color' | 'submodel' | 'step';
export type CameraMode = 'perspective' | 'ortho';
export type Quality = 'auto' | 'high' | 'saver';

export interface RenderSettings {
  edges: EdgeMode;
  lighting: Lighting;
  background: Background;
  colorBy: ColorBy;
  camera: CameraMode;
  /** Soft contact shadow under the model. */
  shadow: boolean;
  /** Smooth shading (off: faceted). */
  smooth: boolean;
  /** Opacity of see-through parts, 0.1–0.9. */
  transOpacity: number;
  /** Multiplier on how strongly parts fade (earlier steps, highlights), 0–1.5. */
  fade: number;
  quality: Quality;
}

export const DEFAULT_RENDER: RenderSettings = {
  edges: 'soft',
  lighting: 'studio',
  background: 'theme',
  colorBy: 'color',
  camera: 'perspective',
  shadow: true,
  smooth: true,
  transOpacity: 0.55,
  fade: 1,
  quality: 'auto',
};

export const RENDER_KEY = 'alphabrick.render.v2';
/** Before 0.30.0, when edges started On and the ground shadow off. */
const OLD_RENDER_KEY = 'alphabrick.render.v1';

/** Choices for each enumerated setting, in display order, with labels. */
export const RENDER_CHOICES = {
  edges: [['on', 'On'], ['soft', 'Soft'], ['off', 'Off']],
  lighting: [['studio', 'Studio'], ['soft', 'Soft'], ['bright', 'Bright']],
  background: [['theme', 'Theme'], ['white', 'White'], ['grey', 'Gray'], ['gradient', 'Gradient']],
  colorBy: [['color', 'Color'], ['submodel', 'Submodel'], ['step', 'Step']],
  camera: [['perspective', 'Perspective'], ['ortho', 'Orthographic']],
  quality: [['auto', 'Auto'], ['high', 'High'], ['saver', 'Saver']],
} as const satisfies Record<string, readonly (readonly [string, string])[]>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Any stored value to valid settings: unknown keys dropped, bad values replaced by defaults. */
export function normalizeRender(raw: unknown): RenderSettings {
  const o = raw && typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : ({} as Record<string, unknown>);
  // settings stored before the US spelling: colourBy: 'colour'
  if (o.colorBy == null && o.colourBy != null) o.colorBy = o.colourBy === 'colour' ? 'color' : o.colourBy;
  const pick = <K extends keyof typeof RENDER_CHOICES>(k: K): RenderSettings[K] =>
    (RENDER_CHOICES[k].some(([id]) => id === o[k]) ? o[k] : DEFAULT_RENDER[k]) as RenderSettings[K];
  const num = (k: 'transOpacity' | 'fade', lo: number, hi: number) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? clamp(o[k] as number, lo, hi) : DEFAULT_RENDER[k]);
  const bool = (k: 'shadow' | 'smooth') => (typeof o[k] === 'boolean' ? (o[k] as boolean) : DEFAULT_RENDER[k]);
  return {
    edges: pick('edges'),
    lighting: pick('lighting'),
    background: pick('background'),
    colorBy: pick('colorBy'),
    camera: pick('camera'),
    shadow: bool('shadow'),
    smooth: bool('smooth'),
    transOpacity: num('transOpacity', 0.1, 0.9),
    fade: num('fade', 0, 1.5),
    quality: pick('quality'),
  };
}

export function loadRender(storage: Pick<Storage, 'getItem'> = localStorage): RenderSettings {
  try {
    const saved = storage.getItem(RENDER_KEY);
    if (saved != null) return normalizeRender(JSON.parse(saved));
    // Changing any one setting stored them all, so old defaults left in there
    // weren't chosen: they become the new ones, and the rest carries over.
    const old = JSON.parse(storage.getItem(OLD_RENDER_KEY) ?? 'null') ?? {};
    if (old.edges === 'on') delete old.edges;
    if (old.shadow === false) delete old.shadow;
    return normalizeRender(old);
  } catch {
    return { ...DEFAULT_RENDER };
  }
}

export function saveRender(s: RenderSettings, storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(RENDER_KEY, JSON.stringify(normalizeRender(s)));
}

/** Light intensities per preset: hemisphere (sky/ground), key (from the camera), fill. */
export const LIGHTING: Record<Lighting, { hemi: number; key: number; fill: number }> = {
  studio: { hemi: 1.6, key: 2.2, fill: 0.6 },
  soft: { hemi: 2.6, key: 0.8, fill: 0.9 },
  bright: { hemi: 2.4, key: 3.0, fill: 1.1 },
};

/**
 * Background of the 3D view, and the color faded parts blend toward (near
 * the background, so they recede). A gradient runs top to bottom.
 */
export function backgroundFor(bg: Background, theme: Theme): { clear: number; gradient: [number, number] | null; fadeTo: number } {
  switch (bg) {
    case 'white':
      return { clear: 0xffffff, gradient: null, fadeTo: 0xffffff };
    case 'grey':
      return { clear: 0xa3a8ae, gradient: null, fadeTo: 0xd1d5db };
    case 'gradient':
      return theme === 'dark'
        ? { clear: 0x111317, gradient: [0x3a4250, 0x111317], fadeTo: 0x2b313b }
        : { clear: 0xc9ced6, gradient: [0xffffff, 0xc9ced6], fadeTo: 0xf3f4f6 };
    default:
      return { clear: SCENE_COLORS[theme].clear, gradient: null, fadeTo: SCENE_COLORS[theme].fadeTo };
  }
}

/** Device pixels per CSS pixel to render at. */
export function pixelRatioFor(q: Quality, dpr: number, coarse: boolean): number {
  if (q === 'saver') return 1;
  if (q === 'high') return Math.min(dpr, 3);
  return Math.min(dpr, coarse ? 2 : 2.5);
}

/** In Saver quality, models above this many triangles draw without edge lines. */
export const SAVER_EDGE_LIMIT = 100_000;

export function effectiveEdges(s: Pick<RenderSettings, 'edges' | 'quality'>, triangles: number): EdgeMode {
  return s.quality === 'saver' && triangles > SAVER_EDGE_LIMIT ? 'off' : s.edges;
}

/** Colors for "color by submodel / step": distinct, mid-light, repeating after 12. */
export const PALETTE = [0x3b82f6, 0xf59e0b, 0x10b981, 0xef4444, 0x8b5cf6, 0x06b6d4, 0xf97316, 0x84cc16, 0xec4899, 0x14b8a6, 0xeab308, 0x6366f1];
/** Parts placed directly in the shown file (not in a submodel) when coloring by submodel. */
export const NO_SUBMODEL_COLOR = 0xb0b4ba;

/** Orthographic half-height that shows the same as a perspective camera at this distance. */
export function orthoHalfHeight(distance: number, fovDeg: number): number {
  return distance * Math.tan((fovDeg * Math.PI) / 360);
}

/** Perspective distance that shows the same as an orthographic half-height. */
export function perspectiveDistance(halfHeight: number, fovDeg: number): number {
  return halfHeight / Math.tan((fovDeg * Math.PI) / 360);
}
