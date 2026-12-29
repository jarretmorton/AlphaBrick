/**
 * Write data/shadow-extra/undersides.txt: the undersides the Shadow library
 * leaves out, read from the drawings of every part in the LDraw library.
 *
 *   node scripts/undersides.ts               every part (about four minutes on four cores)
 *   node scripts/undersides.ts <part>...     print these parts' lines only
 *
 * H lines are stud holes, for parts with no underside data or less than half of
 * what the drawing shows, and the inside of each open stud tube, which takes a
 * stud or a stud-sized pin between the usual positions. R lines are round 1 x 1 bottoms, whose rim (outer
 * radius 8) fits between four studs. See `undersideMetas` in core for the format.
 */
import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { apply, applyDir, ConnectionModel, identity, mul, Resolver, type Mat, type Snap } from '@alphabrick/core';
import { cachePaths, defaultLibrarySources, defaultShadowLibrary } from '@alphabrick/core/node';
import { MeshStore, partDescription } from '@alphabrick/check';
import { roundBottom, undersideHoles, type Hole } from './underside.ts';

/** Not System bricks, or parts whose undersides hold no studs. */
const SKIP = /^\W*(Minifig (Torso|Hips|Legs?)|Figure|Duplo|Tyre|Scala|Baseplate|Sticker|Cardboard|Modulex|Quatro|Primo|Clikits|Znap|Moved|_)\b|^\W*Moved to|Obsolete/i;

const args = process.argv.slice(2);
const shard = args[0] === '--shard' ? args.slice(1).map(Number) : null;

const r2 = (n: number) => Math.round(n * 100) / 100 || 0;

/** Rectangles of evenly spaced holes: `x y z nx nz`, from the lowest corner. */
function pack(holes: Hole[]): string[] {
  const left = new Map(holes.map((h) => [h.map(r2).join(' '), h.map(r2) as Hole]));
  const out: string[] = [];
  while (left.size) {
    const h = left.values().next().value!;
    const has = (i: number, j: number) => left.has([r2(h[0] + i * 20), h[1], r2(h[2] + j * 20)].join(' '));
    let best = [1, 1];
    for (let nx = 1; nx === 1 || has(nx - 1, 0); nx++) {
      let nz = 1;
      while (Array.from({ length: nx }, (_, i) => has(i, nz)).every(Boolean)) nz++;
      if (nx * nz > best[0] * best[1]) best = [nx, nz];
    }
    const [nx, nz] = best;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) left.delete([r2(h[0] + i * 20), h[1], r2(h[2] + j * 20)].join(' '));
    out.push(nx * nz > 1 ? `${h.join(' ')} ${nx} ${nz}` : h.join(' '));
  }
  return out;
}

const vertical = (s: Snap) => s.kind === 'cyl' && Math.abs(s.axis[1]) > 0.99;
/** Where a snap starts and ends, low end first. */
function ends(s: Snap): Hole[] {
  const len = s.secs.reduce((t, q) => t + q.length, 0);
  const y = [s.t0, s.t0 + len].map((t) => s.origin[1] + s.axis[1] * t).sort((a, b) => b - a);
  return y.map((v) => [s.origin[0], v, s.origin[2]]);
}

/** The open lower ends of the part's stud tubes (stud4, inner radius 6). */
function tubes(resolver: Resolver, part: string): Hole[] {
  const out: Hole[] = [];
  const walk = (name: string, m: Mat, depth: number) => {
    for (const ref of (depth < 9 && resolver.get(name)?.file.refs) || []) {
      const wm = mul(m, ref.matrix);
      if (!/^stud4a?\.dat$/i.test(ref.file.split(/[\\/]/).pop()!)) {
        walk(ref.file, wm, depth + 1);
        continue;
      }
      const [open, shut, x] = [apply(wm, 0, -4, 0), apply(wm, 0, 0, 0), applyDir(wm, 1, 0, 0)];
      const upright = Math.hypot(open[0] - shut[0], open[2] - shut[2]) < 0.01 && open[1] - shut[1] > 3.9;
      if (upright && Math.abs(Math.hypot(...x) - 1) < 0.01) out.push([open[0], open[1], open[2]]);
    }
  };
  walk(part, identity(), 0);
  return out.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]);
}

