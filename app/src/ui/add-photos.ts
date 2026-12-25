/**
 * "Add photos" on the Photos tab (DECISIONS J11a): what makes a good set, a
 * file picker, and a view tag for each photo picked. A request, not a gate:
 * any number of photos can be saved, with any tags.
 */
import type { TaggedPhoto } from '../lib/add-photos.ts';
import { ADD_ACCEPT, missingNote, photoExt, photoTag, VIEWS, type PhotoTag } from '../lib/photos.ts';
import { h, replace } from './dom.ts';

export interface AddPhotosOptions {
  /** Names already in refs/. */
  existing: string[];
  /** Saves the photos, reporting each as it is done. */
  save(photos: TaggedPhoto[], onSaved: (p: TaggedPhoto) => void): Promise<unknown>;
  /** After photos were saved and the form closed. */
  done(): void;
  /** Part of a larger form: open from the start, without its own heading. */
  form?: boolean;
  saveLabel?(n: number): string;
  /** The form can be saved with no photos. */
  optional?: boolean;
  /** Cancelled with nothing saved. */
  cancel?(): void;
}

const TAGS: PhotoTag[] = [...VIEWS, 'other'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function addPhotosPanel(o: AddPhotosOptions): HTMLElement {
  let picked: (TaggedPhoto & { url: string })[] = [];
  let saving = false;
  let saved = 0;
  let made = false;
  let error = '';
  let refused = '';
  const input = h('input', {
    type: 'file',
    accept: ADD_ACCEPT,
    multiple: true,
    hidden: true,
    'aria-label': 'Photos to add',
    onchange: () => {
      const files = [...(input.files ?? [])];
      const bad = files.filter((f) => !photoExt(f));
      refused = bad.length ? `Not added, only JPEG, PNG and WebP photos can be: ${bad.map((f) => f.name).join(', ')}.` : '';
      for (const file of files) if (photoExt(file)) picked.push({ file, tag: photoTag(file.name), url: URL.createObjectURL(file) });
      input.value = ''; // so the same file can be picked again after Remove
      error = '';
      draw();
    },
  });
  const el = h('div', { class: 'add-photos' });

  const drop = (p: (typeof picked)[number]) => {
    URL.revokeObjectURL(p.url);
    picked = picked.filter((x) => x !== p);
  };
  const close = () => {
    [...picked].forEach(drop);
    error = refused = '';
    open = !!o.form;
    if (saved || made) {
      saved = 0;
      made = false;
      o.done();
    } else if (o.cancel) o.cancel();
    else draw();
  };
  const save = async () => {
    saving = true;
    error = '';
    draw();
    try {
      await o.save(
        picked.map(({ file, tag }) => ({ file, tag })),
        (p) => {
          saved++;
          const hit = picked.find((x) => x.file === p.file);
          if (hit) drop(hit);
          draw();
        },
      );
      saving = false;
      made = true;
      close();
    } catch (e) {
      saving = false;
      error = `${saved ? `${saved} saved, the rest not. ` : ''}${(e as Error).message}`;
      draw();
    }
  };

  const tagSelect = (p: (typeof picked)[number]) => {
    const s = h(
      'select',
      { 'aria-label': `View in ${p.file.name}`, disabled: saving, onchange: () => ((p.tag = s.value as PhotoTag), draw()) },
      TAGS.map((t) => h('option', { value: t }, cap(t))),
    );
    s.value = p.tag;
    return s;
  };

  let open = !!o.form;
  function draw() {
    if (!open) {
      replace(el, h('button', { type: 'button', class: 'add-photos-open', onclick: () => ((open = true), draw()) }, 'Add photos'));
      return;
    }
    const missing = missingNote([...o.existing, ...picked.filter((p) => p.tag !== 'other').map((p) => `${p.tag}.jpg`)]);
    const n = picked.length;
    replace(
      el,
      o.form ? null : h('h3', null, 'Add photos'),
      o.form ? h('h4', null, 'Photos (optional)') : null,
      h('p', null, 'The best set to build from. Send what you have; none of it is required.'),
      h(
        'ul',
        { class: 'add-photos-guide' },
        h('li', null, h('strong', null, 'Three views: '), 'front, side and top.'),
        h('li', null, h('strong', null, 'The original photo, '), 'not a screenshot of it.'),
        h('li', null, h('strong', null, 'A part of known size in the picture, '), 'as a ruler: a minifig or a 2 x 4 brick.'),
      ),
      input,
      n
        ? h(
            'ul',
            { class: 'add-photos-list' },
            picked.map((p) =>
              h(
                'li',
                null,
                h('img', { src: p.url, alt: '' }),
                h('span', { class: 'add-photos-name' }, p.file.name),
                tagSelect(p),
                h('button', { type: 'button', class: 'small', disabled: saving, 'aria-label': `Remove ${p.file.name}`, onclick: () => (drop(p), draw()) }, 'Remove'),
              ),
            ),
          )
        : null,
      refused ? h('p', { class: 'hint' }, refused) : null,
      n && missing ? h('p', { class: 'hint add-photos-missing' }, `With these, ${missing}. You can add them later.`) : null,
      error ? h('p', { class: 'error', role: 'alert' }, error) : null,
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: n || o.optional ? '' : 'primary', disabled: saving, onclick: () => input.click() }, n ? 'Choose more…' : 'Choose photos…'),
        n || o.optional ? h('button', { type: 'button', class: 'primary add-photos-save', disabled: saving, onclick: () => void save() }, saving ? (n ? `Saving, ${n} to go…` : 'Saving…') : (o.saveLabel?.(n) ?? `Save ${n} photo${n === 1 ? '' : 's'}`)) : null,
        h('button', { type: 'button', disabled: saving, onclick: close }, saved ? 'Close' : 'Cancel'),
      ),
    );
  }
  draw();
  return el;
}
