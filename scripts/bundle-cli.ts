/**
 * Bundle the brick CLI and the fetch scripts into packages/cli/dist/ (one
 * self-contained .mjs each, Node >= 22, no npm install needed), with
 * data/part-map.json and data/shadow-extra/ next to them.
 * Usage: node scripts/bundle-cli.ts
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const dist = new URL('packages/cli/dist/', root);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const entries = {
  brick: 'packages/cli/src/brick.ts',
  'fetch-ldraw': 'scripts/fetch-ldraw.ts',
  'fetch-shadow': 'scripts/fetch-shadow.ts',
  'fetch-rebrickable': 'scripts/fetch-rebrickable.ts',
};
await build({
  absWorkingDir: root.pathname,
  entryPoints: entries,
  outdir: dist.pathname,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // CommonJS deps (yauzl) need require() inside an ES module
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'linked',
  logLevel: 'warning',
});
cpSync(new URL('data/part-map.json', root), new URL('part-map.json', dist));
cpSync(new URL('data/shadow-extra/', root), new URL('shadow-extra/', dist), { recursive: true });
// AlphaBrick connection data (CC BY-SA 4.0): only the parts/ overrides and licences
if (existsSync(new URL('connections/', root)))
  for (const d of readdirSync(new URL('connections/', root), { withFileTypes: true })) {
    if (!d.isDirectory() || !existsSync(new URL(`connections/${d.name}/parts/`, root))) continue;
    cpSync(new URL(`connections/${d.name}/parts/`, root), new URL(`connections/${d.name}/parts/`, dist), { recursive: true });
    for (const f of ['LICENSE', 'README.md'])
      if (existsSync(new URL(`connections/${d.name}/${f}`, root))) cpSync(new URL(`connections/${d.name}/${f}`, root), new URL(`connections/${d.name}/${f}`, dist));
  }
let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
} catch {}
writeFileSync(new URL('VERSION.json', dist), JSON.stringify({ commit, built: new Date().toISOString() }, null, 2));
console.log(`bundled ${Object.keys(entries).join(', ')} -> packages/cli/dist (commit ${commit.slice(0, 7)})`);
