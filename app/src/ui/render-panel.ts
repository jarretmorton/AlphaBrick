/**
 * The 3D view settings panel, opened from the sliders on the 3D view so changes
 * show on the model straight away. Kept per device.
 */
import { DEFAULT_RENDER, RENDER_CHOICES, type RenderSettings } from '../lib/render-settings.ts';
import { h, replace } from './dom.ts';
import { icon } from './icons.ts';

export interface RenderPanelOptions {
  get: () => RenderSettings;
  set: (next: RenderSettings) => void;
  /** Submodel colors for "color by submodel", or null when there are none. */
  legend: () => { name: string; color: number }[] | null;
  close: () => void;
}

type Choice = keyof typeof RENDER_CHOICES;
const LABELS: Record<Choice, string> = {
  edges: 'Edges',
  lighting: 'Lighting',
  background: 'Background',
  colorBy: 'Color by',
  camera: 'Camera',
  quality: 'Quality',
};
const LEGEND_MAX = 16;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** The panel element, and redraw() for when the shown model changes (legend). */
export function renderPanel(o: RenderPanelOptions): { el: HTMLElement; redraw: () => void } {
  const el = h('div', { class: 'render-panel', role: 'dialog', 'aria-label': '3D view settings' });
  const update = (patch: Partial<RenderSettings>) => {
    o.set({ ...o.get(), ...patch });
    draw();
  };

  const segmented = <K extends Choice>(key: K) => {
    const s = o.get();
    return row(
      LABELS[key],
      h(
        'div',
        { class: 'segmented small', role: 'group', 'aria-label': LABELS[key] },
        RENDER_CHOICES[key].map(([id, label]) =>
          h('button', { type: 'button', 'data-key': key, 'data-value': id, 'aria-pressed': String(s[key] === id), onclick: () => update({ [key]: id } as Partial<RenderSettings>) }, label),
        ),
      ),
    );
  };
  const toggle = (key: 'shadow' | 'smooth', label: string) => {
    const on = o.get()[key];
    return row(
      label,
      h(
        'div',
        { class: 'segmented small', role: 'group', 'aria-label': label },
        [true, false].map((v) => h('button', { type: 'button', 'data-key': key, 'data-value': String(v), 'aria-pressed': String(on === v), onclick: () => update({ [key]: v }) }, v ? 'On' : 'Off')),
      ),
    );
  };
  const slider = (key: 'transOpacity' | 'fade', label: string, min: number, max: number, show: (v: number) => string) => {
    const v = o.get()[key];
    const out = h('output', null, show(v));
    const input = h('input', {
      type: 'range',
      min: String(min * 100),
      max: String(max * 100),
      step: '5',
      value: String(Math.round(v * 100)),
      'data-key': key,
      'aria-label': label,
      // live while dragging, without redrawing the panel (that would drop the drag)
      oninput: (e: Event) => {
        const n = Number((e.target as HTMLInputElement).value) / 100;
        out.textContent = show(n);
        o.set({ ...o.get(), [key]: n });
      },
    });
    return row(label, h('div', { class: 'slider' }, input, out));
  };

  function row(label: string, control: HTMLElement) {
    return h('div', { class: 'rp-row' }, h('span', { class: 'rp-label' }, label), control);
  }

  function legendEl() {
    const s = o.get();
    if (s.colorBy === 'step') return h('p', { class: 'hint rp-legend' }, 'Colors repeat every 12 steps.');
    if (s.colorBy !== 'submodel') return null;
    const l = o.legend();
    if (!l?.length) return h('p', { class: 'hint rp-legend' }, 'No submodels in this view: all parts are gray.');
    return h(
      'ul',
      { class: 'rp-legend' },
      l.slice(0, LEGEND_MAX).map((x) => h('li', null, h('span', { class: 'swatch', style: { background: hex(x.color) } }), x.name.replace(/\.(ldr|dat|mpd)$/i, ''))),
      l.length > LEGEND_MAX ? h('li', { class: 'muted' }, `+${l.length - LEGEND_MAX} more (colors repeat every 12)`) : null,
    );
  }

  function draw() {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    replace(
      el,
      h(
        'div',
        { class: 'rp-head' },
        h('strong', null, '3D view'),
        h('button', { type: 'button', class: 'small', onclick: () => update({ ...DEFAULT_RENDER }) }, 'Reset'),
        h('button', { type: 'button', class: 'small rp-close', 'aria-label': 'Close', onclick: o.close }, icon('close')),
      ),
      segmented('edges'),
      segmented('lighting'),
      segmented('background'),
      segmented('colorBy'),
      legendEl(),
      segmented('camera'),
      toggle('shadow', 'Ground shadow'),
      toggle('smooth', 'Smooth shading'),
      slider('transOpacity', 'See-through parts', 0.1, 0.9, (v) => `${pct(v)} opaque`),
      slider('fade', 'Fade strength', 0, 1.5, pct),
      segmented('quality'),
      h('p', { class: 'hint' }, 'Saver renders at lower resolution and drops edges on very large models. Kept on this device.'),
    );
  }
  draw();
  return { el, redraw: draw };
}
