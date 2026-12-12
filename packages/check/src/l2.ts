/**
 * L2 Collisions: mesh-vs-mesh intersection (three-mesh-bvh) on part meshes
 * shrunk by an inset, so parts that merely touch (seated studs, pins in holes,
 * stacked faces) do not count.
 */
import { transformedBounds, type PartInstance } from '@alphabrick/core';
import { relativeMatrix, type CollisionMesh, type MeshStore } from './meshes.ts';
import { ref } from './l1.ts';
import type { Issue } from './report.ts';

export interface Bounds {
  min: number[];
  max: number[];
}

export function partBounds(store: MeshStore, parts: PartInstance[]): Bounds[] {
  return parts.map((p) => transformedBounds(store.mesh(p.part), p.matrix));
}

/** Pairs of parts whose world bounds overlap by more than `margin` on every axis (sweep and prune on x). */
export function overlappingPairs(bounds: Bounds[], margin = 0): [number, number][] {
  const order = bounds.map((_, i) => i).sort((a, b) => bounds[a].min[0] - bounds[b].min[0]);
  const pairs: [number, number][] = [];
  for (let x = 0; x < order.length; x++) {
    const a = bounds[order[x]];
    for (let y = x + 1; y < order.length; y++) {
      const b = bounds[order[y]];
      if (b.min[0] > a.max[0] - margin) break;
      if (b.min[1] < a.max[1] - margin && a.min[1] < b.max[1] - margin && b.min[2] < a.max[2] - margin && a.min[2] < b.max[2] - margin)
        pairs.push(order[x] < order[y] ? [order[x], order[y]] : [order[y], order[x]]);
    }
  }
  return pairs;
}

function intersects(ma: CollisionMesh, mb: CollisionMesh, a: PartInstance, b: PartInstance): boolean {
  // test the smaller mesh against the larger BVH
  const [big, small, pb, ps] = ma.mesh.triangleCount >= mb.mesh.triangleCount ? [ma, mb, a, b] : [mb, ma, b, a];
  return big.bvh.intersectsGeometry(small.geometry, relativeMatrix(pb.matrix, ps.matrix));
}

function compliantHit(store: MeshStore, a: PartInstance, b: PartInstance): boolean {
  const ma = store.collision(a.part);
  const mb = store.collision(b.part);
  return !!ma && !!mb && intersects(ma, mb, a, b);
}

export interface CollisionResult {
  issues: Issue[];
  pairs: [number, number][];
  stats: { candidatePairs: number; testedPairs: number; collisions: number; ms: number };
}

export interface L2Options {
  /** Parts never tested for collision (flexible parts, stickers...), by part name. */
  exempt?: (part: string) => boolean;
  /** Parts with compliant features (clips, sockets) tested with `compliant.inset`. */
  compliant?: { test: (part: string) => boolean; store: MeshStore };
}

export function checkL2(store: MeshStore, parts: PartInstance[], opts: L2Options = {}): CollisionResult {
  const t0 = performance.now();
  const bounds = partBounds(store, parts);
  // shrunk meshes are smaller by the inset on each side
  const candidates = overlappingPairs(bounds, 2 * store.inset);
  const issues: Issue[] = [];
  const pairs: [number, number][] = [];
  let tested = 0;
  for (const [i, j] of candidates) {
    const a = parts[i];
    const b = parts[j];
    if (opts.exempt?.(a.part) || opts.exempt?.(b.part)) continue;
    const ma = store.collision(a.part);
    const mb = store.collision(b.part);
    if (!ma || !mb) continue;
    tested++;
    if (intersects(ma, mb, a, b) && !(opts.compliant && (opts.compliant.test(a.part) || opts.compliant.test(b.part)) && !compliantHit(opts.compliant.store, a, b))) {
      pairs.push([i, j]);
      issues.push({
        level: 'L2',
        severity: 'block',
        code: 'collision',
        message: `${a.part} ${desc(store, a.part)} (${where(a)}) intersects ${b.part} ${desc(store, b.part)} (${where(b)})`,
        parts: [ref(a), ref(b)],
      });
    }
  }
  return {
    issues,
    pairs,
    stats: { candidatePairs: candidates.length, testedPairs: tested, collisions: pairs.length, ms: Math.round(performance.now() - t0) },
  };
}

/**
 * Smallest inset (from `steps`) at which a colliding pair no longer
 * intersects: a measure of how deep the overlap is. Infinity if none clears.
 */
export function clearanceInset(stores: MeshStore[], a: PartInstance, b: PartInstance): number {
  for (const store of stores) {
    const ma = store.collision(a.part);
    const mb = store.collision(b.part);
    if (!ma || !mb) return store.inset;
    if (!ma.bvh.intersectsGeometry(mb.geometry, relativeMatrix(a.matrix, b.matrix))) return store.inset;
  }
  return Infinity;
}

function desc(store: MeshStore, part: string): string {
  const d = store.resolver.get(part)?.file.description;
  return d ? `"${d.replace(/^~/, '').replace(/\s+/g, ' ')}"` : '';
}

/** Where a part sits; a part inside a submodel names the instance, since a submodel placed twice collides twice. */
function where(p: PartInstance): string {
  return p.path.length > 1 ? `line ${p.line} of ${p.file}, instance at root line ${p.topLine}` : `line ${p.line}`;
}
