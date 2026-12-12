import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { flattenModel, type PartInstance } from '@alphabrick/core';
import type { Args } from '../args.ts';
import { findBuildsRoot, parseModelText, resolveModelPath } from '../context.ts';

export const help = `brick diff <rev1> <rev2> <model> [--json]
  Added, removed and moved parts between two git revisions of a model.
  Use "." as rev2 for the working tree. Parts match by part and colour;
  moved = same part and colour, different position or rotation.`;

export interface DiffEntry {
  part: string;
  color: number;
  kind: 'added' | 'removed' | 'moved';
  from?: number[];
  to?: number[];
}

function show(rev: string, file: string): string {
  if (rev === '.') return readFileSync(file, 'utf8');
  const abs = resolve(file);
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dirname(abs), encoding: 'utf8' }).trim();
  return execFileSync('git', ['show', `${rev}:${relative(top, abs).split('\\').join('/')}`], { cwd: top, encoding: 'utf8', maxBuffer: 1 << 28 });
}

const pos = (p: PartInstance) => [p.matrix[0], p.matrix[1], p.matrix[2]];
const close = (a: PartInstance, b: PartInstance, eps = 0.01) => a.matrix.every((v, i) => Math.abs(v - b.matrix[i]) <= (i < 3 ? eps : 1e-3));

/** Match parts by part+colour: exact pose first, then nearest remaining. */
export function diffParts(before: PartInstance[], after: PartInstance[]): DiffEntry[] {
  const key = (p: PartInstance) => `${p.part}|${p.color}`;
  const groups = new Map<string, { a: PartInstance[]; b: PartInstance[] }>();
  for (const p of before) (groups.get(key(p)) ?? groups.set(key(p), { a: [], b: [] }).get(key(p))!).a.push(p);
  for (const p of after) (groups.get(key(p)) ?? groups.set(key(p), { a: [], b: [] }).get(key(p))!).b.push(p);
  const out: DiffEntry[] = [];
  for (const { a, b } of groups.values()) {
    const ra = a.filter((x) => {
      const i = b.findIndex((y) => close(x, y));
      if (i < 0) return true;
      b.splice(i, 1);
      return false;
    });
    // pair remaining by nearest position
    while (ra.length && b.length) {
      let best = [0, 0, Infinity];
      for (let i = 0; i < ra.length; i++)
        for (let j = 0; j < b.length; j++) {
          const [x, y] = [pos(ra[i]), pos(b[j])];
          const d = Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
          if (d < best[2]) best = [i, j, d];
        }
      const [x] = ra.splice(best[0], 1);
      const [y] = b.splice(best[1], 1);
      out.push({ part: x.part, color: x.color, kind: 'moved', from: pos(x), to: pos(y) });
    }
    for (const x of ra) out.push({ part: x.part, color: x.color, kind: 'removed', from: pos(x) });
    for (const y of b) out.push({ part: y.part, color: y.color, kind: 'added', to: pos(y) });
  }
  const order = { removed: 0, added: 1, moved: 2 };
  return out.sort((x, y) => order[x.kind] - order[y.kind] || x.part.localeCompare(y.part));
}

async function partsAt(rev: string, file: string) {
  const ctx = parseModelText(show(rev, file), file.split(/[\\/]/).pop()!, findBuildsRoot(dirname(file)));
  await ctx.resolver.loadTree(ctx.doc.main);
  return flattenModel(ctx.doc, ctx.resolver).parts;
}

export async function run(a: Args): Promise<number> {
  const [r1, r2, model] = a._;
  if (!r1 || !r2 || !model) {
    console.error(help);
    return 2;
  }
  const { file } = resolveModelPath(model);
  const d = diffParts(await partsAt(r1, file), await partsAt(r2, file));
  if (a.flags.json) console.log(JSON.stringify(d, null, 2));
  else {
    const fmt = (v?: number[]) => (v ? `(${v.map((n) => Math.round(n * 100) / 100).join(' ')})` : '');
    const sign = { added: '+', removed: '-', moved: '~' };
    for (const e of d) console.log(`${sign[e.kind]} ${e.part} colour ${e.color} ${e.kind === 'moved' ? `${fmt(e.from)} → ${fmt(e.to)}` : fmt(e.from ?? e.to)}`);
    const n = (k: string) => d.filter((e) => e.kind === k).length;
    console.log(`${n('added')} added, ${n('removed')} removed, ${n('moved')} moved`);
  }
  return 0;
}
