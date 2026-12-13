import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cachePaths } from '@alphabrick/core/node';
import type { Args } from '../args.ts';
import { mapKey, partMap } from '../context.ts';
import { table } from '../rebrickable.ts';

export const help = `brick find <query> [--limit N] [--json]
  Search the LDraw library and the Rebrickable catalog by name, number or
  category. All words must match (case-insensitive).`;

export interface FindRow {
  ldraw: string | null;
  rebrickable: string | null;
  name: string;
  category: string;
}

/** Index of LDraw part headers (first line + !CATEGORY), cached as JSON. */
function ldrawIndex(): FindRow[] {
  const dir = join(cachePaths().ldraw, 'parts');
  if (!existsSync(dir)) return [];
  const idx = join(cachePaths().ldraw, 'find-index.json');
  if (existsSync(idx)) return JSON.parse(readFileSync(idx, 'utf8'));
  const rows: FindRow[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.dat')) continue;
    const head = readFileSync(join(dir, f), 'utf8').slice(0, 2000).split(/\r?\n/);
    const name = head[0].replace(/^0\s*/, '').trim();
    if (name.startsWith('~') || name.startsWith('_')) continue; // moved/alias/obsolete
    const cat = head.find((l) => /^0\s+!CATEGORY/.test(l))?.replace(/^0\s+!CATEGORY\s+/, '').trim() ?? name.split(/\s+/)[0];
    rows.push({ ldraw: f, rebrickable: null, name, category: cat });
  }
  writeFileSync(idx, JSON.stringify(rows));
  return rows;
}

/** LDraw library parts as {part, name}, for the checker's replacement suggestions (J2). */
export function ldrawCatalog(): { part: string; name: string }[] {
  return ldrawIndex().map((r) => ({ part: r.ldraw!, name: r.name }));
}

export function catalog(): FindRow[] {
  const map = partMap();
  const rows = ldrawIndex();
  for (const r of rows) r.rebrickable = map.parts[mapKey(r.ldraw!)]?.[0] ?? null;
  const seen = new Set(rows.map((r) => r.rebrickable).filter(Boolean));
  const cats = new Map((table('part_categories') ?? []).map((c) => [c.id, c.name]));
  const reverse = new Map<string, string>();
  for (const [ld, [rb]] of Object.entries(map.parts)) if (!reverse.has(rb)) reverse.set(rb, ld);
  for (const p of table('parts') ?? []) {
    if (seen.has(p.part_num)) continue;
    const ld = reverse.get(p.part_num);
    rows.push({ ldraw: ld ? `${ld}.dat` : null, rebrickable: p.part_num, name: p.name, category: cats.get(p.part_cat_id) ?? '' });
  }
  return rows;
}

export function search(rows: FindRow[], query: string): FindRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = rows.filter((r) => {
    const hay = `${r.ldraw ?? ''} ${r.rebrickable ?? ''} ${r.name} ${r.category}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const q = query.toLowerCase();
  const score = (r: FindRow) => (r.ldraw?.replace(/\.dat$/, '') === q || r.rebrickable === q ? 0 : r.name.toLowerCase().startsWith(q) ? 1 : 2);
  return hits.sort((a, b) => score(a) - score(b) || a.name.length - b.name.length);
}

export async function run(a: Args): Promise<number> {
  const q = a._.join(' ');
  if (!q) {
    console.error(help);
    return 2;
  }
  const rows = catalog();
  if (!rows.length) {
    console.error('no catalog: run npm run fetch:ldraw (and fetch:rebrickable) first');
    return 1;
  }
  const limit = Number(a.flags.limit ?? 30);
  const hits = search(rows, q);
  if (a.flags.json) console.log(JSON.stringify(hits.slice(0, limit), null, 2));
  else {
    for (const r of hits.slice(0, limit)) console.log(`${(r.ldraw ?? '-').padEnd(16)} ${(r.rebrickable ?? '-').padEnd(12)} ${r.name}  [${r.category}]`);
    console.log(`${hits.length} matches${hits.length > limit ? ` (first ${limit} shown; --limit N)` : ''}`);
  }
  return 0;
}
