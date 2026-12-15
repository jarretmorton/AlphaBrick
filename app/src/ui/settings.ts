import { GitHubClient, GitHubError, REPO_RE, BrowserTextCache } from '../lib/github.ts';
import { forgetToken, loadSettings, loadShowDemos, saveSettings, saveShowDemos, tokenExpiry, type AppSettings } from '../lib/settings.ts';
import { themePicker } from './theme-picker.ts';
import { versionEl } from './version.ts';
import { h } from './dom.ts';

/** GitHub's API cannot tell a page what a fine-grained token may do, so say so instead of guessing. */
export const TOKEN_SCOPE_NOTE = "GitHub doesn't report a fine-grained token's scopes; make sure it has Contents read and write on the builds repo only, and nothing else.";
/** What the token needs and why (plan D16, amended). */
export const TOKEN_SCOPE_HINT =
  'A fine-grained token with Contents read and write on the builds repo only. The app saves part edits, loose-part approvals and new model versions as commits under your name. An older read-only token still shows models; saving then says it is read-only.';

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

export function settingsPage(onSaved: () => void): HTMLElement {
  const s = loadSettings(localStorage);
  const repo = h('input', { id: 'repo', value: s.repo, placeholder: 'owner/name', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const branch = h('input', { id: 'branch', value: s.branch ?? '', placeholder: 'default branch', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const token = h('input', { id: 'token', type: 'password', value: s.token, placeholder: 'github_pat_…', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const expires = h('input', { id: 'expires', type: 'date', value: s.tokenExpires });
  const status = h('div', { class: 'status', 'aria-live': 'polite' });
  const show = h('button', { type: 'button', class: 'small', onclick: () => {
    token.type = token.type === 'password' ? 'text' : 'password';
    show.textContent = token.type === 'password' ? 'Show' : 'Hide';
  } }, 'Show');

  const read = (): AppSettings => ({ repo: repo.value.trim(), branch: branch.value.trim(), token: token.value.trim(), tokenExpires: expires.value });

  const renderExpiry = () => {
    const e = tokenExpiry(expires.value);
    expiryLine.className = `expiry expiry-${e.state}`;
    expiryLine.textContent = e.text;
  };
  const expiryLine = h('p', { class: 'expiry' });
  expires.addEventListener('input', renderExpiry);
  renderExpiry();

  const save = (e: Event) => {
    e.preventDefault();
    const v = read();
    if (!REPO_RE.test(v.repo)) {
      status.replaceChildren(h('div', { class: 'error' }, 'Repo must look like owner/name.'));
      return;
    }
    saveSettings(localStorage, v);
    status.replaceChildren(h('div', { class: 'ok' }, 'Saved on this device.'));
    onSaved();
  };

  const test = async () => {
    const v = read();
    status.replaceChildren(h('div', null, 'Testing…'));
    const client = new GitHubClient(v, { cache: null });
    try {
      const info = await client.repoInfo();
      const models = await client.list('models', v.branch || undefined);
      const rl = client.rateLimit;
      status.replaceChildren(
        h(
          'div',
          { class: 'ok' },
          h('strong', null, 'Token works. '),
          `${info.fullName} (${info.private ? 'private' : 'public'}), branch ${v.branch || info.defaultBranch}: ${models ? models.filter((m) => m.type === 'dir').length : 0} model folder(s).`,
          h('p', { class: 'muted scope-note' }, TOKEN_SCOPE_NOTE),
          rl ? h('p', { class: 'muted' }, `API calls left this hour: ${rl.remaining} of ${rl.limit}.`) : null,
          h('p', { class: 'muted' }, tokenExpiry(v.tokenExpires).text),
        ),
      );
    } catch (err) {
      const kind = err instanceof GitHubError ? err.kind : 'other';
      status.replaceChildren(h('div', { class: 'error', role: 'alert' }, h('strong', null, `Failed (${kind}). `), (err as Error).message));
    }
  };

  const forget = async () => {
    forgetToken(localStorage);
    await new BrowserTextCache().clear();
    token.value = '';
    expires.value = '';
    renderExpiry();
    status.replaceChildren(h('div', { class: 'ok' }, 'Token and cached files removed from this device.'));
    onSaved();
  };

  return h(
    'section',
    { class: 'page' },
    h('h1', null, 'Settings'),
    themePicker(),
    demoSwitch(),
    h(
      'form',
      { class: 'form', onsubmit: save },
      h('label', { for: 'repo' }, 'Builds repo'),
      repo,
      h('label', { for: 'branch' }, 'Branch (optional)'),
      branch,
      h('label', { for: 'token' }, 'Token (Contents read and write, builds repo only)'),
      h('div', { class: 'row' }, token, show),
      h('p', { class: 'muted hint token-hint' }, TOKEN_SCOPE_HINT),
      h('label', { for: 'expires' }, 'Token expires on'),
      expires,
      expiryLine,
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'primary' }, 'Save'), h('button', { type: 'button', onclick: test }, 'Test connection'), h('button', { type: 'button', class: 'danger', onclick: forget }, 'Forget token')),
      status,
    ),
    h(
      'details',
      { class: 'help', open: !s.token },
      h('summary', null, 'How to make a token'),
      h(
        'ol',
        null,
        h('li', null, 'Open ', h('a', { href: NEW_TOKEN_URL, target: '_blank', rel: 'noopener' }, 'GitHub → Fine-grained tokens → Generate new token'), '.'),
        h('li', null, 'Name it for this device, e.g. ', h('code', null, 'alphabrick-builds-phone'), ', and set an expiry date.'),
        h('li', null, 'Repository access: ', h('em', null, 'Only select repositories'), ' → the builds repo (', h('code', null, 'AlphaBrick-Builds'), ') and no other.'),
        h('li', null, 'Permissions → Repository → ', h('em', null, 'Contents: Read and write'), '. Nothing else (GitHub adds ', h('em', null, 'Metadata: Read-only'), ' by itself).'),
        h('li', null, 'Generate the token. Saves from the app are commits under your name, so the token can change only files in the builds repo.'),
        h('li', null, 'Paste the token above, and copy its expiry date into “Token expires on”. GitHub does not let a web page read a token’s expiry, so the app warns from this date.'),
      ),
      h('p', { class: 'muted' }, 'The token is stored only in this browser on this device and sent only to api.github.com.'),
    ),
    h('p', { class: 'muted version-line' }, 'App version: ', versionEl()),
  );
}
