/**
 * A page left open across a release. Its code loads some pieces when they are
 * first needed; the deploy keeps the pieces of recent releases for it, and if
 * one is gone all the same, the page reloads into the new version.
 */
const KEY = 'alphabrick.updated';

/** The main script a page names, e.g. "assets/index-abc.js". */
export function mainScript(html: string): string | null {
  return /<script[^>]+src="[^"]*?(assets\/index-[^"]+\.js)"/.exec(html)?.[1] ?? null;
}

/** Whether the site now has another version than this page. False when it can't be told (offline, a dev server). */
export async function isOutdated(own = mainScript(document.documentElement.outerHTML)): Promise<boolean> {
  if (!own) return false;
  try {
    const res = await fetch(new URL('index.html', document.baseURI), { cache: 'no-store' });
    const now = res.ok ? mainScript(await res.text()) : null;
    return !!now && now !== own;
  } catch {
    return false;
  }
}

export interface UpdateHooks {
  /** Save what is open; false when a reload would lose something. */
  settle(): Promise<boolean>;
  say(text: string): void;
  reload(): void;
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  outdated?: () => Promise<boolean>;
}

/** A piece of the app did not load: when that is because of a release, move to it. */
export async function onMissingPiece(h: UpdateHooks): Promise<void> {
  if (!(await (h.outdated ?? isOutdated)())) return; // offline, most likely: the message on screen says what failed
  if (!(await h.settle())) return h.say('AlphaBrick was updated while this page was open, and this needs the new version. Save your changes, then reload the page.');
  h.store.setItem(KEY, '1');
  h.reload();
}

/** After such a reload: what to say, once. */
export function updatedNote(store: UpdateHooks['store']): string | null {
  if (!store.getItem(KEY)) return null;
  store.removeItem(KEY);
  return 'AlphaBrick was updated, so the page reloaded. Your work is saved: do that last step again.';
}
