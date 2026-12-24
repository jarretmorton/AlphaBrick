/** "New model from photos" on the home page, and "Build with Claude" on the Photos tab (DECISIONS J12). */
import type { TaggedPhoto } from '../lib/add-photos.ts';
import { buildTask, claudeLink } from '../lib/new-model.ts';
import { addPhotosPanel } from './add-photos.ts';
import { copyText, h, replace } from './dom.ts';

/** `create` makes the model folder and returns its slug. */
export function newModelPanel(create: (o: { title: string; about: string; photos: TaggedPhoto[] }) => Promise<string>, go: (slug: string) => void): HTMLElement {
  const el = h('div', { class: 'new-model' });
  const closed = () => replace(el, h('button', { type: 'button', class: 'primary new-model-open', onclick: open }, 'New model from photos'));
  function open() {
    const title = h('input', { type: 'text', class: 'new-model-title', maxlength: 80, placeholder: 'Santa sled' });
    const about = h('textarea', { class: 'new-model-about', rows: 3, placeholder: 'What the photos do not show: set number, parts you know, what to leave out' });
    let slug = '';
    replace(
      el,
      h('h3', null, 'New model from photos'),
      h('label', null, 'Name', title),
      h('label', null, 'Notes for Claude (optional)', about),
      addPhotosPanel({
        existing: [],
        form: true,
        saveLabel: (n) => `Create with ${n} photo${n === 1 ? '' : 's'}`,
        save: async (photos, onSaved) => {
          slug = await create({ title: title.value, about: about.value, photos });
          photos.forEach(onSaved);
        },
        done: () => go(slug),
        cancel: closed,
      }),
    );
    title.focus();
  }
  closed();
  return el;
}

export function buildWithClaude(repo: string, slug: string, hasModel: boolean): HTMLElement {
  const task = buildTask(slug, hasModel);
  const note = h('span', { class: 'hint', role: 'status' });
  return h(
    'div',
    { class: 'build-with-claude' },
    h(
      'div',
      { class: 'actions' },
      h('a', { class: 'button primary', href: claudeLink(repo, task), target: '_blank', rel: 'noopener' }, hasModel ? 'Match to photos with Claude' : 'Build with Claude'),
      h('button', { type: 'button', onclick: async () => (note.textContent = (await copyText(task)) ? 'Copied: paste it into a Claude Code session on the builds repo.' : task) }, 'Copy the task'),
    ),
    h('p', { class: 'hint' }, 'Opens Claude Code with the task filled in; press send to start. Claude first shows you the parts it sees and waits for your OK.'),
    note,
  );
}
