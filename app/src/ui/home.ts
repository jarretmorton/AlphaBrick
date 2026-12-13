import { GitHubError } from '../lib/github.ts';
import { loadSettings } from '../lib/settings.ts';
import { DEMO_NOTE, DemoSource, RepoSource, type ModelSource, type ModelSummary } from '../source.ts';
import { loadCheckBadge, pendingCheckBadge, stateBadge } from './badges.ts';
import { errorBox, h } from './dom.ts';

/** One row: title, slug, state badge (repo models) and check badge, filled in when check.json arrives. */
function modelLink(source: ModelSource, m: ModelSummary) {
  const kind = source.kind;
  const pending = pendingCheckBadge();
  void loadCheckBadge(() => source.check(m.slug)).then(({ badge }) => pending.replaceWith(badge));
  return h(
    'li',
    { 'data-slug': m.slug },
    h(
      'a',
      { class: 'model-link', href: `#/${kind}/${encodeURIComponent(m.slug)}/view` },
      h('span', { class: 'title' }, m.title),
      h('span', { class: 'meta' }, kind === 'repo' ? m.slug : '', kind === 'repo' ? stateBadge(m) : h('span', { class: 'badge status-demo' }, 'demo'), pending),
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
      h('p', null, 'Connect this device to the builds repo with a fine-grained token: Contents read and write on the builds repo only.'),
      h('a', { class: 'button primary', href: '#/settings' }, 'Open settings'),
    );
  } else {
    repoBox.append(h('h2', null, s.repo + (s.branch ? ` @ ${s.branch}` : '')), h('p', { class: 'muted' }, 'Loading models…'));
    const repo = new RepoSource(s);
    repo
      .list()
      .then((models) => {
        repoBox.lastElementChild!.remove();
        if (!models.length) repoBox.append(h('p', { class: 'muted' }, 'No folders under models/ yet.'));
        else repoBox.append(h('ul', { class: 'models' }, models.map((m) => modelLink(repo, m))));
      })
      .catch((err) => {
        repoBox.lastElementChild!.remove();
        const fix = err instanceof GitHubError && ['unauthorized', 'forbidden', 'not-found', 'no-token'].includes(err.kind);
        repoBox.append(errorBox(err, fix ? [h('a', { class: 'button', href: '#/settings' }, 'Fix in settings')] : [h('button', { onclick: () => location.reload() }, 'Retry')]));
      });
  }

  const demos = DemoSource.list();
  const demo = new DemoSource();
  page.append(
    h(
      'div',
      { class: 'card' },
      h('h2', null, 'Demo models'),
      h('p', { class: 'demo-note' }, DEMO_NOTE),
      h('p', { class: 'muted' }, 'No token needed.'),
      h('ul', { class: 'models' }, demos.map((m) => modelLink(demo, m))),
    ),
  );
  return page;
}
