/**
 * Part geometry the packed model does not carry (a part picked as an
 * alternate), fetched over HTTP from a public copy of the LDraw library.
 * Off until enabled, so opening a model never touches the network for it.
 */
import { normalizeName, type FileSource } from '@alphabrick/core';

/**
 * GitHub mirror of the official library (CC BY 4.0, LDraw.org), the copy
 * three.js's LDraw examples load from; raw.githubusercontent.com allows
 * cross-origin reads. It trails the official library, so the site ships the
 * files it lacks (SITE_PARTS, scripts/build-app-parts.ts).
 */
export const LIBRARY_BASE = 'https://raw.githubusercontent.com/gkjohnson/ldraw-parts-library/master/complete/ldraw/';

/** Part files the mirror lacks, served with the app: a folder with index.json, the list of its files. */
export const SITE_PARTS = 'ldraw/';

type FetchLike = (input: string) => Promise<Response>;

export class LibrarySource implements FileSource {
  readonly origin = 'official' as const;
  enabled = false;
  readonly base: string;
  private fetchImpl: FetchLike;
  /** Full URL of the app's SITE_PARTS folder; set before the first read. */
  site: string | null = null;
  private siteFiles: Promise<Set<string>> | null = null;
  constructor(base = LIBRARY_BASE, fetchImpl?: FetchLike) {
    this.base = base.endsWith('/') ? base : `${base}/`;
    this.fetchImpl = fetchImpl ?? ((u) => fetch(u));
  }
  /** Subparts live under parts/s/, primitives under p/ (and p/48/, p/8/). */
  candidates(name: string): string[] {
    const n = normalizeName(name);
    if (/^(48|8)\//.test(n)) return [`p/${n}`];
    if (n.startsWith('s/')) return [`parts/${n}`];
    return [`parts/${n}`, `p/${n}`];
  }
  async read(path: string): Promise<string | null> {
    if (!this.enabled || path.startsWith('models/')) return null;
    const own = this.site && (await (this.siteFiles ??= this.listSite())).has(path) ? this.site : null;
    let res: Response;
    try {
      res = await this.fetchImpl((own ?? this.base) + path.split('/').map(encodeURIComponent).join('/'));
    } catch {
      return null;
    }
    return res.ok ? res.text() : null;
  }

  /** Empty when the site has none (a local build): the mirror still serves the rest. */
  private async listSite(): Promise<Set<string>> {
    try {
      const res = await this.fetchImpl(`${this.site}index.json`);
      return new Set(res.ok ? ((await res.json()) as string[]) : []);
    } catch {
      return new Set();
    }
  }
}
