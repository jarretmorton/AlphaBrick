/**
 * Fetch set models from the LDraw Official Model Repository (OMR) into
 * <cache>/omr, for checker calibration (Plan Section 8: real sets must pass L1–L3).
 * The list lives in scripts/omr-sets.json.
 *
 * Usage:
 *   node scripts/fetch-omr.ts                 download the listed models
 *   node scripts/fetch-omr.ts --discover [q]  list OMR model links (optionally filtered), for choosing sets
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { download, flag, paths } from './lib.ts';

export interface OmrSet {
  /** Rebrickable/LEGO set number, e.g. 8860-1. */
  set: string;
  title: string;
  technic?: boolean;
  /** File name in the OMR library folder. */
  file: string;
  /** Full URL; defaults to OMR_BASE + file. */
  url?: string;
}

export const OMR_BASE = 'https://library.ldraw.org/library/omr/';
const listPath = new URL('./omr-sets.json', import.meta.url);

export function omrSets(): OmrSet[] {
  return JSON.parse(readFileSync(listPath, 'utf8')).sets;
}

export function omrPath(s: OmrSet): string {
  return join(paths.omr, s.file.toLowerCase());
}

async function discover(query: string | undefined) {
  const pages = ['https://library.ldraw.org/omr/sets', 'https://library.ldraw.org/omr'];
  if (query) pages.unshift(`https://library.ldraw.org/omr/sets?search=${encodeURIComponent(query)}`, `https://library.ldraw.org/omr/sets?tableSearch=${encodeURIComponent(query)}`);
  const out: string[] = [];
  mkdirSync(join(paths.omr, 'discover'), { recursive: true });
  for (const [i, url] of pages.entries()) {
    try {
      const res = await fetch(url);
      const html = await res.text();
      writeFileSync(join(paths.omr, 'discover', `page-${i}.html`), html);
      const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => /\.(mpd|ldr)\b|omr\/sets\/\d+/i.test(h));
      out.push(`# ${url} -> HTTP ${res.status}, ${html.length} bytes, ${links.length} links`, ...[...new Set(links)]);
    } catch (e) {
      out.push(`# ${url} -> ${e}`);
    }
  }
  console.log(out.join('\n'));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (flag('discover')) {
    const i = process.argv.indexOf('--discover');
    await discover(process.argv[i + 1]?.startsWith('--') ? undefined : process.argv[i + 1]);
  } else {
    let failed = 0;
    for (const s of omrSets()) {
      try {
        await download(s.url ?? OMR_BASE + encodeURIComponent(s.file), omrPath(s), 3650);
      } catch (e) {
        failed++;
        console.error(`FAILED ${s.set} ${s.file}: ${e}`);
      }
    }
    process.exit(failed ? 1 : 0);
  }
}
