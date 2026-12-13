/**
 * Derive missing connection metas from a part's own geometry and Shadow data,
 * and write them to data/shadow-extra/parts/<part>.dat (CC BY-SA 4.0). Each
 * mode replaces only its own generated block, so hand-written entries stay.
 *
 *   node scripts/shadow-extra.ts tubes <part>...  a stud fits inside each open
 *       stud tube (p/stud4.dat, inner radius 6) the Shadow data leaves out
 *   node scripts/shadow-extra.ts gaps <part>...   an R8 ring (the bottom of a
 *       round 1 x 1 part) fits in the gap between each 2 x 2 group of studs
 *   add --dry to print instead of writing.
 *
 * Needs the LDraw and Shadow libraries (scripts/fetch-*.ts, or the
 * ALPHABRICK_LIBRARY_URL / ALPHABRICK_SHADOW_URL fallbacks).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { apply, applyDir, ConnectionModel, identity, mul, normalize, Resolver, type Mat, type Vec3 } from '@alphabrick/core';
import { defaultLibrarySources, defaultShadowLibrary } from '@alphabrick/core/node';
import { partDescription } from '@alphabrick/check';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const [mode, ...parts] = args.filter((a) => a !== '--dry');
if (!['tubes', 'gaps'].includes(mode) || !parts.length) {
  console.error('usage: node scripts/shadow-extra.ts tubes|gaps <part>... [--dry]');
  process.exit(2);
}

const resolver = new Resolver(defaultLibrarySources(), undefined, { libraryFirst: true });
const cm = new ConnectionModel(resolver, defaultShadowLibrary({ connections: [] }));
const r2 = (n: number) => Math.round(n * 100) / 100;
const near = (a: Vec3, b: Vec3, tol = 0.1) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol;
const same = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.999;

/** SNAP_CYL ori whose sections extend along d (snap local -Y), for axis-aligned d. */
function ori(d: Vec3): string | null {
  const y: Vec3 = [-d[0], -d[1], -d[2]];
  const x: Vec3 = Math.abs(y[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  // z = x × y, then x = y × z for a right-handed frame
  const z: Vec3 = normalize([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]);
  const xx: Vec3 = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  if (same(d, [0, -1, 0])) return null;
  // rows of the matrix whose columns are the snap's local x, y, z in part coordinates
  return [0, 1, 2].map((i) => [xx[i], y[i], z[i]].map(r2).join(' ')).join(' ');
}

function snapLine(gender: 'F', secs: string, pos: Vec3, d: Vec3): string {
  const o = ori(d);
  return `0 !LDCAD SNAP_CYL [gender=${gender}] [caps=one] [secs=${secs}] [pos=${pos.map(r2).join(' ')}]${o ? ` [ori=${o}]` : ''}`;
}

/** Female cyl snaps already in the part's data at this position and direction. */
function hasFemale(part: string, pos: Vec3, d: Vec3): boolean {
  return cm.snaps(part).some((s) => s.kind === 'cyl' && s.gender === 'F' && near(s.origin, pos, 0.5) && Math.abs(s.axis[0] * d[0] + s.axis[1] * d[1] + s.axis[2] * d[2]) > 0.999);
}

function tubes(part: string): string[] {
  const out: string[] = [];
  const walk = (name: string, m: Mat, depth: number) => {
    const f = resolver.get(name)?.file;
    if (!f || depth > 8) return;
    for (const ref of f.refs) {
      const wm = mul(m, ref.matrix);
      const base = ref.file.split('/').pop()!.toLowerCase();
      if (base === 'stud4.dat' || base === 'stud4a.dat') {
        // the tube's open end is local y = -4; it runs to local y = 0
        const open = apply(wm, 0, -4, 0);
        const shut = apply(wm, 0, 0, 0);
        const len = Math.hypot(shut[0] - open[0], shut[1] - open[1], shut[2] - open[2]);
        const d = normalize([shut[0] - open[0], shut[1] - open[1], shut[2] - open[2]]);
        const r = Math.hypot(...applyDir(wm, 1, 0, 0));
        if (Math.abs(r - 1) > 0.01) continue; // scaled radially: not a stud-sized tube
        if (!hasFemale(part, open, d)) out.push(snapLine('F', `R 6 ${r2(len)}`, open, d));
        continue;
      }
      walk(ref.file, wm, depth + 1);
    }
  };
  walk(part, identity(), 0);
  return [...new Set(out)];
}

function gaps(part: string): string[] {
  const studs = cm.snaps(part).filter((s) => s.kind === 'cyl' && s.gender === 'M' && s.secs[0]?.shape === 'R' && s.secs[0].radius === 6);
  const out: string[] = [];
  for (const s of studs) {
    const a = s.axis;
    const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].filter((v) => Math.abs(v[0] * a[0] + v[1] * a[1] + v[2] * a[2]) < 1e-6) as Vec3[];
    if (axes.length !== 2) continue; // studs on axis-aligned faces only
    const [u, v] = axes;
    const at = (i: number, j: number): Vec3 => [s.origin[0] + 20 * (i * u[0] + j * v[0]), s.origin[1] + 20 * (i * u[1] + j * v[1]), s.origin[2] + 20 * (i * u[2] + j * v[2])];
    const has = (p: Vec3) => studs.some((t) => same(t.axis, a) && near(t.origin, p));
    if (!has(at(1, 0)) || !has(at(0, 1)) || !has(at(1, 1))) continue;
    const c: Vec3 = [s.origin[0] + 10 * (u[0] + v[0]), s.origin[1] + 10 * (u[1] + v[1]), s.origin[2] + 10 * (u[2] + v[2])];
    if (!hasFemale(part, c, a)) out.push(snapLine('F', 'R 8 4', c, a));
  }
  return [...new Set(out)];
}

const WHY: Record<string, string> = {
  tubes: 'A stud fits inside each open stud tube (inner radius 6), positions from the p/stud4.dat placements.',
  gaps: 'An R8 ring (the bottom of a round 1 x 1 part) fits between each 2 x 2 group of studs, positions from the stud snaps.',
};

for (const part of parts) {
  const name = part.toLowerCase().endsWith('.dat') ? part.toLowerCase() : `${part.toLowerCase()}.dat`;
  await resolver.loadTree(name);
  await cm.preload(name);
  const lines = mode === 'tubes' ? tubes(name) : gaps(name);
  const begin = `0 // generated ${mode} (scripts/shadow-extra.ts): ${WHY[mode]}`;
  const block = lines.length ? [begin, ...lines, `0 // end ${mode}`] : [];
  const file = new URL(`../data/shadow-extra/parts/${name}`, import.meta.url);
  let text = existsSync(file)
    ? readFileSync(file, 'utf8')
    : `0 AlphaBrick shadow supplement for "${partDescription(resolver, name)}"\n0 Author: AlphaBrick\n0 !LICENSE CC BY-SA 4.0, see LICENSE\n`;
  // replace an earlier block of this mode
  text = text.replace(new RegExp(`0 // generated ${mode} [\\s\\S]*?0 // end ${mode}\\n`), '');
  text = text.trimEnd() + '\n' + (block.length ? block.join('\n') + '\n' : '');
  console.log(`${name}: ${lines.length} ${mode}`);
  if (dry) console.log(block.join('\n'));
  else if (lines.length) writeFileSync(file, text);
}
