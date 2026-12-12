import { apply, det, mul, type Mat } from './math.ts';
import type { LDrawFile } from './parse.ts';
import type { Resolver } from './resolver.ts';

/**
 * Triangle soup of a part in its own coordinates. Where BFC is certified the
 * winding is normalised to counter-clockwise seen from outside.
 */
export interface PartMesh {
  /** 9 floats per triangle. */
  positions: Float32Array;
  /** 1 if the triangle's winding is known (BFC certified chain), else 0. */
  certified: Uint8Array;
  /** Colour code per triangle (16 = main colour). */
  colors: Int32Array;
  min: [number, number, number];
  max: [number, number, number];
  triangleCount: number;
  /** Names that could not be resolved while building the mesh. */
  missing: string[];
}

interface Acc {
  pos: number[];
  cert: number[];
  col: number[];
  missing: Set<string>;
}

const meshCache = new WeakMap<Resolver, Map<string, PartMesh>>();

/** Build (and cache per resolver) the mesh for a part or primitive file. */
export function partMesh(resolver: Resolver, name: string): PartMesh {
  let cache = meshCache.get(resolver);
  if (!cache) meshCache.set(resolver, (cache = new Map()));
  const hit = cache.get(name);
  if (hit) return hit;
  const r = resolver.get(name);
  const acc: Acc = { pos: [], cert: [], col: [], missing: new Set() };
  if (r) emitFile(resolver, r.file, null, false, true, 16, acc, 0);
  else acc.missing.add(name);
  const mesh = finish(acc);
  cache.set(name, mesh);
  return mesh;
}

function emitFile(
  resolver: Resolver,
  f: LDrawFile,
  m: Mat | null,
  invert: boolean,
  parentCertified: boolean,
  color: number,
  acc: Acc,
  depth: number,
) {
  if (depth > 64) return;
  const certified = parentCertified && f.certified;
  for (const l of f.lines) {
    if (l.kind === 3 || l.kind === 4) {
      const c = l.coords;
      const col = l.color === 16 ? color : l.color;
      // reverse if the local winding is CW, and again if the chain is inverted
      const flip = (l.winding === 'CW') !== invert;
      const tri = (a: number, b: number, d: number) => {
        const idx = flip ? [a, d, b] : [a, b, d];
        for (const i of idx) {
          const p = m ? apply(m, c[i * 3], c[i * 3 + 1], c[i * 3 + 2]) : [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
          acc.pos.push(p[0], p[1], p[2]);
        }
        acc.cert.push(certified ? 1 : 0);
        acc.col.push(col);
      };
      tri(0, 1, 2);
      if (l.kind === 4) tri(0, 2, 3);
    } else if (l.kind === 1) {
      const r = resolver.get(l.file);
      if (!r) {
        acc.missing.add(l.file);
        continue;
      }
      const cm = m ? mul(m, l.matrix) : l.matrix;
      const childInvert = invert !== (det(l.matrix) < 0) !== l.invert;
      emitFile(resolver, r.file, cm, childInvert, certified, l.color === 16 ? color : l.color, acc, depth + 1);
    }
  }
}

function finish(acc: Acc): PartMesh {
  const positions = Float32Array.from(acc.pos);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (positions[i + k] < min[k]) min[k] = positions[i + k];
      if (positions[i + k] > max[k]) max[k] = positions[i + k];
    }
  }
  if (positions.length === 0) {
    min.fill(0);
    max.fill(0);
  }
  return {
    positions,
    certified: Uint8Array.from(acc.cert),
    colors: Int32Array.from(acc.col),
    min,
    max,
    triangleCount: positions.length / 9,
    missing: [...acc.missing],
  };
}

/** World-space axis-aligned bounds of a mesh under a transform. */
export function transformedBounds(mesh: PartMesh, m: Mat): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? mesh.max[0] : mesh.min[0];
    const y = i & 2 ? mesh.max[1] : mesh.min[1];
    const z = i & 4 ? mesh.max[2] : mesh.min[2];
    const p = apply(m, x, y, z);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], p[k]);
      max[k] = Math.max(max[k], p[k]);
    }
  }
  return { min, max };
}
