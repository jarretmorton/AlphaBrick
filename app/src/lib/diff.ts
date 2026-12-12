/**
 * Part-level diff between two versions of a model (plan U4, M1): which parts
 * were added, removed, moved (same part and colour, new place) or recoloured
 * (same part and place, new colour).
 */
import type { PartInstance } from '@alphabrick/core';

export type DiffKind = 'same' | 'added' | 'removed' | 'moved' | 'recoloured';

export interface DiffEntry {
  kind: DiffKind;
  /** Part in the old version (absent for added). */
  a?: PartInstance;
  /** Part in the new version (absent for removed). */
  b?: PartInstance;
  /** Distance moved in LDU (moved only). */
  distance?: number;
}

export interface DiffResult {
  entries: DiffEntry[];
  counts: Record<DiffKind, number>;
}

const POS_EPS = 0.05; // LDU
const ROT_EPS = 1e-3;

function sameTransform(a: Float64Array, b: Float64Array): boolean {
  for (let i = 0; i < 3; i++) if (Math.abs(a[i] - b[i]) > POS_EPS) return false;
  for (let i = 3; i < 12; i++) if (Math.abs(a[i] - b[i]) > ROT_EPS) return false;
  return true;
}

/** Hash key of a transform, rounded so near-identical placements collide. */
function placeKey(m: Float64Array): string {
  const r: string[] = [];
  for (let i = 0; i < 3; i++) r.push(Math.round(m[i] * 10).toString());
  for (let i = 3; i < 12; i++) r.push(Math.round(m[i] * 100).toString());
  return r.join(',');
}

function dist(a: PartInstance, b: PartInstance): number {
  return Math.hypot(a.matrix[0] - b.matrix[0], a.matrix[1] - b.matrix[1], a.matrix[2] - b.matrix[2]);
}

export function diffParts(oldParts: PartInstance[], newParts: PartInstance[]): DiffResult {
  const entries: DiffEntry[] = [];
  const usedA = new Set<number>();
  const usedB = new Set<number>();

  // 1. unchanged: same part, colour and transform
  const index = new Map<string, PartInstance[]>();
  for (const a of oldParts) {
    const k = `${a.part}|${a.color}|${placeKey(a.matrix)}`;
    const l = index.get(k);
    if (l) l.push(a);
    else index.set(k, [a]);
  }
  for (const b of newParts) {
    const l = index.get(`${b.part}|${b.color}|${placeKey(b.matrix)}`);
    const a = l?.find((x) => !usedA.has(x.id) && sameTransform(x.matrix, b.matrix));
    if (a) {
      usedA.add(a.id);
      usedB.add(b.id);
      entries.push({ kind: 'same', a, b });
    }
  }
  // near-misses of the rounding grid: fall back to a direct scan per part
  const restA = () => oldParts.filter((a) => !usedA.has(a.id));
  const restB = () => newParts.filter((b) => !usedB.has(b.id));
  for (const b of restB()) {
    const a = restA().find((x) => x.part === b.part && x.color === b.color && sameTransform(x.matrix, b.matrix));
    if (a) {
      usedA.add(a.id);
      usedB.add(b.id);
      entries.push({ kind: 'same', a, b });
    }
  }

  // 2. recoloured: same part and transform, different colour
  for (const b of restB()) {
    const a = restA().find((x) => x.part === b.part && sameTransform(x.matrix, b.matrix));
    if (a) {
      usedA.add(a.id);
      usedB.add(b.id);
      entries.push({ kind: 'recoloured', a, b });
    }
  }

  // 3. moved: same part and colour, paired greedily by shortest distance
  const pairs: { a: PartInstance; b: PartInstance; d: number }[] = [];
  const ra = restA();
  for (const b of restB()) for (const a of ra) if (a.part === b.part && a.color === b.color) pairs.push({ a, b, d: dist(a, b) });
  pairs.sort((x, y) => x.d - y.d);
  for (const p of pairs) {
    if (usedA.has(p.a.id) || usedB.has(p.b.id)) continue;
    usedA.add(p.a.id);
    usedB.add(p.b.id);
    entries.push({ kind: 'moved', a: p.a, b: p.b, distance: p.d });
  }

  // 4. the rest
  for (const a of restA()) entries.push({ kind: 'removed', a });
  for (const b of restB()) entries.push({ kind: 'added', b });

  const counts: Record<DiffKind, number> = { same: 0, added: 0, removed: 0, moved: 0, recoloured: 0 };
  for (const e of entries) counts[e.kind]++;
  return { entries, counts };
}
