/**
 * three.js geometry for one part, built from packages/core's triangle soup
 * plus the part's LDraw edge lines (type 2), which core does not emit.
 */
import { apply, mul, partMesh, type LDrawFile, type Mat, type Resolver } from '@alphabrick/core';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export interface PartGeometry {
  /** Triangles in the instance's color (LDraw color 16). */
  main: THREE.BufferGeometry | null;
  /** Triangles with a fixed color (prints, two-color parts). */
  fixed: { color: number; geometry: THREE.BufferGeometry }[];
  /** Edge segments (two points per segment). */
  edges: THREE.BufferGeometry | null;
  min: [number, number, number];
  max: [number, number, number];
  triangles: number;
  missing: string[];
  /** true when the part itself could not be resolved: a stand-in box is drawn. */
  placeholder: boolean;
}

/** Smooth normals across edges under this angle (studs and axles look round). */
const CREASE = THREE.MathUtils.degToRad(35);
/** Parts above this triangle count get flat normals (crease smoothing is O(n) but heavy). */
const SMOOTH_LIMIT = 60_000;

function trianglesToGeometry(pos: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (pos.length / 9 <= SMOOTH_LIMIT) {
    const s = toCreasedNormals(g, CREASE);
    g.dispose();
    return s;
  }
  g.computeVertexNormals();
  return g;
}

export function buildPartGeometry(resolver: Resolver, part: string): PartGeometry {
  if (!resolver.get(part)) {
    // unresolved part: a 1 x 1 brick-sized stand-in so it still shows (and can be picked)
    const box = new THREE.BoxGeometry(20, 24, 20).translate(0, 12, 0);
    return { main: box, fixed: [], edges: null, min: [-10, 0, -10], max: [10, 24, 10], triangles: 12, missing: [part], placeholder: true };
  }
  const mesh = partMesh(resolver, part);
  const byColor = new Map<number, number[]>();
  for (let t = 0; t < mesh.triangleCount; t++) {
    const c = mesh.colors[t];
    let l = byColor.get(c);
    if (!l) byColor.set(c, (l = []));
    l.push(t);
  }
  const extract = (tris: number[]) => {
    const out = new Float32Array(tris.length * 9);
    tris.forEach((t, i) => out.set(mesh.positions.subarray(t * 9, t * 9 + 9), i * 9));
    return out;
  };
  let main: THREE.BufferGeometry | null = null;
  const fixed: PartGeometry['fixed'] = [];
  if (byColor.size === 1 && byColor.has(16)) main = trianglesToGeometry(mesh.positions);
  else
    for (const [c, tris] of byColor) {
      const g = trianglesToGeometry(extract(tris));
      if (c === 16 || c === 24) main = g;
      else fixed.push({ color: c, geometry: g });
    }
  const segs = partEdges(resolver, part);
  let edges: THREE.BufferGeometry | null = null;
  if (segs.length) {
    edges = new THREE.BufferGeometry();
    edges.setAttribute('position', new THREE.BufferAttribute(segs, 3));
  }
  return { main, fixed, edges, min: mesh.min, max: mesh.max, triangles: mesh.triangleCount, missing: mesh.missing, placeholder: false };
}

const edgeCache = new WeakMap<Resolver, Map<string, Float32Array>>();

/** Type 2 edge lines of a part in part coordinates, 6 floats per segment. */
export function partEdges(resolver: Resolver, part: string): Float32Array {
  let cache = edgeCache.get(resolver);
  if (!cache) edgeCache.set(resolver, (cache = new Map()));
  const hit = cache.get(part);
  if (hit) return hit;
  const out: number[] = [];
  const r = resolver.get(part);
  if (r) emitEdges(resolver, r.file, null, out, 0);
  const arr = Float32Array.from(out);
  cache.set(part, arr);
  return arr;
}

function emitEdges(resolver: Resolver, f: LDrawFile, m: Mat | null, out: number[], depth: number) {
  if (depth > 64) return;
  for (const l of f.lines) {
    if (l.kind === 2) {
      const c = l.coords;
      const a = m ? apply(m, c[0], c[1], c[2]) : [c[0], c[1], c[2]];
      const b = m ? apply(m, c[3], c[4], c[5]) : [c[3], c[4], c[5]];
      out.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    } else if (l.kind === 1) {
      const r = resolver.get(l.file);
      if (!r) continue;
      emitEdges(resolver, r.file, m ? mul(m, l.matrix) : l.matrix, out, depth + 1);
    }
  }
}


/** Points of a part on a coarse grid, to look up what is near a point. */
const grids = new WeakMap<THREE.BufferGeometry, Map<string, number[]>>();
const CELL = 2;
const NEAR = 0.6;

function onSurface(g: THREE.BufferGeometry, x: number, y: number, z: number): boolean {
  const pos = g.getAttribute('position');
  let grid = grids.get(g);
  if (!grid) {
    grids.set(g, (grid = new Map()));
    for (let i = 0; i < pos.count; i++) {
      const k = `${Math.floor(pos.getX(i) / CELL)},${Math.floor(pos.getY(i) / CELL)},${Math.floor(pos.getZ(i) / CELL)}`;
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    }
  }
  const [a, b, c] = [x, y, z].map((v) => Math.floor(v / CELL));
  for (let i = a - 1; i <= a + 1; i++)
    for (let j = b - 1; j <= b + 1; j++)
      for (let k = c - 1; k <= c + 1; k++)
        for (const v of grid.get(`${i},${j},${k}`) ?? []) if (Math.hypot(pos.getX(v) - x, pos.getY(v) - y, pos.getZ(v) - z) < NEAR) return true;
  return false;
}

/**
 * Whether a part moved by `rel` (in its own coordinates) looks as it did:
 * a 2 x 2 brick after a quarter turn, but not a slope. Checks that up to 400
 * of its corners land on corners of the same color.
 */
export function looksSame(g: PartGeometry, rel: Mat): boolean {
  if (g.placeholder) return false;
  return [g.main, ...g.fixed.map((f) => f.geometry)].every((geo) => {
    if (!geo) return true;
    const pos = geo.getAttribute('position');
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) if (!onSurface(geo, ...apply(rel, pos.getX(i), pos.getY(i), pos.getZ(i)))) return false;
    return true;
  });
}
