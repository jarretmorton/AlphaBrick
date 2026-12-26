import { GitHubClient, GitHubError, BrowserTextCache, parseRepoInput } from '../lib/github.ts';
import { defaultDevice, forgetToken, loadSettings, loadShowDemos, saveSettings, saveShowDemos, tokenExpiry, type AppSettings } from '../lib/settings.ts';
import { themePicker } from './theme-picker.ts';
import { aboutSection } from './about.ts';
import { h } from './dom.ts';

/** GitHub's API cannot tell a page what a fine-grained token may do, so say so instead of guessing. */
export const TOKEN_SCOPE_NOTE = "GitHub doesn't report a fine-grained token's scopes; make sure it has Contents read and write on the builds repo only, and nothing else.";
/** What the token needs and why (plan D16, amended). */
export const TOKEN_SCOPE_HINT =
  'A fine-grained token with Contents read and write on the builds repo only. Kept only in this browser, and sent only to GitHub. A read-only token shows models but can’t save.';

const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function expiryBadge(s: AppSettings): HTMLElement | null {
  if (!s.token) return null;
  const e = tokenExpiry(s.tokenExpires);
  return h('span', { class: `badge expiry-${e.state}` }, e.text);
}

/** DECISIONS J7d: demo models are hidden once a builds repo is connected; this shows them again. Kept on this device. */
export function demoSwitch(): HTMLElement {
  const box = h('input', { id: 'show-demos', type: 'checkbox', checked: loadShowDemos(localStorage), onchange: () => saveShowDemos(localStorage, box.checked) });
  return h(
    'div',
    { class: 'settings-switch' },
    box,
    h('label', { for: 'show-demos' }, 'Show demo models'),
    h('p', { class: 'hint' }, 'The bundled demo models (box stand-ins) are hidden from the model list while a builds repo is connected. Turn this on to list them too.'),
  );
}

