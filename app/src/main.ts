import './styles.css';
import { loadSettings, tokenExpiry } from './lib/settings.ts';
import { initTheme } from './lib/theme.ts';
import { onMissingPiece, updatedNote } from './lib/update.ts';
import { h, scroller } from './ui/dom.ts';
import { homePage } from './ui/home.ts';
import { ModelPage, REOPEN, TABS, type ModelRoute, type Tab } from './ui/model-page.ts';
import { settingsPage } from './ui/settings.ts';
import { APP_BUILD } from './lib/version.ts';

declare global {
  interface Window {
    appStarted?: boolean;
  }
}

type Route = { page: 'home' } | { page: 'settings'; about?: true } | ({ page: 'model' } & ModelRoute);

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(query);
  if (seg[0] === 'settings') return { page: 'settings' };
  // About is the bottom of Settings now; an old #/about link lands there
  if (seg[0] === 'about') return { page: 'settings', about: true };
  if ((seg[0] === 'repo' || seg[0] === 'demo') && seg[1]) {
    const tab = (TABS.some((t) => t.id === seg[2]) ? seg[2] : 'view') as Tab;
    const step = q.get('step');
    return { page: 'model', kind: seg[0], slug: seg[1], tab, file: q.get('file') ?? undefined, step: step && /^\d+$/.test(step) ? Math.max(0, Number(step) - 1) : undefined, ...(seg[0] === 'repo' && q.get('draft') ? { draft: true } : {}), ...(seg[0] === 'repo' && q.get('saved') ? { saved: true } : {}) };
  }
  return { page: 'home' };
}

initTheme();
const root = document.getElementById('app')!;
const banner = h('div', { class: 'banner', hidden: true, role: 'status' });
const main = h('main', { tabindex: '-1' });
/** A header page: an icon, with its name beside it from 720px. */
function navLink(href: string, name: string, paths: string): HTMLElement {
  const a = h('a', { href, 'aria-label': name, title: name });
  a.innerHTML = `<svg class="nav-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">${paths}</svg>`;
  a.append(h('span', { class: 'nav-label' }, name));
  return a;
}
// Models is the start page; Settings (with About at its bottom) is always last
const navLinks = {
  home: navLink('#/', 'Models', '<path d="M12 4.5 19.5 8.5 12 12.5 4.5 8.5z"/><path d="M4.5 8.5v8L12 20.5l7.5-4v-8"/><path d="M12 12.5v8"/><path d="M8.6 6.5a3.4 1.8 0 1 0 6.8 0a3.4 1.8 0 1 0-6.8 0"/><path d="M8.6 6.5v2a3.4 1.8 0 0 0 6.8 0v-2"/>'),
  settings: navLink('#/settings', 'Settings', '<path d="M19.05 10.12 L21.28 10.50 L21.28 13.50 L19.05 13.88 L18.32 15.66 L19.62 17.50 L17.50 19.62 L15.66 18.32 L13.88 19.05 L13.50 21.28 L10.50 21.28 L10.12 19.05 L8.34 18.32 L6.50 19.62 L4.38 17.50 L5.68 15.66 L4.95 13.88 L2.72 13.50 L2.72 10.50 L4.95 10.12 L5.68 8.34 L4.38 6.50 L6.50 4.38 L8.34 5.68 L10.12 4.95 L10.50 2.72 L13.50 2.72 L13.88 4.95 L15.66 5.68 L17.50 4.38 L19.62 6.50 L18.32 8.34 Z"/><circle cx="12" cy="12" r="3.2"/>'),
};
root.append(
  h(
    'header',
    { class: 'top' },
    // the icon, name, version and tagline are one button that reloads the app, so a new version arrives
    h(
      'button',
      { type: 'button', class: 'brand', title: 'Reload', 'aria-label': `AlphaBrick v${APP_BUILD.version}. Reload`, onclick: () => location.reload() },
      h('img', { class: 'logo', src: `${import.meta.env.BASE_URL}favicon.svg`, width: 36, height: 36, alt: '' }),
      h('span', { class: 'brand-text' },
        // one line of text, so the name and version share a baseline (as in RockID)
        h('span', { class: 'brand-line' }, h('span', { class: 'brand-name' }, 'AlphaBrick'), ' ', h('span', { class: 'app-version' }, `v${APP_BUILD.version}`)),
        h('span', { class: 'brand-tagline' }, 'AI assisted Lego building')),
    ),
    h('nav', { 'aria-label': 'Pages' }, navLinks.home, navLinks.settings),
  ),
  banner,
  main,
);

