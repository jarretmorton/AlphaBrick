/** The app's version, commit and build date, injected at build time (vite.config.ts, build-info.ts). */

declare const __APP_BUILD__: { version: string; commit: string; date: string };

export interface AppBuild {
  version: string;
  /** Full SHA, or '' when the build had no git and no GITHUB_SHA. */
  commit: string;
  date: string;
}

export const APP_BUILD: AppBuild = typeof __APP_BUILD__ === 'object' ? __APP_BUILD__ : { version: '0.0.0', commit: '', date: '' };

export const APP_REPO_URL = 'https://github.com/jarretmorton/AlphaBrick';

export const shortSha = (sha: string) => sha.slice(0, 7);

/** e.g. "v0.2.0 · abc1234 · 2026-12-13"; unknown parts are left out. */
export function versionText(b: AppBuild = APP_BUILD): string {
  return [`v${b.version}`, b.commit ? shortSha(b.commit) : '', b.date].filter(Boolean).join(' · ');
}

export function commitUrl(b: AppBuild = APP_BUILD): string | null {
  return b.commit ? `${APP_REPO_URL}/commit/${b.commit}` : null;
}
