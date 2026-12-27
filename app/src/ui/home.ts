import { deleteBlock, folderNames, folderOf, groupByFolder, moveBlock, UNFILED, type Folder, type FolderGroup } from '../lib/folders.ts';
import { GitHubError } from '../lib/github.ts';
import { deleteModel, moveModel } from '../lib/manage.ts';
import { createModel } from '../lib/new-model.ts';
import { demosShown, loadSettings, loadShowDemos, type KV } from '../lib/settings.ts';
import { DEMO_NOTE, DemoSource, RepoSource, type ModelSource, type ModelSummary } from '../source.ts';
import { readCheck } from '../lib/check.ts';
import { runLabel, runsTitle, scoreHistory } from '../lib/verdicts.ts';
import { loadCheckBadge, pendingCheckBadge, stateBadge } from './badges.ts';
import { errorBox, h, replace } from './dom.ts';
import { icon } from './icons.ts';
import { newModelPanel } from './new-model.ts';

/** One row: title, slug, state badge (repo models) and check badge, filled in when check.json arrives. */
function modelLink(source: ModelSource, m: ModelSummary, check: () => Promise<unknown | null> = () => source.check(m.slug)) {
  const kind = source.kind;
  const pending = pendingCheckBadge();
  void loadCheckBadge(check).then(({ badge }) => pending.replaceWith(badge));
  return h(
    'a',
    { class: 'model-link', href: `#/${kind}/${encodeURIComponent(m.slug)}/view` },
    h('span', { class: 'title' }, m.title),
    h(
      'span',
      { class: 'meta' },
      kind === 'repo' ? m.slug : '',
      m.holdout != null ? h('span', { class: 'batch', title: 'Held-out batch (build.yaml holdout:)' }, `batch ${m.holdout}`) : null,
      kind === 'repo' ? stateBadge(m) : h('span', { class: 'badge status-demo' }, 'demo'),
      pending,
    ),
  );
}

const CLOSED_KEY = 'alphabrick.foldersClosed.v1';

