/**
 * Per-device settings in browser storage: builds repo, token, branch, this
 * device's name and the token's expiry date. GitHub does not expose a token's expiry to browser code
 * (the Github-Authentication-Token-Expiration header is not CORS-exposed), so
 * the date is entered by hand from the token page and checked here (plan R6).
 */
import type { RepoSettings } from './github.ts';

export interface AppSettings extends RepoSettings {
  /** YYYY-MM-DD, as shown on GitHub's token page. */
  tokenExpires: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  repo: 'jarretmorton/AlphaBrick-Builds',
  token: '',
  branch: '',
  tokenExpires: '',
};

/** What to call this device until it's given a name: the same guess HarkenJot makes. */
export function defaultDevice(ua: string = navigator.userAgent): string {
  return /android|iphone|ipad|ipod|mobile/i.test(ua) ? 'Phone' : 'Desktop';
}

const KEY = 'alphabrick.settings.v1';

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export function loadSettings(store: KV): AppSettings {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, device: defaultDevice() };
    const j = JSON.parse(raw) as Partial<AppSettings>;
    return {
      repo: typeof j.repo === 'string' && j.repo ? j.repo : DEFAULT_SETTINGS.repo,
      token: typeof j.token === 'string' ? j.token : '',
      branch: typeof j.branch === 'string' ? j.branch : '',
      device: typeof j.device === 'string' && j.device ? j.device : defaultDevice(),
      tokenExpires: typeof j.tokenExpires === 'string' ? j.tokenExpires : '',
    };
  } catch {
    return { ...DEFAULT_SETTINGS, device: defaultDevice() };
  }
}

export function saveSettings(store: KV, s: AppSettings) {
  store.setItem(KEY, JSON.stringify({ ...s, repo: s.repo.trim(), token: s.token.trim(), branch: (s.branch ?? '').trim(), device: (s.device ?? '').trim() }));
}

export function forgetToken(store: KV) {
  const s = loadSettings(store);
  saveSettings(store, { ...s, token: '', tokenExpires: '' });
}

export type ExpiryState = 'unknown' | 'ok' | 'soon' | 'today' | 'expired';

export interface Expiry {
  state: ExpiryState;
  /** Whole days from today to the expiry date (negative when past). */
  days: number | null;
  text: string;
}

/** Fine-grained tokens expire at the end of the shown day in UTC; treat the date as the last usable day. */
export function tokenExpiry(date: string, now: Date = new Date()): Expiry {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!m) return { state: 'unknown', days: null, text: 'Expiry date not set: enter it from the token page so the app can warn before it runs out.' };
  const exp = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((exp - today) / 86_400_000);
  if (days < 0) return { state: 'expired', days, text: `Token expired on ${date} (${-days} day${days === -1 ? '' : 's'} ago). Make a new one.` };
  if (days === 0) return { state: 'today', days, text: `Token expires today (${date}). Make a new one now.` };
  if (days <= 7) return { state: 'soon', days, text: `Token expires in ${days} day${days === 1 ? '' : 's'} (${date}).` };
  return { state: 'ok', days, text: `Token expires ${date} (in ${days} days).` };
}

// ---- the included model (DECISIONS J7d) ---------------------------------------------

const DEMOS_KEY = 'alphabrick.showDemos.v1';

/** The Settings switch: show the included model even with a builds repo connected. Off unless turned on. */
export function loadShowDemos(store: Pick<KV, 'getItem'>): boolean {
  return store.getItem(DEMOS_KEY) === 'true';
}

export function saveShowDemos(store: KV, on: boolean) {
  if (on) store.setItem(DEMOS_KEY, 'true');
  else store.removeItem(DEMOS_KEY);
}

/** The included model is hidden once a builds repo is connected (a token is set), unless the switch shows it. */
export function demosShown(s: Pick<AppSettings, 'token'>, showDemos: boolean): boolean {
  return !s.token || showDemos;
}
