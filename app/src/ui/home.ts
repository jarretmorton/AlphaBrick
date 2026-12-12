import { GitHubError } from '../lib/github.ts';
import { loadSettings } from '../lib/settings.ts';
import { DEMO_NOTE, DemoSource, RepoSource, type ModelSummary } from '../source.ts';
import { errorBox, h } from './dom.ts';

function modelLink(kind: 'repo' | 'demo', m: ModelSummary) {
  return h(
    'li',
    null,
    h(
      'a',
      { class: 'model-link', href: `#/${kind}/${encodeURIComponent(m.slug)}/view` },
      h('span', { class: 'title' }, m.title),
      h('span', { class: 'meta' }, kind === 'repo' ? m.slug : '', m.status ? h('span', { class: `badge status-${m.status}` }, m.status) : null, m.locked ? h('span', { class: 'badge locked' }, 'locked') : null),
    ),
  );
}

export function homePage(): HTMLElement {
  const s = loadSettings(localStorage);
  const repoBox = h('div', { class: 'card' });
  const page = h('section', { class: 'page' }, h('h1', null, 'Models'), repoBox);

  if (!s.token) {
    repoBox.append(
      h('h2', null, s.repo),
      h('p', null, 'Connect this device to the builds repo with a read-only token.'),
      h('a', { class: 'button primary', href: '#/settings' }, 'Open settings'),
    );
  } else {
    repoBox.append(h('h2', null, s.repo + (s.branch ? ` @ ${s.branch}` : '')), h('p', { class: 'muted' }, 'Loading models…'));
    new RepoSource(s)
      .list()
      .then((models) => {
        repoBox.lastElementChild!.remove();
        if (!models.length) repoBox.append(h('p', { class: 'muted' }, 'No folders under models/ yet.'));
        else repoBox.append(h('ul', { class: 'models' }, models.map((m) => modelLink('repo', m))));
      })
      .catch((err) => {
        repoBox.lastElementChild!.remove();
        const fix = err instanceof GitHubError && ['unauthorized', 'forbidden', 'not-found', 'no-token'].includes(err.kind);
        repoBox.append(errorBox(err, fix ? [h('a', { class: 'button', href: '#/settings' }, 'Fix in settings')] : [h('button', { onclick: () => location.reload() }, 'Retry')]));
      });
  }

  const demos = DemoSource.list();
  page.append(
    h(
      'div',
      { class: 'card' },
      h('h2', null, 'Demo models'),
      h('p', { class: 'demo-note' }, DEMO_NOTE),
      h('p', { class: 'muted' }, 'No token needed.'),
      h('ul', { class: 'models' }, demos.map((m) => modelLink('demo', m))),
    ),
  );
  return page;
}