/** Folders collapsed on this device, by name. */
function closedFolders(store: KV): Set<string> {
  try {
    const j = JSON.parse(store.getItem(CLOSED_KEY) ?? '[]');
    return new Set(Array.isArray(j) ? j.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function setClosed(store: KV, name: string, closed: boolean) {
  const s = closedFolders(store);
  if (closed) s.add(name);
  else s.delete(name);
  store.setItem(CLOSED_KEY, JSON.stringify([...s]));
}

const short = (sha: string) => sha.slice(0, 7);

/** Folders whose models are test sets with a verdicts.yaml (DECISIONS J9c). */
export const RECORD_FOLDERS = ['Held-out', 'Reference'];

/**
 * A test set's score history under its row (J9c): the official run (or the
 * first, for a reference set), then the latest, with the latest blocking
 * issues counted by verdict, e.g. "Score 119 → 3, all model errors".
 * Hidden when the model has no verdicts.yaml.
 */
function scoreLine(repo: RepoSource, slug: string, check: Promise<unknown | null>): HTMLElement {
  const el = h('p', { class: 'score-history', hidden: true });
  void Promise.all([repo.verdicts(slug), check.catch(() => null)])
    .then(([rec, json]) => {
      if (!rec || (!rec.runs.length && !rec.entries.length)) return;
      const s = scoreHistory(rec, json == null ? null : readCheck(json));
      if (!s.summary) return;
      const open = rec.entries.filter((e) => e.verdict === 'open').length;
      replace(
        el,
        h('span', { class: 'score-label' }, 'Score '),
        h('strong', null, s.summary),
        s.start ? h('small', { class: 'muted' }, ` · from the ${runLabel(s.start)}${s.latest?.fromCheck ? ' to the latest check' : ''}`) : null,
        h('small', { class: 'muted' }, ` · ${rec.entries.length} recorded failure${rec.entries.length === 1 ? '' : 's'}${open ? `, ${open} open` : ''}`),
      );
      el.title = runsTitle(rec);
      el.hidden = false;
    })
    .catch(() => {});
  return el;
}

function failure(err: unknown): HTMLElement {
  const msg = err instanceof Error ? err.message : String(err);
  return h('p', { class: 'error', role: 'alert' }, msg);
}

/**
 * The builds repo's models grouped by folder (DECISIONS J7b), each folder
 * collapsible with its description; each row has Move to folder… and
 * Delete model… (J7a), each one commit.
 */
function repoList(repo: RepoSource, initial: ModelSummary[], folders: Folder[]): HTMLElement {
  let models = [...initial];
  const status = h('p', { class: 'manage-status', role: 'status', 'aria-live': 'polite', hidden: true });
  const groupsEl = h('div', { class: 'folders' });
  /** Rows are made once, so moving a model doesn't fetch its check.json again. */
  const rows = new Map<string, HTMLLIElement>();
  const say = (text: string) => {
    status.textContent = text;
    status.hidden = false;
  };

  const row = (m: ModelSummary): HTMLLIElement => {
    let li = rows.get(m.slug);
    if (li) return li;
    const check = repo.check(m.slug);
    check.catch(() => {});
    const record = RECORD_FOLDERS.includes(folderOf(m, folders) ?? '') ? scoreLine(repo, m.slug, check) : null;
    const panel = h('div', { class: 'manage', hidden: true });
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'small manage-toggle',
        'aria-label': `Manage ${m.slug}`,
        title: 'Move or delete',
        'aria-expanded': 'false',
        onclick: () => {
          const open = panel.hidden;
          panel.hidden = !open;
          toggle.setAttribute('aria-expanded', String(open));
          if (open) menu(m.slug, panel);
        },
      },
      icon('more'),
    );
    li = h('li', { 'data-slug': m.slug }, h('div', { class: 'model-row' }, modelLink(repo, m, () => check), toggle), record, panel);
    rows.set(m.slug, li);
    return li;
  };

  const close = (slug: string) => {
    const li = rows.get(slug);
    if (!li) return;
    (li.querySelector('.manage') as HTMLElement).hidden = true;
    li.querySelector('.manage-toggle')!.setAttribute('aria-expanded', 'false');
  };

  /** The two actions, or one of their forms. */
  const menu = (slug: string, panel: HTMLElement) => {
    replace(
      panel,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'small', onclick: () => moveForm(slug, panel) }, 'Move to folder…'), h('button', { type: 'button', class: 'small danger', onclick: () => deleteForm(slug, panel) }, 'Delete model…')),
    );
  };

  const moveForm = (slug: string, panel: HTMLElement) => {
    const m = models.find((x) => x.slug === slug)!;
    const back = h('button', { type: 'button', class: 'small', onclick: () => menu(slug, panel) }, 'Back');
    const block = moveBlock(m, folders);
    if (block) {
      replace(panel, h('p', { class: 'note', role: 'note' }, block), h('div', { class: 'actions' }, back));
      return;
    }
    const here = folderOf(m, folders);
    const names = folderNames(models, folders);
    const select = h(
      'select',
      { 'aria-label': `Folder for ${slug}` },
      names.map((n) => h('option', { value: n, selected: n === here, disabled: n === here }, n === here ? `${n} (here now)` : n)),
    );
    if (select.selectedOptions[0]?.disabled) select.value = names.find((n) => n !== here) ?? '';
    const out = h('div');
    const go = h(
      'button',
      {
        type: 'button',
        class: 'small primary',
        onclick: async () => {
          const to = select.value;
          go.disabled = true;
          replace(out, h('p', { class: 'muted' }, 'Moving…'));
          try {
            const r = await moveModel(repo.client, slug, to, { from: here });
            models = models.map((x) => (x.slug === slug ? { ...x, folder: to } : x));
            close(slug);
            draw();
            say(r.changed ? `Moved ${slug} to ${to} (commit ${short(r.commit)}).` : `${slug} is already in ${to}.`);
          } catch (e) {
            go.disabled = false;
            replace(out, failure(e));
          }
        },
      },
      'Move',
    );
    replace(
      panel,
      h('label', { class: 'hint' }, `Move ${slug} from ${here ?? UNFILED} to:`),
      h('div', { class: 'row' }, select, go, back),
      h('p', { class: 'hint' }, 'One commit to its build.yaml (folder:).'),
      out,
    );
  };

  const deleteForm = (slug: string, panel: HTMLElement) => {
    const m = models.find((x) => x.slug === slug)!;
    const back = h('button', { type: 'button', class: 'small', onclick: () => menu(slug, panel) }, 'Back');
    const block = deleteBlock(m, models);
    if (block) {
      replace(panel, h('p', { class: 'note blocked', role: 'note' }, h('strong', null, 'Can’t delete. '), block), h('div', { class: 'actions' }, back));
      return;
    }
    const cancel = h('button', { type: 'button', class: 'small', onclick: () => menu(slug, panel) }, 'Cancel');
    const input = h('input', { type: 'text', 'aria-label': `Type ${slug} to confirm`, autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
    const out = h('div');
    const go = h(
      'button',
      {
        type: 'button',
        class: 'small danger',
        disabled: true,
        onclick: async () => {
          if (input.value.trim() !== slug) return;
          go.disabled = true;
          input.disabled = true;
          replace(out, h('p', { class: 'muted' }, 'Deleting…'));
          try {
            const r = await deleteModel(repo.client, slug);
            models = models.filter((x) => x.slug !== slug);
            rows.get(slug)?.remove();
            rows.delete(slug);
            draw();
            say(`Deleted ${slug}: ${r.files} file${r.files === 1 ? '' : 's'} in one commit (${short(r.commit)}). History keeps it.`);
          } catch (e) {
            input.disabled = false;
            go.disabled = input.value.trim() !== slug;
            replace(out, failure(e));
          }
        },
      },
      'Delete model',
    );
    input.addEventListener('input', () => (go.disabled = input.value.trim() !== slug));
    replace(
      panel,
      h(
        'div',
        { class: 'ask loses', role: 'group', 'aria-label': `Delete ${slug}` },
        h(
          'p',
          { class: 'note' },
          'This removes ',
          h('code', null, `models/${slug}/`),
          ' (model, build.yaml, photos, check results and renders) in one commit under your name. History keeps it. Type ',
          h('strong', null, slug),
          ' to confirm.',
        ),
        h('div', { class: 'row' }, input, go, cancel),
        out,
      ),
    );
    cancel.focus();
  };

  const draw = () => {
    const store = localStorage;
    const closed = closedFolders(store);
    const groups = groupByFolder(models, folders);
    replace(
      groupsEl,
      groups.map((g: FolderGroup<ModelSummary>) => {
        const name = g.name ?? UNFILED;
        const sorted = [...g.models].sort((a, b) => (a.holdout ?? 0) - (b.holdout ?? 0));
        const details = h(
          'details',
          { class: 'folder', 'data-folder': name, open: !closed.has(name) },
          h(
            'summary',
            null,
            h('span', { class: 'folder-name' }, name),
            h('span', { class: 'folder-count' }, `${g.models.length} model${g.models.length === 1 ? '' : 's'}`),
            g.description ? h('span', { class: 'folder-desc' }, g.description) : null,
          ),
          sorted.length ? h('ul', { class: 'models' }, sorted.map(row)) : h('p', { class: 'muted empty-folder' }, 'No models here yet.'),
        );
        details.addEventListener('toggle', () => setClosed(store, name, !details.open));
        return details;
      }),
    );
  };
  draw();
  return h('div', null, status, groupsEl);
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
    // folders.yaml is optional: without it, models group by their folder: lines alone
    Promise.all([repo.list(), repo.folders().catch(() => [] as Folder[])])
      .then(([models, folders]) => {
        repoBox.lastElementChild!.remove();
        repoBox.append(newModelPanel((o) => createModel(repo.client, o), (slug) => (location.hash = `#/repo/${encodeURIComponent(slug)}`)));
        if (!models.length) repoBox.append(h('p', { class: 'muted' }, 'No folders under models/ yet.'));
        else repoBox.append(repoList(repo, models, folders));
      })
      .catch((err) => {
        repoBox.lastElementChild!.remove();
        const fix = err instanceof GitHubError && ['unauthorized', 'forbidden', 'not-found', 'no-token'].includes(err.kind);
        repoBox.append(errorBox(err, fix ? [h('a', { class: 'button', href: '#/settings' }, 'Fix in settings')] : [h('button', { onclick: () => location.reload() }, 'Retry')]));
      });
  }

  if (demosShown(s, loadShowDemos(localStorage))) {
    const demos = DemoSource.list();
    const demo = new DemoSource();
    page.append(
      h(
        'div',
        { class: 'card demos' },
        h('h2', null, 'Demo models'),
        h('p', { class: 'demo-note' }, DEMO_NOTE),
        h('p', { class: 'muted' }, 'No token needed.'),
        h('ul', { class: 'models' }, demos.map((m) => h('li', { 'data-slug': m.slug }, modelLink(demo, m)))),
      ),
    );
  } else {
    page.append(h('p', { class: 'muted demos-hidden' }, 'Demo models are hidden while a builds repo is connected. ', h('a', { href: '#/settings' }, 'Show them in Settings'), '.'));
  }
  return page;
}