/** The GitHub sync section. HarkenJot's has the same fields, buttons and words, in the same order; keep the two alike (app style guide). */
function githubSection(onSaved: () => void): HTMLElement {
  const s = loadSettings(localStorage);
  const text = (id: string, value: string, placeholder: string) => h('input', { id, value, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const repo = text('repo', s.repo, 'owner/name');
  const branch = text('branch', s.branch || 'main', 'main');
  const device = text('device', s.device ?? '', defaultDevice());
  const token = h('input', { id: 'token', type: 'password', value: s.token, placeholder: 'github_pat_…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const expires = h('input', { id: 'expires', type: 'date', value: s.tokenExpires });
  const status = h('div', { class: 'status', 'aria-live': 'polite' });
  const show = h('button', { type: 'button', 'aria-label': 'Show token', onclick: () => reveal(token.type === 'password') }, 'Show');
  const reveal = (on: boolean) => {
    token.type = on ? 'text' : 'password';
    show.textContent = on ? 'Hide' : 'Show';
    show.setAttribute('aria-label', on ? 'Hide token' : 'Show token');
  };

  const read = (): AppSettings => ({ repo: repo.value.trim(), branch: branch.value.trim(), token: token.value.trim(), device: device.value.trim() || defaultDevice(), tokenExpires: expires.value });
  const fail = (...message: (Node | string)[]) => status.replaceChildren(h('div', { class: 'error', role: 'alert' }, message));

  const expiryLine = h('p', { class: 'expiry' });
  const renderExpiry = () => {
    const e = tokenExpiry(expires.value);
    expiryLine.className = `expiry expiry-${e.state}`;
    expiryLine.textContent = e.text;
    expiryLine.hidden = !token.value.trim() && !expires.value;
  };
  expires.addEventListener('input', renderExpiry);
  token.addEventListener('input', renderExpiry);
  renderExpiry();

  /** The fields as typed, or null after saying what's wrong with them. */
  const valid = (): AppSettings | null => {
    const v = read();
    const name = parseRepoInput(v.repo);
    if (!name) {
      fail('Repository must look like owner/name.');
      return null;
    }
    // Only a fine-grained token can be limited to one repo; a classic one
    // reaches every repo the account owns. One saved earlier keeps working
    // until it's replaced: this looks only at what is saved or tested here.
    if (v.token && !v.token.startsWith('github_pat_')) {
      fail('Use a fine-grained token (it starts with github_pat_) limited to the builds repo.');
      return null;
    }
    return { ...v, repo: name };
  };

  const save = (e: Event) => {
    e.preventDefault();
    const v = valid();
    if (!v) return;
    saveSettings(localStorage, v);
    repo.value = v.repo;
    device.value = v.device ?? '';
    forget.disabled = !v.token;
    status.replaceChildren(h('div', { class: 'ok' }, 'Saved on this device.'));
    onSaved();
  };

  const test = async () => {
    const v = valid();
    if (!v) return;
    status.replaceChildren(h('div', null, 'Testing…'));
    const client = new GitHubClient(v, { cache: null });
    try {
      const info = await client.repoInfo();
      if (!info.private) {
        fail(`${info.fullName} is public. Your builds only ever go into a private repo.`);
        return;
      }
      const models = await client.list('models', v.branch || undefined);
      const rl = client.rateLimit;
      const on = v.branch || info.defaultBranch;
      if (!models && on !== info.defaultBranch) {
        fail(h('strong', null, 'Token works, but nothing to open. '), `Branch ${on} has no models folder, or doesn’t exist. This repo’s main branch is called ${info.defaultBranch}.`);
        return;
      }
      status.replaceChildren(
        h(
          'div',
          { class: 'ok' },
          h('strong', null, 'Token works. '),
          `${info.fullName} (private), branch ${on}: ${models ? models.filter((m) => m.type === 'dir').length : 0} model folder(s).`,
          h('p', { class: 'muted scope-note' }, TOKEN_SCOPE_NOTE),
          rl ? h('p', { class: 'muted' }, `API calls left this hour: ${rl.remaining} of ${rl.limit}.`) : null,
        ),
      );
    } catch (err) {
      const kind = err instanceof GitHubError ? err.kind : 'other';
      fail(h('strong', null, `Failed (${kind}). `), (err as Error).message);
    }
  };

  const forgetNow = async () => {
    forgetToken(localStorage);
    await new BrowserTextCache().clear();
    token.value = '';
    expires.value = '';
    reveal(false);
    renderExpiry();
    forget.disabled = true;
    status.replaceChildren(h('div', { class: 'ok' }, 'Token and cached files removed from this device. The repository, branch and device name stay.'));
    onSaved();
  };
  const askForget = () =>
    status.replaceChildren(
      h(
        'div',
        { class: 'confirm', role: 'group', 'aria-label': 'Forget token' },
        h('p', null, 'Forget the token on this device? Models in the repo won’t open here until you paste one again. The token itself stays valid on GitHub.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'danger', onclick: () => void forgetNow() }, 'Forget it'), h('button', { type: 'button', onclick: () => status.replaceChildren() }, 'Cancel')),
      ),
    );
  const forget = h('button', { type: 'button', class: 'danger', disabled: !s.token, onclick: askForget }, 'Forget token');

  return h(
    'section',
    { class: 'github-sync', 'aria-labelledby': 'github-sync-title' },
    h('h2', { id: 'github-sync-title' }, 'GitHub sync'),
    h('p', { class: 'hint' }, 'Opens models from your private builds repo and saves changes back to it as commits.'),
    h(
      'form',
      { class: 'form', onsubmit: save },
      h('label', { for: 'repo' }, 'Repository'),
      repo,
      h('label', { for: 'branch' }, 'Branch'),
      branch,
      h('p', { class: 'hint' }, 'Almost always main.'),
      h('label', { for: 'token' }, 'Access token'),
      h('div', { class: 'row' }, token, show),
      h('p', { class: 'hint token-hint' }, TOKEN_SCOPE_HINT),
      h('label', { for: 'expires' }, 'Token expires on'),
      expires,
      expiryLine,
      h('label', { for: 'device' }, 'This device’s name'),
      device,
      h('p', { class: 'hint' }, 'Added to each commit, so the repo shows which device made it.'),
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'primary' }, 'Save'), h('button', { type: 'button', onclick: () => void test() }, 'Test connection'), forget),
      status,
    ),
    h(
      'details',
      { class: 'help' },
      h('summary', null, 'How to make a token'),
      h(
        'ol',
        null,
        h('li', null, 'Open ', h('a', { href: NEW_TOKEN_URL, target: '_blank', rel: 'noopener' }, 'GitHub → Fine-grained tokens → Generate new token'), '.'),
        h('li', null, 'Name it for this device, e.g. ', h('code', null, 'alphabrick-builds-phone'), ', and set an expiry date.'),
        h('li', null, 'Repository access: ', h('em', null, 'Only select repositories'), ' → the builds repo (', h('code', null, 'AlphaBrick-Builds'), ') and no other.'),
        h('li', null, 'Permissions → Repository → ', h('em', null, 'Contents: Read and write'), '. Nothing else (GitHub adds ', h('em', null, 'Metadata: Read-only'), ' by itself).'),
        h('li', null, 'Generate the token and paste it above.'),
        h('li', null, 'Copy its expiry date into “Token expires on”. GitHub doesn’t let a web page read it, so the app warns you from this date, starting 7 days before.'),
      ),
    ),
  );
}

export function settingsPage(onSaved: () => void): HTMLElement {
  return h('section', { class: 'page' }, h('h1', null, 'Settings'), themePicker(), githubSection(onSaved), demoSwitch(), aboutSection());
}
