/**
 * Fetch the LDCad Shadow library (CC BY-SA 4.0, Roland Melkert and contributors)
 * into <cache>/shadow. Downloaded at setup, never vendored.
 * Usage: node scripts/fetch-shadow.ts [--force] [--ref master]
 */
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { arg, download, paths, unzip, writeManifest } from './lib.ts';

const ref = arg('ref') ?? 'master';
const url = `https://codeload.github.com/RolandMelkert/LDCadShadowLibrary/zip/refs/heads/${ref}`;
const zip = join(paths.root, 'downloads', `shadow-${ref}.zip`);
const m = await download(url, zip, 7);
rmSync(paths.shadow, { recursive: true, force: true });
const { files, comment } = await unzip(zip, paths.shadow, { strip: /^[^/]+\// });
// GitHub writes the commit id as the zip comment
writeManifest(paths.shadow, { ...m, files, commit: comment.trim(), licence: 'CC BY-SA 4.0' });
console.log(`unzip   ${files} files -> ${paths.shadow} (commit ${comment.trim()})`);
