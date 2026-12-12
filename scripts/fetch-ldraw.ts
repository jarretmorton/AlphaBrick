/**
 * Fetch the LDraw parts library (CC BY 4.0) into the cache:
 *   <cache>/ldraw             complete.zip (official parts, primitives, LDConfig.ldr)
 *   <cache>/ldraw-unofficial  ldrawunf.zip (parts on the tracker, searched after official)
 * Usage: node scripts/fetch-ldraw.ts [--force] [--no-unofficial]
 * Cache root: $ALPHABRICK_CACHE or ~/.cache/alphabrick. Never commit these files.
 */
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { download, flag, paths, unzip, writeManifest } from './lib.ts';

const OFFICIAL = 'https://library.ldraw.org/library/updates/complete.zip';
const UNOFFICIAL = 'https://library.ldraw.org/library/unofficial/ldrawunf.zip';

async function fetchZip(url: string, name: string, dest: string, strip?: RegExp) {
  const zip = join(paths.root, 'downloads', name);
  const m = await download(url, zip);
  rmSync(dest, { recursive: true, force: true });
  const { files } = await unzip(zip, dest, { strip });
  writeManifest(dest, { ...m, files, licence: 'CC BY 4.0 (see each file header)' });
  console.log(`unzip   ${files} files -> ${dest}`);
}

await fetchZip(OFFICIAL, 'complete.zip', paths.ldraw, /^ldraw\//i);
if (!flag('no-unofficial')) await fetchZip(UNOFFICIAL, 'ldrawunf.zip', paths.unofficial);
