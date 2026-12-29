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
  return big.bvh.bvhcast(small.bvh, relativeMatrix(pb.matrix, ps.matrix), {
    intersectsTriangles: (t1, t2) => trianglesCross(t1.a, t1.b, t1.c, t2.a, t2.b, t2.c),
  });
}

type V = { x: number; y: number; z: number };
const EPS = 1e-6;

/**
 * Whether two shrunk triangles show the parts' volumes overlapping (Möller 1997
 * for crossing triangles). Coplanar triangles: facing opposite ways is surface
 * contact; facing the same way with overlapping area means the solids overlap
 * (two same-height bricks pushed into each other). Triangles must be wound
 * counter-clockwise about their outward normal.
 */
export function trianglesCross(a0: V, a1: V, a2: V, b0: V, b1: V, b2: V): boolean {
  const n1 = cross(sub(a1, a0), sub(a2, a0));
  const n2 = cross(sub(b1, b0), sub(b2, b0));
  const da = planeDistances(b0, n2, a0, a1, a2);
  if (da === 'coplanar') return dot(n1, n2) > 0 && coplanarOverlap(n1, [a0, a1, a2], [b0, b1, b2]);
  if (!da) return false;
  const db = planeDistances(a0, n1, b0, b1, b2);
  if (!db || db === 'coplanar') return false;
  // direction of the planes' intersection line
  const d = cross(n1, n2);
  const ax = Math.abs(d.x) >= Math.abs(d.y) && Math.abs(d.x) >= Math.abs(d.z) ? 'x' : Math.abs(d.y) >= Math.abs(d.z) ? 'y' : 'z';
  const ia = interval([a0[ax], a1[ax], a2[ax]], da);
  const ib = interval([b0[ax], b1[ax], b2[ax]], db);
  return Math.min(ia[1], ib[1]) - Math.max(ia[0], ib[0]) > EPS;
}

/** Signed distances of q0..q2 to the plane (p0, n); null unless they straddle it. */
function planeDistances(p0: V, n: V, q0: V, q1: V, q2: V): [number, number, number] | 'coplanar' | null {
  const l = Math.hypot(n.x, n.y, n.z);
  if (l < 1e-12) return null;
  const f = (q: V) => {
    const v = ((q.x - p0.x) * n.x + (q.y - p0.y) * n.y + (q.z - p0.z) * n.z) / l;
    return Math.abs(v) < EPS ? 0 : v;
  };
  const d: [number, number, number] = [f(q0), f(q1), f(q2)];
  if (d[0] === 0 && d[1] === 0 && d[2] === 0) return 'coplanar';
  // penetration needs vertices strictly on both sides; one side (or touching) is contact
  if (!(d[0] > 0 || d[1] > 0 || d[2] > 0) || !(d[0] < 0 || d[1] < 0 || d[2] < 0)) return null;
  return d;
}

/** Whether two coplanar triangles share area (more than a sliver): separating axes in 2D. */
function coplanarOverlap(n: V, a: V[], b: V[]): boolean {
  const k = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 0 : Math.abs(n.y) >= Math.abs(n.z) ? 1 : 2;
  const to2 = (v: V): [number, number] => (k === 0 ? [v.y, v.z] : k === 1 ? [v.z, v.x] : [v.x, v.y]);
  const A = a.map(to2), B = b.map(to2);
  for (const tri of [A, B])
    for (let i = 0; i < 3; i++) {
      const [x0, y0] = tri[i], [x1, y1] = tri[(i + 1) % 3];
      const ex = -(y1 - y0), ey = x1 - x0;
      const l = Math.hypot(ex, ey);
      if (l < 1e-12) continue;
      const proj = (pts: [number, number][]) => pts.map(([x, y]) => (x * ex + y * ey) / l);
      const pa = proj(A), pb = proj(B);
      if (Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb)) <= 1e-4) return false;
    }
  return true;
}

/** Interval along the intersection line where a triangle meets the other's plane. */
function interval(p: number[], d: [number, number, number]): [number, number] {
  const pts: number[] = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    if (d[i] === 0) pts.push(p[i]);
    if ((d[i] > 0 && d[j] < 0) || (d[i] < 0 && d[j] > 0)) pts.push(p[i] + ((p[j] - p[i]) * d[i]) / (d[i] - d[j]));
  }
  return pts.length ? [Math.min(...pts), Math.max(...pts)] : [Infinity, -Infinity];
}

const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

function compliantHit(store: MeshStore, a: PartInstance, b: PartInstance): boolean {
  const ma = store.collision(a.part);
  const mb = store.collision(b.part);
  return !!ma && !!mb && intersects(ma, mb, a, b);
}

export interface CollisionResult {
  issues: Issue[];
  pairs: [number, number][];
  stats: { candidatePairs: number; testedPairs: number; fitPairs: number; meshingPairs: number; collisions: number; ms: number };
}

export interface L2Options {
  /** Parts never tested for collision (flexible parts, stickers...), by part name. */
  exempt?: (part: string) => boolean;
  /** Pairs never tested for collision, though each part is tested against others (a figure's head and hair). */
  exemptPair?: (a: string, b: string) => boolean;
  /** Parts with compliant features (clips, sockets) tested with `compliant.inset`. */
  compliant?: { test: (part: string) => boolean; store: MeshStore };
  /**
   * Pairs joined by an axle, pin or bar snap (keys "i,j" with i < j), tested with
   * `fits.store`: these are nominal fits, not interference (J4 #3).
   */
  fits?: { pairs: Set<string>; store: MeshStore };
  /**
   * Drive parts (gears, racks, worms, treads, clutches, driving rings): a pair
   * of two is tested with `meshing.store`, since LDraw draws meshing teeth
   * interpenetrating (J4 #2).
   */
  meshing?: { test: (a: string, b: string) => boolean; store: MeshStore };
}

export function checkL2(store: MeshStore, parts: PartInstance[], opts: L2Options = {}): CollisionResult {
  const t0 = performance.now();
  const bounds = partBounds(store, parts);
  // shrunk meshes are smaller by the inset on each side
  const candidates = overlappingPairs(bounds, 2 * store.inset);
  const issues: Issue[] = [];
  const pairs: [number, number][] = [];
  let tested = 0;
  let fitPairs = 0;
  let meshingPairs = 0;
  for (const [i, j] of candidates) {
    const a = parts[i];
    const b = parts[j];
    if (opts.exempt?.(a.part) || opts.exempt?.(b.part) || opts.exemptPair?.(a.part, b.part)) continue;
    const ma = store.collision(a.part);
    const mb = store.collision(b.part);
    if (!ma || !mb) continue;
    tested++;
    if (opts.fits?.pairs.has(i < j ? `${i},${j}` : `${j},${i}`)) {
      fitPairs++;
      if (!compliantHit(opts.fits.store, a, b)) continue;
    }
    if (opts.meshing?.test(a.part, b.part)) {
      meshingPairs++;
      if (!compliantHit(opts.meshing.store, a, b)) continue;
    }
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
    stats: { candidatePairs: candidates.length, testedPairs: tested, fitPairs, meshingPairs, collisions: pairs.length, ms: Math.round(performance.now() - t0) },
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
