import { GitHubClient, GitHubError, REPO_RE, BrowserTextCache } from '../lib/github.ts';
import { forgetToken, loadSettings, saveSettings, tokenExpiry, type AppSettings } from '../lib/settings.ts';
import { themePicker } from './theme-picker.ts';
import { versionEl } from './version.ts';
import { h } from './dom.ts';

/** GitHub's API cannot tell a page what a fine-grained token may do, so say so instead of guessing. */
export const TOKEN_SCOPE_NOTE = "GitHub doesn't report a fine-grained token's scopes; make sure it has read-only Contents only.";

const NEW_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function expiryBadge(s: AppSettings): HTMLElement | null {
  if (!s.token) return null;
  const e = tokenExpiry(s.tokenExpires);
  return h('span', { class: `badge expiry-${e.state}` }, e.text);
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
    h(
      'form',
      { class: 'form', onsubmit: save },
      h('label', { for: 'repo' }, 'Builds repo'),
      repo,
      h('label', { for: 'branch' }, 'Branch (optional)'),
      branch,
      h('label', { for: 'token' }, 'Read-only token'),
      h('div', { class: 'row' }, token, show),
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
        h('li', null, 'Repository access: ', h('em', null, 'Only select repositories'), ' → the builds repo.'),
        h('li', null, 'Permissions → Repository → ', h('em', null, 'Contents: Read-only'), '. Nothing else.'),
        h('li', null, 'Paste the token above, and copy its expiry date into “Token expires on”. GitHub does not let a web page read a token’s expiry, so the app warns from this date.'),
      ),
      h('p', { class: 'muted' }, 'The token is stored only in this browser on this device and sent only to api.github.com.'),
    ),
    h('p', { class: 'muted version-line' }, 'App version: ', versionEl()),
  );
}
