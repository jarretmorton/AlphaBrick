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
}

export interface PoolData {
  sets: string[];
  /** Quantity per `${rbPart}|${rbColour}`, spares included. */
  counts: Map<string, number>;
  mapper: PartMapper;
}

export function checkL4(parts: PartInstance[], data: RealWorldData): Issue[] {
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
    } else if (!data.produced(rb, rc)) {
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

/** Compare a model's parts with a pool of set inventories; overage warns. */
export function checkPool(parts: PartInstance[], pool: PoolData): PoolResult {
  const rows: PoolResult['rows'] = [];
  // aggregate in Rebrickable space: several LDraw IDs can map to one part
  const need = new Map<string, { part: string; color: number; rbPart: string | null; rbColour: number | null; need: number }>();
  for (const { part, color, count } of partCounts(parts)) {
    const rbPart = pool.mapper.part(part);
    const rbColour = pool.mapper.colour(color);
    const k = rbPart != null && rbColour != null ? `${rbPart}|${rbColour}` : `ldraw:${part}|${color}`;
    const e = need.get(k);
    if (e) e.need += count;
    else need.set(k, { part, color, rbPart, rbColour, need: count });
  }
  let overage = 0;
  for (const [k, e] of need) {
    const have = pool.counts.get(k) ?? 0;
    const over = Math.max(0, e.need - have);
    overage += over;
    rows.push({ ...e, have, over });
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
