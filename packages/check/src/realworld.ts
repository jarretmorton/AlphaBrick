/**
 * L4 Real-world (part/colour produced, via Rebrickable) and pool checks.
 * Data comes through these interfaces so the checker stays browser-safe;
 * node.ts loads them from data/part-map.json and the Rebrickable dumps.
 */
import { partCounts, type PartInstance } from '@alphabrick/core';
import { ref } from './l1.ts';
import type { Issue } from './report.ts';

export interface PartMapper {
  /** Rebrickable part number for an LDraw part name ("3001.dat"), or null. */
  part(ldraw: string): string | null;
  /** Rebrickable colour id for an LDraw colour code, or null. */
  colour(ldraw: number): number | null;
}

export interface RealWorldData {
  mapper: PartMapper;
  /** Was this part made in this colour (seen in any set inventory or element list)? */
  produced(rbPart: string, rbColour: number): boolean;
  /** Is the part known to Rebrickable at all? */
  knownPart(rbPart: string): boolean;
  /**
   * Rebrickable parts that count as the same part (mould variants,
   * part_relationships M), the part itself first.
   */
  variants?(rbPart: string): string[];
  /** Is the part filed under an accent colour (Rebrickable's Electronics category)? */
  accent?(rbPart: string): boolean;
}

/**
 * Colours an LDraw part hard-codes in its own geometry (not 16/24). Rebrickable
 * files electronics (SPIKE hub 45601, motors 54675/54696) under one of these
 * accent colours, not under the main colour the model gives them. Only used
 * for parts accent() marks: a wheel's hard-coded black tyre says nothing
 * about its hub colour.
 */
export type FixedColours = (ldrawPart: string) => number[];

export interface PoolData {
  sets: string[];
  /** Quantity per `${canonical rbPart}|${rbColour}`, spares included. */
  counts: Map<string, number>;
  mapper: PartMapper;
  /** One name for a part and its mould variants (default: itself). */
  canonical?(rbPart: string): string;
  /** As RealWorldData.accent. */
  accent?(rbPart: string): boolean;
}

/** Rebrickable colours a part instance may be filed under: its own, then (accent parts) hard-coded ones. */
function rbColours(mapper: PartMapper, part: string, color: number, fixed: FixedColours | undefined, accent: boolean): number[] {
  const out: number[] = [];
  for (const c of [color, ...((accent && fixed?.(part)) || [])]) {
    const rc = mapper.colour(c);
    if (rc != null && !out.includes(rc)) out.push(rc);
  }
  return out;
}

export function checkL4(parts: PartInstance[], data: RealWorldData, fixed?: FixedColours): Issue[] {
  const issues: Issue[] = [];
  const unmapped: string[] = [];
  for (const { part, color, count } of partCounts(parts)) {
    const rb = data.mapper.part(part);
    const rc = data.mapper.colour(color);
    const instances = parts.filter((p) => p.part === part && p.color === color).map(ref);
    if (!rb || !data.knownPart(rb)) {
      unmapped.push(part);
      continue;
    }
    if (rc == null) {
      issues.push({ level: 'L4', severity: 'warn', code: 'unknown-colour', message: `colour ${color} has no Rebrickable equivalent (${part} ×${count})`, parts: instances });
    } else if (!(data.variants?.(rb) ?? [rb]).some((v) => rbColours(data.mapper, part, color, fixed, !!data.accent?.(rb)).some((c) => data.produced(v, c)))) {
      issues.push({
        level: 'L4',
        severity: 'warn',
        code: 'not-produced',
        message: `${part} (Rebrickable ${rb}) was never produced in colour ${color} (Rebrickable ${rc}) ×${count}`,
        parts: instances,
      });
    }
  }
  if (unmapped.length) {
    issues.push({
      level: 'L4',
      severity: 'warn',
      code: 'unmapped',
      message: `${unmapped.length} parts have no Rebrickable match: ${[...new Set(unmapped)].join(', ')}`,
    });
  }
  return issues;
}

export interface PoolResult {
  issues: Issue[];
  overage: number;
  rows: { part: string; color: number; rbPart: string | null; rbColour: number | null; need: number; have: number; over: number }[];
}

/**
 * Compare a model's parts with a pool of set inventories; overage warns.
 * Mould variants count as the same part (pool.canonical). An accent part
 * takes from its own colour first, then from colours it hard-codes.
 */
export function checkPool(parts: PartInstance[], pool: PoolData, fixed?: FixedColours): PoolResult {
  const rows: PoolResult['rows'] = [];
  const canon = (p: string) => pool.canonical?.(p) ?? p;
  // aggregate in Rebrickable space: several LDraw IDs can map to one part
  const need = new Map<string, { part: string; color: number; rbPart: string | null; rbColour: number | null; need: number; also: number[] }>();
  for (const { part, color, count } of partCounts(parts)) {
    const rbPart = pool.mapper.part(part);
    const rbColour = pool.mapper.colour(color);
    const k = rbPart != null && rbColour != null ? `${canon(rbPart)}|${rbColour}` : `ldraw:${part}|${color}`;
    const e = need.get(k);
    if (e) e.need += count;
    else need.set(k, { part, color, rbPart, rbColour, need: count, also: rbPart == null ? [] : rbColours(pool.mapper, part, color, fixed, !!pool.accent?.(rbPart)).slice(1) });
  }
  const left = new Map(pool.counts);
  const take = (k: string, n: number) => {
    const got = Math.min(n, left.get(k) ?? 0);
    if (got) left.set(k, (left.get(k) ?? 0) - got);
    return got;
  };
  // exact colours first, so a hard-coded colour never takes another part's share
  const have = new Map<string, number>();
  for (const [k, e] of need) have.set(k, take(k, e.need));
  let overage = 0;
  for (const [k, { also, ...e }] of need) {
    let h = have.get(k)!;
    for (const c of also) if (h < e.need && e.rbPart != null) h += take(`${canon(e.rbPart)}|${c}`, e.need - h);
    const over = Math.max(0, e.need - h);
    overage += over;
    rows.push({ ...e, have: h, over });
  }
  rows.sort((a, b) => b.over - a.over || a.part.localeCompare(b.part));
  const issues: Issue[] = rows
    .filter((r) => r.over > 0)
    .map((r) => ({
      level: 'pool' as const,
      severity: 'warn' as const,
      code: 'overage',
      message: `${r.part} colour ${r.color}: need ${r.need}, pool has ${r.have} (over by ${r.over})`,
    }));
  return { issues, overage, rows };
}