function updateBanner() {
  const s = loadSettings(localStorage);
  const e = tokenExpiry(s.tokenExpires);
  const show = !!s.token && (e.state === 'expired' || e.state === 'today' || e.state === 'soon');
  banner.hidden = !show;
  banner.className = `banner expiry-${e.state}`;
  banner.replaceChildren(...(show ? [e.text + ' ', h('a', { href: '#/settings' }, 'Settings')] : []));
}

let modelPage: ModelPage | null = null;
let shown: Route['page'] | null = null;

/** Mark a new history entry with whether the model list is the entry before it. */
function markEntry(fromList: boolean) {
  if (history.state == null) history.replaceState({ fromList }, '');
}
// "← Models" is the same as Back when the list is the page before (as in RockID)
main.addEventListener('click', (e) => {
  if (!(e.target as Element).closest('a.back') || e.ctrlKey || e.metaKey || e.shiftKey || !history.state?.fromList) return;
  e.preventDefault();
  history.back();
});

function render() {
  const r = parseRoute(location.hash);
  const sameModel = r.page === 'model' && !!modelPage && modelPage.route.kind === r.kind && modelPage.route.slug === r.slug && !modelPage.route.draft === !r.draft && !modelPage.route.saved === !r.saved;
  markEntry(shown === 'home' && r.page === 'model');
  shown = r.page;
  updateBanner();
  for (const [k, a] of Object.entries(navLinks)) {
    const on = k === r.page || (k === 'home' && r.page === 'model');
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.body.classList.toggle('on-model', r.page === 'model');
  if (sameModel) {
    modelPage!.update(r);
    return;
  }
  modelPage?.dispose();
  modelPage = null;
  scroller().scrollTo(0, 0);
  document.title = 'AlphaBrick';
  if (r.page === 'model') {
    modelPage = new ModelPage(r);
    main.replaceChildren(modelPage.el);
  } else if (r.page === 'settings') {
    main.replaceChildren(settingsPage(updateBanner));
    const about = r.about ? main.querySelector<HTMLDetailsElement>('#about') : null;
    if (about) {
      about.open = true;
      about.scrollIntoView();
    }
  }
  else main.replaceChildren(homePage());
  // so Page Down and the arrow keys scroll it straight away
  if (scroller() !== window && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
}

addEventListener('hashchange', render);
addEventListener(REOPEN, (e) => {
  const at = modelPage?.route;
  if (!at) return;
  modelPage!.dispose();
  modelPage = null;
  history.replaceState(history.state, '', `#/${at.kind}/${encodeURIComponent(at.slug)}`);
  render();
  (modelPage as ModelPage | null)?.tell((e as CustomEvent<string>).detail);
});
render();
window.appStarted = true; // index.html says so when this is never reached

// a piece of the app that is loaded when first needed did not come
addEventListener('vite:preloadError', (e) => {
  (e as Event & { payload: Error }).payload.message = 'a piece of the app did not load. Check your connection and try again, or reload the page.';
  void onMissingPiece({
    // a half-filled form (New model, Add photos) would be lost
    settle: async () => !document.querySelector('.new-model-title, .add-photos-list') && (!modelPage || (await modelPage.settle())),
    say: (text) => modelPage?.tell(text),
    reload: () => location.reload(),
    store: sessionStorage,
  });
});
const updated = updatedNote(sessionStorage);
if (updated) (modelPage as ModelPage | null)?.tell(updated);
