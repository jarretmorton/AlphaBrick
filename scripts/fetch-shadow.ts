/**
 * Fetch the LDCad Shadow library (CC BY-SA 4.0, Roland Melkert and contributors)
 * into <cache>/shadow. Downloaded at setup, never vendored.
 * Usage: node scripts/fetch-shadow.ts [--force] [--ref master]
 *
 * Tries the GitHub zip archives first, then a shallow git clone.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { existsSync, rmSync } from 'node:fs';
import { arg, download, paths, unzip, writeManifest } from './lib.ts';

const repo = 'RolandMelkert/LDCadShadowLibrary';
const ref = arg('ref');
const urls = ref
  ? [`https://github.com/${repo}/archive/refs/heads/${ref}.zip`, `https://codeload.github.com/${repo}/zip/refs/heads/${ref}`]
  : [`https://github.com/${repo}/archive/HEAD.zip`, `https://github.com/${repo}/archive/refs/heads/master.zip`, `https://codeload.github.com/${repo}/zip/refs/heads/master`];

const zip = join(paths.root, 'downloads', `shadow-${ref ?? 'head'}.zip`);
let done = false;
for (const url of urls) {
  try {
    const m = await download(url, zip, 7);
    rmSync(paths.shadow, { recursive: true, force: true });
    const { files, comment } = await unzip(zip, paths.shadow, { strip: /^[^/]+\// });
    // GitHub writes the commit id as the zip comment
    writeManifest(paths.shadow, { ...m, files, commit: comment.trim(), licence: 'CC BY-SA 4.0' });
    console.log(`unzip   ${files} files -> ${paths.shadow} (commit ${comment.trim()})`);
    done = true;
    break;
  } catch (e) {
    console.error(`failed  ${url}: ${e instanceof Error ? e.message : e}`);
  }
}
if (!done) {
  const dir = paths.shadow;
  rmSync(dir, { recursive: true, force: true });
  console.log(`clone   https://github.com/${repo}.git`);
  execFileSync('git', ['clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), `https://github.com/${repo}.git`, dir], { stdio: 'inherit' });
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  rmSync(join(dir, '.git'), { recursive: true, force: true });
  if (!existsSync(join(dir, 'parts')) && !existsSync(join(dir, 'Parts'))) throw new Error('clone has no parts/ folder');
  writeManifest(dir, { url: `https://github.com/${repo}.git`, fetchedAt: new Date().toISOString(), bytes: 0, commit, licence: 'CC BY-SA 4.0' });
  console.log(`cloned ${repo} at ${commit}`);
}
