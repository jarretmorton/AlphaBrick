/**
 * Alternates for a tapped part: the builder's picks from build.yaml, the
 * app's suggestions, and a search over every official part. Tapping one
 * swaps it in place (same colour, position and rotation) so it can be judged
 * in 3D; the model page keeps the change until it is saved or undone.
 */
import { indexName, partId, searchParts, suggestAlternates, type PartEntry, type PartIndex } from '../lib/part-index.ts';
import { append, h, replace } from './dom.ts';

export type SwapScope = 'one' | 'all';

export interface PickerOptions {
  /** Part shown now on the tapped line, e.g. "3023.dat", and its name. */
  part: string;
  partName: string;
  colourName: string;
  /** Rebrickable colour id, for thumbnails (null: no picture). */
  rbColour: number | null;
  /** How many lines share this part and colour across the model (scope "all"). */
  sameCount: number;
  /** Picks for this part from build.yaml `alternates:`. */
  picks: { part: string; note: string }[];
  /**
   * Opened from a check issue about a Studio-only or unresolved part: the
   * checker's stand-in first, then official parts the name points at, and
   * suggestions like those (the part itself is not in the index).
   */
  fromCheck?: { picks: { part: string; note: string }[]; suggestFor: string | null };
  index: Promise<PartIndex | null>;
  /** Swap the part in; resolves false if its geometry could not be found. */
  preview(part: string, scope: SwapScope): Promise<boolean>;
  /** Undo the last preview. */
  revert(): void;
  close(): void;
}

const THUMB = (rb: number, id: string) => `https://cdn.rebrickable.com/media/parts/ldraw/${rb}/${encodeURIComponent(id)}.png`;
/** A part number as typed: digits first, letters and digits after ("3069b", "u9001"). */
const LOOKS_LIKE_ID = /^[a-z]?\d+[a-z0-9-]*$/i;