async function lines(part: string): Promise<string[]> {
  const resolver = new Resolver(defaultLibrarySources(), undefined, { libraryFirst: true });
  await resolver.loadTree(part);
  const description = resolver.get(part)?.file.description ?? '';
  if (SKIP.test(description) || SKIP.test(partDescription(resolver, part))) return [];
  const cm = new ConnectionModel(resolver, defaultShadowLibrary({ undersides: false }));
  await cm.preload(part);
  // a part without any data counts as joined to whatever it touches; half an answer would only take that away
  if (cm.snaps(part).every((s) => s.kind === 'gen')) return [];
  const snaps = cm.snaps(part).filter(vertical);
  const store = new MeshStore(resolver, 0);
  const mesh = store.mesh(part);
  if (!mesh.triangleCount) return [];
  const stud = snaps.find((s) => s.gender === 'M' && s.secs[0]?.radius === 6);
  const mod = (v: number) => ((v % 10) + 10) % 10;
  const known = snaps.filter((s) => s.gender === 'F' && [s.secs[0], s.secs[s.secs.length - 1]].some((q) => q && 'RS'.includes(q.shape) && Math.abs(q.radius - 6) < 0.3)).map((s) => ends(s)[0]);
  const min = mesh.min as unknown as number[];
  // no stud to line up with: the outline's corner lies on the same 10 LDU grid
  const anchor: [number, number] = stud ? [mod(stud.origin[0]), mod(stud.origin[2])] : [mod(r2(min[0])), mod(r2(min[2]))];
  const at = (a: Hole, b: Hole) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.6 && Math.abs(a[1] - b[1]) < 1.1;
  const found = undersideHoles(mesh.positions, anchor).filter((h) => !known.some((k) => at(h, k)));
  const holes = found.length > known.length ? found : [];
  for (const t of tubes(resolver, part)) if (![...known, ...holes].some((k) => at(t, k))) holes.push(t);
  const rims = snaps.filter((s) => s.gender === 'M' && s.secs.some((q) => q.shape === 'R' && Math.abs(q.radius - 8) < 0.3)).flatMap(ends);
  const rings = [...known, ...found].filter((h) => !rims.some((k) => Math.hypot(h[0] - k[0], h[2] - k[2]) < 0.6) && roundBottom(mesh.positions, h));
  const name = part.replace(/\.dat$/, '');
  return [...pack(holes).map((l) => `${name} H ${l}`), ...pack(rings).map((l) => `${name} R ${l}`)];
}

if (shard || args.length) {
  const parts = shard ? names().filter((_, i) => i % shard[1] === shard[0]) : args.map((a) => (a.endsWith('.dat') ? a : `${a}.dat`));
  for (const p of parts) for (const l of await lines(p)) console.log(l);
} else {
  const n = Math.max(1, availableParallelism());
  const jobs = n * 8;
  const out: string[] = [];
  let next = 0;
  const run = async () => {
    while (next < jobs) {
      const k = next++;
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--shard', String(k), String(jobs)], { stdio: ['ignore', 'pipe', 'inherit'] });
      let text = '';
      child.stdout.on('data', (d) => (text += d));
      const code = await new Promise((ok) => child.on('close', ok));
      if (code !== 0) throw new Error(`shard ${k} failed`);
      out.push(...text.split('\n').filter(Boolean));
    }
  };
  await Promise.all(Array.from({ length: n }, run));
  out.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const head = `// AlphaBrick shadow supplement, CC BY-SA 4.0 (see LICENSE). Generated by scripts/undersides.ts from the LDraw part drawings; do not edit.
// <part> H|R <x> <y> <z> [<nx> <nz>]: H stud hole, R round 1 x 1 rim; nx by nz of them, 20 LDU apart.
`;
  writeFileSync(new URL('../data/shadow-extra/undersides.txt', import.meta.url), head + out.join('\n') + '\n');
  console.log(`${out.length} lines, ${new Set(out.map((l) => l.split(' ')[0])).size} parts`);
}

function names(): string[] {
  const { ldraw } = cachePaths();
  const dirs = [ldraw, `${ldraw}-unofficial`].map((d) => join(d, 'parts'));
  return [...new Set(dirs.flatMap((d) => { try { return readdirSync(d); } catch { return []; } }).filter((f) => f.endsWith('.dat')))].sort();
}
