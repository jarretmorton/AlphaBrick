/** Rebrickable dumps (cached by scripts/fetch-rebrickable.ts) and the part map, for L4, pool, find. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cachePaths } from '@alphabrick/core/node';
import type { PartMapper, PoolData, RealWorldData } from '@alphabrick/check';
import { mapKey, partMap } from './context.ts';

/**
 * Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, newlines inside
 * quotes): calls row() per record. Lines without quotes take a fast split.
 */
export function eachCsvRow(text: string, row: (fields: string[]) => void): void {
  let i = 0;
  const n = text.length;
  while (i < n) {
    let end = text.indexOf('\n', i);
    if (end < 0) end = n;
    const line = text.charCodeAt(end - 1) === 13 ? text.slice(i, end - 1) : text.slice(i, end);
    if (!line.includes('"')) {
      if (line.length) row(line.split(','));
      i = end + 1;
      continue;
    }
    // quoted record: may span lines
    const rec: string[] = [];
    let field = '';
    let q = false;
    let j = i;
    for (; j < n; j++) {
      const c = text[j];
      if (q) {
        if (c === '"') {
          if (text[j + 1] === '"') {
            field += '"';
            j++;
          } else q = false;
        } else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') {
        rec.push(field);
        field = '';
      } else if (c === '\n' || c === '\r') break;
      else field += c;
    }
    rec.push(field);
    row(rec);
    if (text[j] === '\r' && text[j + 1] === '\n') j++;
    i = j + 1;
  }
}