export function partPicker(o: PickerOptions): { el: HTMLElement } {
  const el = h('div', { class: 'render-panel picker', role: 'dialog', 'aria-label': `Alternates for ${o.partName}` });
  let scope: SwapScope = 'one';
  let previewing: string | null = null;
  let busy = false;
  const status = h('p', { class: 'muted hint', 'aria-live': 'polite' });
  const lists = h('div');
  const results = h('div', { class: 'pk-results' });
  let index: PartIndex | null = null;

  const thumb = (id: string) =>
    o.rbColour == null
      ? null
      : h('img', { class: 'pk-thumb', src: THUMB(o.rbColour, id), alt: '', loading: 'lazy', width: 44, height: 44, onerror: (e: Event) => (e.target as HTMLElement).replaceWith(h('span', { class: 'pk-thumb none' })) });

  const row = (id: string, name: string, why: string) =>
    h(
      'li',
      null,
      h(
        'button',
        { type: 'button', class: `pk-row${previewing === id ? ' on' : ''}`, 'data-part': id, onclick: () => void pick(id) },
        thumb(id),
        h('span', { class: 'pk-text' }, h('span', { class: 'pk-name' }, name), h('small', null, `${id}${why ? ` · ${why}` : ''}`)),
      ),
    );

  const section = (title: string, rows: HTMLElement[]) => (rows.length ? [h('h4', null, title), h('ul', { class: 'pk-list' }, rows)] : []);

  const drawLists = () => {
    const picks = o.picks.map((p) => row(p.part, indexName(index, p.part) ?? p.part, p.note));
    const checkPicks = (o.fromCheck?.picks ?? []).map((p) => row(p.part, indexName(index, p.part) ?? p.part, p.note));
    const pickIds = new Set([...o.picks, ...(o.fromCheck?.picks ?? [])].map((p) => p.part));
    let sugg = index ? suggestAlternates(index, o.part, 10).filter((s) => !pickIds.has(s.id)).slice(0, 8) : [];
    // a Studio-only part is not in the index: suggest parts like its stand-in, a few only (DECISIONS J2)
    if (index && !sugg.length && o.fromCheck?.suggestFor) sugg = suggestAlternates(index, o.fromCheck.suggestFor, 10).filter((s) => !pickIds.has(s.id)).slice(0, 3);
    replace(
      lists,
      ...section('From the check', checkPicks),
      ...section('From the build notes', picks),
      ...section('Suggested', sugg.map((s) => row(s.id, s.name, s.why))),
      index && !sugg.length && !picks.length && !checkPicks.length ? h('p', { class: 'muted hint' }, 'No suggestions for this part: search below.') : null,
      !index ? h('p', { class: 'muted hint' }, 'Loading the parts list…') : null,
    );
  };

  const search = h('input', {
    type: 'search',
    placeholder: 'Search parts: number or name, e.g. plate 1 x 2',
    'aria-label': 'Search parts',
    autocomplete: 'off',
    oninput: () => drawResults(),
  });
  const drawResults = () => {
    const q = search.value.trim();
    if (!q || !index) return replace(results);
    const hits: PartEntry[] = searchParts(index, q, 40);
    const id = partId(q);
    const exact = hits.some((p) => p.id === id);
    replace(
      results,
      h('ul', { class: 'pk-list' }, hits.map((p) => row(p.id, p.name, p.category))),
      !exact && LOOKS_LIKE_ID.test(id) ? h('button', { type: 'button', class: 'small', onclick: () => void pick(id) }, `Try part ${id} (not in the list)`) : null,
      !hits.length && !LOOKS_LIKE_ID.test(id) ? h('p', { class: 'muted hint' }, 'No parts match.') : null,
    );
  };

  const redraw = () => {
    drawLists();
    drawResults();
    for (const b of el.querySelectorAll<HTMLElement>('.pk-row')) b.classList.toggle('on', b.dataset.part === previewing);
    undoBtn.hidden = !previewing;
  };

  const pick = async (id: string) => {
    if (busy || id === partId(o.part)) return;
    busy = true;
    status.textContent = `Loading ${id}…`;
    try {
      if (previewing) o.revert();
      const ok = await o.preview(`${id}.dat`, scope);
      previewing = id;
      status.textContent = ok
        ? `Showing ${id}${scope === 'all' && o.sameCount > 1 ? ` on all ${o.sameCount}` : ''}. Pick another, or Done to keep it.`
        : `Part ${id} was not found in the parts library: it shows as a box. You can still keep it; the check will tell.`;
    } catch (e) {
      previewing = null;
      status.textContent = `Could not swap: ${(e as Error).message}`;
    } finally {
      busy = false;
      redraw();
    }
  };

  const undoBtn = h('button', {
    type: 'button',
    class: 'small',
    hidden: true,
    onclick: () => {
      o.revert();
      previewing = null;
      status.textContent = 'Back to the original part.';
      redraw();
    },
  }, 'Undo');

  const scopeEl =
    o.sameCount > 1
      ? h(
          'div',
          { class: 'pk-scope', role: 'radiogroup', 'aria-label': 'Which parts to swap' },
          ...(['one', 'all'] as SwapScope[]).map((s) =>
            h(
              'label',
              { class: 'inline' },
              h('input', {
                type: 'radio',
                name: 'pk-scope',
                checked: s === scope,
                onchange: () => {
                  scope = s;
                  if (previewing) void pick(previewing).catch(() => {});
                },
              }),
              s === 'one' ? ' This one' : ` All ${o.sameCount} ${o.colourName.toLowerCase()} ${partId(o.part)}`,
            ),
          ),
        )
      : null;

  append(el, [
    h(
      'div',
      { class: 'rp-head' },
      h('strong', null, 'Alternates'),
      undoBtn,
      h('button', { type: 'button', class: 'small', onclick: () => o.close() }, 'Done'),
    ),
    h('p', { class: 'pk-current' }, `${o.partName} · ${partId(o.part)} · ${o.colourName}`),
    h('p', { class: 'muted hint' }, 'Tap a part to swap it in: same colour, position and rotation. Nothing is saved until you press Save.'),
    scopeEl,
    status,
    lists,
    h('h4', null, 'Look up'),
    search,
    results,
  ]);
  drawLists();
  void o.index.then((i) => {
    index = i;
    redraw();
  });
  return { el };
}
