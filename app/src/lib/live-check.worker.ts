/** Worker side of live-check.ts: keeps the parts it has loaded between checks. */
import { checkModel, type LooseOk } from '@alphabrick/check';
import { parseLDraw, Resolver, type LDrawDocument, type ShadowLibrary } from '@alphabrick/core';
import { loadColorList } from './color-data.ts';
import { makeShadowLibrary } from './connections.ts';
import { LibrarySource } from './library.ts';
import { DocumentSource } from './model.ts';

export interface CheckRequest {
  text: string;
  /** Sent with the first request: packed.mpd (part geometry) and the approved loose groups. */
  packed?: string | null;
  looseOk?: LooseOk[];
  /** Where the app serves the part files the mirror lacks (SITE_PARTS). */
  site?: string;
}

let resolver: Resolver | null = null;
let doc: LDrawDocument | null = null;
let shadow: Promise<ShadowLibrary> | null = null;
let looseOk: LooseOk[] = [];

self.onmessage = async (e: MessageEvent<CheckRequest>) => {
  const { text, packed, looseOk: ok, site } = e.data;
  try {
    if (!resolver) {
      const lib = new LibrarySource();
      lib.enabled = true;
      lib.site = site ?? null;
      resolver = new Resolver([...(packed ? [new DocumentSource([parseLDraw(packed)], 'official')] : []), lib]);
      looseOk = ok ?? [];
    }
    const next = parseLDraw(text, 'model.mpd');
    if (doc) resolver.replaceDocument(doc, next);
    doc = next;
    const known = (await loadColorList()).map((c) => c.code);
    const report = await checkModel(next, resolver, await (shadow ??= makeShadowLibrary()), { noSteps: true, looseOk, colors: new Set([16, 24, ...known, ...next.colors.keys()]) });
    self.postMessage({ report });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
