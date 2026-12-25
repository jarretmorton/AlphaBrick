import './styles.css';
import { loadSettings, tokenExpiry } from './lib/settings.ts';
import { initTheme } from './lib/theme.ts';
import { onMissingPiece, updatedNote } from './lib/update.ts';
import { aboutPage } from './ui/about.ts';
import { h } from './ui/dom.ts';
import { homePage } from './ui/home.ts';
import { ModelPage, REOPEN, TABS, type ModelRoute, type Tab } from './ui/model-page.ts';
import { settingsPage } from './ui/settings.ts';
import { versionEl } from './ui/version.ts';

type Route = { page: 'home' } | { page: 'settings' } | { page: 'about' } | ({ page: 'model' } & ModelRoute);

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(query);
  if (seg[0] === 'settings') return { page: 'settings' };
  if (seg[0] === 'about') return { page: 'about' };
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
const main = h('main');
const navLinks = {
  home: h('a', { href: '#/' }, 'Models'),
  settings: h('a', { href: '#/settings' }, 'Settings'),
  about: h('a', { href: '#/about' }, 'About'),
};
root.append(
  h(
    'header',
    { class: 'top' },
    h('a', { class: 'logo', href: '#/', 'aria-hidden': 'true', tabindex: '-1' }, h('img', { src: `${import.meta.env.BASE_URL}favicon.svg`, width: 30, height: 30, alt: '' })),
    h('div', { class: 'brand-block' }, h('a', { class: 'brand', href: '#/' }, 'AlphaBrick', h('small', null, ' brick-compatible viewer')), versionEl()),
    h('nav', null, navLinks.home, navLinks.settings, navLinks.about),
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

function render() {
  const r = parseRoute(location.hash);
  updateBanner();
  for (const [k, a] of Object.entries(navLinks)) a.classList.toggle('active', k === r.page || (k === 'home' && r.page === 'model'));
  document.body.classList.toggle('on-model', r.page === 'model');
  if (r.page === 'model' && modelPage && modelPage.route.kind === r.kind && modelPage.route.slug === r.slug && !modelPage.route.draft === !r.draft && !modelPage.route.saved === !r.saved) {
    modelPage.update(r);
    return;
  }
  modelPage?.dispose();
  modelPage = null;
  window.scrollTo(0, 0);
  document.title = 'AlphaBrick';
  if (r.page === 'model') {
    modelPage = new ModelPage(r);
    main.replaceChildren(modelPage.el);
  } else if (r.page === 'settings') main.replaceChildren(settingsPage(updateBanner));
  else if (r.page === 'about') main.replaceChildren(aboutPage());
  else main.replaceChildren(homePage());
}

addEventListener('hashchange', render);
addEventListener(REOPEN, (e) => {
  const at = modelPage?.route;
  if (!at) return;
  modelPage!.dispose();
  modelPage = null;
  history.replaceState(null, '', `#/${at.kind}/${encodeURIComponent(at.slug)}`);
  render();
  (modelPage as ModelPage | null)?.tell((e as CustomEvent<string>).detail);
});
render();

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
