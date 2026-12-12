/** Rebrickable dumps (cached by scripts/fetch-rebrickable.ts) and the part map, for L4, pool, find. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { cachePaths } from '@alphabrick/core/node';
import type { PartMapper, PoolData, RealWorldData } from '@alphabrick/check';
import { mapKey, partMap } from './context.ts';

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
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

export function realWorld(): RealWorldData | undefined {
  const inv = table('inventory_parts');
  const parts = table('parts');
  if (!inv || !parts) return undefined;
  const produced = new Set<string>();
  for (const r of inv) produced.add(`${r.part_num}|${r.color_id}`);
  for (const r of table('elements') ?? []) produced.add(`${r.part_num}|${r.color_id}`);
  const known = new Set(parts.map((r) => r.part_num));
  return { mapper: mapper(), produced: (p, c) => produced.has(`${p}|${c}`), knownPart: (p) => known.has(p) };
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
export function setInventory(setNum: string, depth = 0): PoolRow[] | null {
  const inventories = table('inventories');
  const parts = table('inventory_parts');
  if (!inventories || !parts) return null;
  const set = normaliseSet(setNum);
  const versions = inventories.filter((r) => r.set_num === set);
  if (!versions.length) return depth === 0 ? [] : null;
  const latest = versions.reduce((a, b) => (Number(b.version) > Number(a.version) ? b : a));
  const rows: PoolRow[] = parts
    .filter((r) => r.inventory_id === latest.id)
    .map((r) => ({ part: r.part_num, color: Number(r.color_id), quantity: Number(r.quantity), spare: r.is_spare === 'True' || r.is_spare === 't', source: set }));
  if (depth < 3) {
    for (const r of table('inventory_minifigs') ?? []) {
      if (r.inventory_id !== latest.id) continue;
      for (const x of setInventory(r.fig_num, depth + 1) ?? []) rows.push({ ...x, quantity: x.quantity * Number(r.quantity), source: r.fig_num });
    }
    for (const r of table('inventory_sets') ?? []) {
      if (r.inventory_id !== latest.id) continue;
      for (const x of setInventory(r.set_num, depth + 1) ?? []) rows.push({ ...x, quantity: x.quantity * Number(r.quantity), source: r.set_num });
    }
  }
  return rows;
}

export function poolData(sets: string[]): PoolData | undefined {
  const counts = new Map<string, number>();
  for (const s of sets) {
    const inv = setInventory(s);
    if (inv == null) return undefined;
    for (const r of inv) counts.set(`${r.part}|${r.color}`, (counts.get(`${r.part}|${r.color}`) ?? 0) + r.quantity);
  }
  return { sets: sets.map(normaliseSet), counts, mapper: mapper() };
}
