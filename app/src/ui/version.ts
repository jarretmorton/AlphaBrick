import { APP_BUILD, commitUrl, shortSha, type AppBuild } from '../lib/version.ts';
import { h } from './dom.ts';

/** "v0.2.0 · abc1234 · 2026-12-13", the SHA linking to the commit on GitHub. */
export function versionEl(b: AppBuild = APP_BUILD, cls = 'app-version'): HTMLElement {
  const url = commitUrl(b);
  const parts: (Node | string)[] = [`v${b.version}`];
  if (b.commit && url) parts.push(' · ', h('a', { href: url, target: '_blank', rel: 'noopener', title: `Commit ${b.commit}` }, shortSha(b.commit)));
  if (b.date) parts.push(' · ', b.date);
  return h('span', { class: cls }, ...parts);
}
