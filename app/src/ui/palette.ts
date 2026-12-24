/**
 * The parts palette of a shared draft: search every official part, pick a
 * color, tap to add. The page decides where the part goes.
 */
import { groupColors, type PickColor } from '../lib/color-edit.ts';
import { indexName, partId, searchParts, type PartIndex } from '../lib/part-index.ts';
import type { KV } from '../lib/settings.ts';
import { h, replace, swatch } from './dom.ts';

export interface Palette {
  el: HTMLElement;
  /** Where the next part goes. */
  setTarget(text: string): void;
  /** What happened to the last one, with its buttons. */
  setStatus(text: string | Node, ...buttons: HTMLElement[]): void;
}

export interface PaletteOptions {
  index: Promise<PartIndex | null>;
  colors: Promise<PickColor[]>;
  /** Parts the model uses, most used first. */
  inModel: string[];
  /** Rebrickable color id for the pictures, or null. */
  rbColor(code: number): number | null;
  store: KV;
  /** Add the part; rejects with the reason when it cannot. */
  add(id: string, color: number): Promise<void>;
  close(): void;
}

const COLOR_KEY = 'alphabrick.palette.color';
const RECENT_KEY = 'alphabrick.palette.recent';
/** Shown before the first search on a new model. */
const STARTERS = ['3001', '3003', '3004', '3020', '3022', '3023b', '3024', '3068b', '32523', '2780'];

function recentParts(store: KV): string[] {
  try {
    const j = JSON.parse(store.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(j) ? j.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function partPalette(o: PaletteOptions): Palette {
  let index: PartIndex | null = null;
  let colors: PickColor[] = [];
  let color = Number(o.store.getItem(COLOR_KEY) ?? 4);
  let busy = false;
  const status = h('div', { class: 'pal-status', 'aria-live': 'polite' });
  const target = h('p', { class: 'muted hint pal-target' });
  const results = h('div', { class: 'pk-results' }, h('p', { class: 'muted hint' }, 'Loading the parts list…'));
  const dot = h('span', { class: 'pal-dot' });
  const select = h('select', {
    class: 'pal-color',
    'aria-label': 'Color',
    onchange: () => {
      color = Number(select.value);
      o.store.setItem(COLOR_KEY, String(color));
      draw();
    },
  });

  const setStatus = (text: string | Node, ...buttons: HTMLElement[]) => replace(status, h('p', null, text), buttons.length ? h('div', { class: 'actions' }, ...buttons) : null);

  const add = async (id: string) => {
    if (busy) return;
    busy = true;
    setStatus(`Adding ${indexName(index, id) ?? id}…`);
    try {
      await o.add(id, color);
      o.store.setItem(RECENT_KEY, JSON.stringify([id, ...recentParts(o.store).filter((x) => x !== id)].slice(0, 12)));
    } catch (e) {
      setStatus(h('span', { class: 'pal-error' }, `Not added: ${(e as Error).message}`));
    } finally {
      busy = false;
    }
  };

  const row = (id: string, name: string, note = '') => {
    const rb = o.rbColor(color);
    return h(
      'li',
      null,
      h(
        'button',
        { type: 'button', class: 'pk-row', 'data-part': id, onclick: () => void add(id) },
        rb == null
          ? h('span', { class: 'pk-thumb none' })
          : h('img', {
              class: 'pk-thumb', src: `https://cdn.rebrickable.com/media/parts/ldraw/${rb}/${encodeURIComponent(id)}.png`, alt: '', loading: 'lazy', width: 44, height: 44,
              onerror: (e: Event) => (e.target as HTMLElement).replaceWith(h('span', { class: 'pk-thumb none' })),
            }),
        h('span', { class: 'pk-text' }, h('span', { class: 'pk-name' }, name), h('small', null, `${id}${note ? ` · ${note}` : ''}`)),
      ),
    );
  };

  const draw = () => {
    dot.replaceChildren(swatch(colors.find((c) => c.code === color)?.value ?? '#888888'));
    if (!index) return;
    const q = search.value.trim();
    if (q) {
      const hits = searchParts(index, q, 40);
      const id = partId(q);
      return replace(
        results,
        h('ul', { class: 'pk-list' }, hits.map((p) => row(p.id, p.name, p.category))),
        hits.length ? null : /^[a-z]?\d+[a-z0-9-]*$/i.test(id) ? h('button', { type: 'button', class: 'small', onclick: () => void add(id) }, `Try part ${id} (not in the list)`) : h('p', { class: 'muted hint' }, 'No parts match.'),
      );
    }
    const known = (ids: string[]) => ids.filter((id) => index!.byId.has(id));
    const recent = known(recentParts(o.store)).slice(0, 6);
    const used = known(o.inModel).filter((id) => !recent.includes(id)).slice(0, 24);
    const start = recent.length + used.length < 6 ? known(STARTERS).filter((id) => !recent.includes(id) && !used.includes(id)) : [];
    const section = (title: string, ids: string[]) => (ids.length ? [h('h4', null, title), h('ul', { class: 'pk-list' }, ids.map((id) => row(id, indexName(index, id)!)))] : []);
    replace(results, ...section('Recent', recent), ...section('In this model', used), ...section('Common parts', start));
  };

  const search = h('input', { type: 'search', placeholder: 'Search parts: plate 2 x 4, or 3020', 'aria-label': 'Search parts', autocomplete: 'off', oninput: draw });
  const el = h(
    'div',
    { class: 'render-panel picker palette', role: 'dialog', 'aria-label': 'Add a part' },
    h('div', { class: 'rp-head' }, h('strong', null, 'Add a part'), h('button', { type: 'button', class: 'small', onclick: () => o.close() }, 'Done')),
    target,
    status,
    h('div', { class: 'pal-row' }, search, h('label', { class: 'pal-pick' }, dot, select)),
    results,
  );
  void o.colors.then((l) => {
    colors = l;
    if (!l.some((c) => c.code === color)) color = 4;
    select.replaceChildren(...groupColors(l, { available: false, codes: null }).map((g) => h('optgroup', { label: g.label }, g.rows.map((c) => h('option', { value: String(c.code) }, c.name)))));
    select.value = String(color);
    draw();
  });
  void o.index.then((i) => {
    index = i;
    if (i) draw();
    else replace(results, h('p', { class: 'warn' }, 'The parts list could not be loaded. Reload to try again.'));
  });
  return { el, setTarget: (t) => (target.textContent = t), setStatus };
}