export function parseCsv(text: string): Record<string, string>[] {
  let head: string[] | null = null;
  const out: Record<string, string>[] = [];
  eachCsvRow(text, (r) => {
    if (!head) head = r;
    else if (r.length > 1) out.push(Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
  });
  return out;
}

/**
 * Stream a large dump (inventory_parts has over a million rows) without
 * building row objects: col(name) gives a column index, row() sees each record.
 */
export function scanTable(name: string, row: (r: string[], col: (c: string) => number) => void): boolean {
  const p = join(cachePaths().rebrickable, `${name}.csv.gz`);
  if (!existsSync(p)) return false;
  let idx: Map<string, number> | null = null;
  const col = (c: string) => idx!.get(c) ?? -1;
  eachCsvRow(gunzipSync(readFileSync(p)).toString('utf8'), (r) => {
    if (!idx) idx = new Map(r.map((h, i) => [h, i]));
    else if (r.length > 1) row(r, col);
  });
  return true;
}

const tableCache = new Map<string, Record<string, string>[]>();
export function table(name: string): Record<string, string>[] | null {
  if (tableCache.has(name)) return tableCache.get(name)!;
  const p = join(cachePaths().rebrickable, `${name}.csv.gz`);
  if (!existsSync(p)) return null;
  const rows = parseCsv(gunzipSync(readFileSync(p)).toString('utf8'));
  tableCache.set(name, rows);
  return rows;
}

export function hasRebrickable(): boolean {
  return existsSync(join(cachePaths().rebrickable, 'inventory_parts.csv.gz'));
}

/** LDraw → Rebrickable via data/part-map.json, falling back to the LDraw ID. */
export function mapper(): PartMapper {
  const map = partMap();
  return {
    part: (ldraw) => map.parts[mapKey(ldraw)]?.[0] ?? mapKey(ldraw),
    colour: (code) => map.colors[String(code)]?.[0] ?? null,
  };
}

/** Rebrickable → LDraw (first LDraw ID mapping to the part). */
export function reverseMapper() {
  const map = partMap();
  const parts = new Map<string, string>();
  for (const [ld, [rb]] of Object.entries(map.parts)) if (!parts.has(rb)) parts.set(rb, ld);
  const colours = new Map<number, number>();
  for (const [ld, [rb]] of Object.entries(map.colors)) if (!colours.has(rb)) colours.set(rb, Number(ld));
  return { part: (rb: string) => parts.get(rb) ?? rb, colour: (rb: number) => colours.get(rb) ?? null };
}

/**
 * Parts Rebrickable relates as the same part: mould variants (M in
 * part_relationships). Alternates (A) are left out: Rebrickable lists the
 * frictionless pin 3673 as an alternate of 2780. Each group's canonical name is its
 * smallest part number, so pools and models meet on one key.
 */
let groupCache: Map<string, string[]> | null = null;
export function partGroups(): Map<string, string[]> {
  if (groupCache) return groupCache;
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  scanTable('part_relationships', (r, col) => {
    if (r[col('rel_type')] !== 'M') return;
    const a = find(r[col('child_part_num')]);
    const b = find(r[col('parent_part_num')]);
    if (a !== b) a < b ? parent.set(b, a) : parent.set(a, b);
  });
  const groups = new Map<string, string[]>();
  for (const x of parent.keys()) {
    const root = find(x);
    groups.set(root, [...(groups.get(root) ?? []), x]);
  }
  groupCache = new Map();
  for (const members of groups.values()) {
    const sorted = [...new Set(members)].sort();
    for (const m of sorted) groupCache.set(m, sorted);
  }
  return groupCache;
}
/** Test hook: forget cached relationship groups. */
export const resetPartGroups = () => {
  groupCache = null;
  accentCache = null;
  tableCache.clear();
};
const variantsOf = (p: string) => {
  const g = partGroups().get(p);
  return g ? [p, ...g.filter((x) => x !== p)] : [p];
};
const canonicalOf = (p: string) => partGroups().get(p)?.[0] ?? p;

/**
 * Parts in Rebrickable's Electronics categories: filed under an accent colour
 * (hub 45601 in 14, motors in 322), see FixedColours in the checker.
 */
let accentCache: Set<string> | null = null;
export function accentParts(): Set<string> {
  if (accentCache) return accentCache;
  const cats = new Set((table('part_categories') ?? []).filter((r) => /electronic/i.test(r.name)).map((r) => r.id));
  if (!cats.size) cats.add('45');
  accentCache = new Set();
  scanTable('parts', (r, col) => cats.has(r[col('part_cat_id')]) && accentCache!.add(r[col('part_num')]));
  return accentCache;
}
const isAccent = (p: string) => accentParts().has(p);

/**
 * L4 data. With onlyParts (LDraw names used by the model), only those parts'
 * rows are kept, which keeps memory small on the full dumps.
 */
export function realWorld(onlyParts?: Iterable<string>): RealWorldData | undefined {
  const m = mapper();
  const keep = onlyParts ? new Set([...onlyParts].flatMap((p) => variantsOf(m.part(p)!))) : null;
  const produced = new Set<string>();
  const add = (r: string[], col: (c: string) => number) => {
    const part = r[col('part_num')];
    if (!keep || keep.has(part)) produced.add(`${part}|${r[col('color_id')]}`);
  };
  if (!scanTable('inventory_parts', add)) return undefined;
  scanTable('elements', add);
  const known = new Set<string>();
  if (!scanTable('parts', (r, col) => (!keep || keep.has(r[col('part_num')])) && known.add(r[col('part_num')]))) return undefined;
  return { mapper: m, produced: (p, c) => produced.has(`${p}|${c}`), knownPart: (p) => known.has(p), variants: variantsOf, accent: isAccent };
}

export const normaliseSet = (s: string) => (/-\d+$/.test(s) ? s : `${s}-1`);

export interface PoolRow {
  part: string;
  color: number;
  quantity: number;
  spare: boolean;
  source: string;
}

/** Inventory of a set (latest version), including sub-sets and minifig parts. */
export function setInventory(setNum: string): PoolRow[] | null {
  const inventories = table('inventories');
  if (!inventories || !hasRebrickable()) return null;
  const latest = new Map<string, { id: string; version: number }>();
  for (const r of inventories) {
    const v = Number(r.version);
    if (!latest.has(r.set_num) || v > latest.get(r.set_num)!.version) latest.set(r.set_num, { id: r.id, version: v });
  }
  const figs = table('inventory_minifigs') ?? [];
  const subs = table('inventory_sets') ?? [];
  // inventory id -> how many of it the set holds, and the set/fig it came from
  const want = new Map<string, { quantity: number; source: string }>();
  const visit = (num: string, quantity: number, depth: number) => {
    const inv = latest.get(num);
    if (!inv) return;
    const w = want.get(inv.id);
    want.set(inv.id, { quantity: (w?.quantity ?? 0) + quantity, source: num });
    if (depth >= 3) return;
    for (const r of figs) if (r.inventory_id === inv.id) visit(r.fig_num, quantity * Number(r.quantity), depth + 1);
    for (const r of subs) if (r.inventory_id === inv.id) visit(r.set_num, quantity * Number(r.quantity), depth + 1);
  };
  const set = normaliseSet(setNum);
  visit(set, 1, 0);
  if (!want.size) return [];
  const rows: PoolRow[] = [];
  scanTable('inventory_parts', (r, col) => {
    const w = want.get(r[col('inventory_id')]);
    if (!w) return;
    const spare = r[col('is_spare')];
    rows.push({ part: r[col('part_num')], color: Number(r[col('color_id')]), quantity: Number(r[col('quantity')]) * w.quantity, spare: spare === 'True' || spare === 't', source: w.source });
  });
  return rows;
}

export function poolData(sets: string[]): PoolData | undefined {
  const counts = new Map<string, number>();
  for (const s of sets) {
    const inv = setInventory(s);
    if (inv == null) return undefined;
    for (const r of inv) {
      const k = `${canonicalOf(r.part)}|${r.color}`;
      counts.set(k, (counts.get(k) ?? 0) + r.quantity);
    }
  }
  return { sets: sets.map(normaliseSet), counts, mapper: mapper(), canonical: canonicalOf, accent: isAccent };
}

/**
 * Colours each LDraw part was produced in, as LDraw codes: the union over the
 * part's mould variants of every colour Rebrickable's inventory_parts and
 * elements list it in, the same evidence L4 uses. Each Rebrickable colour maps
 * to its first LDraw code in the part map. Parts with no evidence are left
 * out. undefined when the dumps are not fetched. movedTo maps a moved LDraw
 * file ("3023" → "3023b") to its target: it gets the colours of both numbers,
 * since models keep using the old name.
 */
export function producedColourTable(ldrawIds: Iterable<string>, movedTo: Map<string, string> = new Map()): Map<string, number[]> | undefined {
  const m = mapper();
  const back = reverseMapper();
  const byPart = new Map<string, Set<number>>();
  const add = (r: string[], col: (c: string) => number) => {
    const part = r[col('part_num')];
    let s = byPart.get(part);
    if (!s) byPart.set(part, (s = new Set()));
    s.add(Number(r[col('color_id')]));
  };
  if (!scanTable('inventory_parts', add)) return undefined;
  scanTable('elements', add);
  const out = new Map<string, number[]>();
  for (const id of ldrawIds) {
    const key = mapKey(id);
    if (out.has(key)) continue;
    const target = movedTo.get(key);
    const rbs = [...new Set([m.part(key), target ? m.part(target) : null].filter((x): x is string => !!x))];
    const codes = new Set<number>();
    for (const v of rbs.flatMap(variantsOf)) for (const c of byPart.get(v) ?? []) {
      const code = back.colour(c);
      if (code != null) codes.add(code);
    }
    if (codes.size) out.set(key, [...codes].sort((a, b) => a - b));
  }
  return out;
}
