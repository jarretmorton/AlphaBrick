import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Args } from '../args.ts';
import { findBuildsRoot } from '../context.ts';

export const help = `brick part build <name> [--python python3]
  Regenerates parts/custom/<name>/part.dat and part.stl from part.py.
  Runs the builds repo's pipeline from its root:
    python3 parts/build.py <name>
  (build123d; not bundled here). Without parts/build.py, falls back to
    python3 parts/custom/<name>/part.py --dat <part.dat> --stl <part.stl> [--printer printer.yaml]`;

export async function run(a: Args): Promise<number> {
  const [sub, name] = a._;
  if (sub !== 'build' || !name) {
    console.error(help);
    return 2;
  }
  const root = findBuildsRoot(process.cwd());
  if (!root) {
    console.error('not inside a builds repo (no models/ or parts/custom/ found)');
    return 1;
  }
  const dir = join(root, 'parts', 'custom', name);
  const py = join(dir, 'part.py');
  if (!existsSync(py)) {
    console.error(`missing ${py}`);
    return 1;
  }
  const pipeline = join(root, 'parts', 'build.py');
  const args = existsSync(pipeline) ? [pipeline, name] : [py, '--dat', join(dir, 'part.dat'), '--stl', join(dir, 'part.stl')];
  if (!existsSync(pipeline) && existsSync(join(root, 'printer.yaml'))) args.push('--printer', join(root, 'printer.yaml'));
  const r = spawnSync(String(a.flags.python ?? 'python3'), args, { cwd: root, stdio: 'inherit' });
  if (r.error) {
    console.error(`could not run python: ${r.error.message}`);
    return 1;
  }
  if (r.status !== 0) return r.status ?? 1;
  for (const f of ['part.dat', 'part.stl']) if (!existsSync(join(dir, f))) {
    console.error(`part.py exited 0 but did not write ${f}`);
    return 1;
  }
  console.log(`built ${join(dir, 'part.dat')} and part.stl`);
  return 0;
}
