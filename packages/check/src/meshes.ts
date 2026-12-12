/**
 * Collision meshes: part meshes shrunk by an inset, as three.js geometries
 * with a BVH (three-mesh-bvh), cached per part.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { invert, mul, partMesh, toMatrix4Elements, type Mat, type PartMesh, type Resolver } from '@alphabrick/core';

/**
 * Move every surface inward by `inset` LDU. Vertices are welded, then moved
 * against the combination of their distinct face normals so that each
 * adjacent face plane moves by about `inset`. Winding comes from BFC where
 * certified; otherwise normals are oriented away from the part's centre.
 */
/** Distance from `origin` along `dir` to the part's own surface, or null. */
export type ThicknessProbe = (origin: [number, number, number], dir: [number, number, number]) => number | null;

export function shrinkPositions(mesh: PartMesh, inset: number, probe?: ThicknessProbe): Float32Array {
  const p = mesh.positions;
  const out = new Float32Array(p.length);
  if (inset <= 0) {
    out.set(p);
    return out;
  }
  const centre = [0, 1, 2].map((k) => (mesh.min[k] + mesh.max[k]) / 2);
  const triCount = mesh.triangleCount;
  const normals = new Float32Array(triCount * 3);
  const valid = new Uint8Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2];
    const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    if (!mesh.certified[t]) {
      const cx = (p[o] + p[o + 3] + p[o + 6]) / 3 - centre[0];
      const cy = (p[o + 1] + p[o + 4] + p[o + 7]) / 3 - centre[1];
      const cz = (p[o + 2] + p[o + 5] + p[o + 8]) / 3 - centre[2];
      if (nx * cx + ny * cy + nz * cz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    }
    normals[t * 3] = nx;
    normals[t * 3 + 1] = ny;
    normals[t * 3 + 2] = nz;
    valid[t] = 1;
  }

  // weld vertices and collect distinct normals per vertex
  const key = (i: number) => `${Math.round(p[i] * 100)},${Math.round(p[i + 1] * 100)},${Math.round(p[i + 2] * 100)}`;
  const ids = new Map<string, number>();
  const vertOf = new Int32Array(triCount * 3);
  const vnormals: number[][] = [];
  const vpos: [number, number, number][] = [];
  for (let t = 0; t < triCount; t++) {
    for (let c = 0; c < 3; c++) {
      const i = t * 9 + c * 3;
      const k = key(i);
      let id = ids.get(k);
      if (id === undefined) {
        id = vnormals.length;
        ids.set(k, id);
        vnormals.push([]);
        vpos.push([p[i], p[i + 1], p[i + 2]]);
      }
      vertOf[t * 3 + c] = id;
      if (!valid[t]) continue;
      const list = vnormals[id];
      const nx = normals[t * 3], ny = normals[t * 3 + 1], nz = normals[t * 3 + 2];
      let dup = false;
      for (let j = 0; j < list.length; j += 3) {
        if (list[j] * nx + list[j + 1] * ny + list[j + 2] * nz > 0.985) {
          dup = true;
          break;
        }
      }
      if (!dup) list.push(nx, ny, nz);
    }
  }
  const disp = new Float32Array(vnormals.length * 3);
  for (let v = 0; v < vnormals.length; v++) {
    const list = vnormals[v];
    if (!list.length) continue;
    let sx = 0, sy = 0, sz = 0;
    for (let j = 0; j < list.length; j += 3) {
      sx += list[j];
      sy += list[j + 1];
      sz += list[j + 2];
    }
    const l = Math.hypot(sx, sy, sz);
    if (l < 1e-3 * list.length) continue; // opposing faces (zero-thickness fin): leave in place
    sx /= l;
    sy /= l;
    sz /= l;
    let minDot = 1;
    for (let j = 0; j < list.length; j += 3) minDot = Math.min(minDot, list[j] * sx + list[j + 1] * sy + list[j + 2] * sz);
    let d = inset / Math.max(minDot, 0.3);
    if (probe) {
      // never move a face plane past half the wall thickness behind it: thin
      // ribs and fins would otherwise pass through themselves and end up
      // outside the part
      const o = vpos[v];
      for (let j = 0; j < list.length; j += 3) {
        const n: [number, number, number] = [list[j], list[j + 1], list[j + 2]];
        const along = n[0] * sx + n[1] * sy + n[2] * sz;
        if (along <= 1e-3) continue;
        const t = probe(o, [-n[0], -n[1], -n[2]]);
        if (t != null) d = Math.min(d, (0.45 * t) / along);
      }
    }
    disp[v * 3] = -sx * d;
    disp[v * 3 + 1] = -sy * d;
    disp[v * 3 + 2] = -sz * d;
  }
  for (let t = 0; t < triCount; t++) {
    for (let c = 0; c < 3; c++) {
      const i = t * 9 + c * 3;
      const v = vertOf[t * 3 + c];
      out[i] = p[i] + disp[v * 3];
      out[i + 1] = p[i + 1] + disp[v * 3 + 1];
      out[i + 2] = p[i + 2] + disp[v * 3 + 2];
    }
  }
  return out;
}

export interface CollisionMesh {
  part: string;
  mesh: PartMesh;
  geometry: BufferGeometry;
  bvh: MeshBVH;
}

function toGeometry(positions: Float32Array): { geometry: BufferGeometry; bvh: MeshBVH } {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  // MeshBVH needs an index; a non-indexed soup gets a trivial one
  const idx = new Uint32Array(positions.length / 3);
  for (let i = 0; i < idx.length; i++) idx[i] = i;
  geometry.setIndex(new BufferAttribute(idx, 1));
  const bvh = new MeshBVH(geometry, { targetLeafSize: 8 });
  (geometry as BufferGeometry & { boundsTree?: MeshBVH }).boundsTree = bvh;
  return { geometry, bvh };
}

/** Caches shrunk (collision) and full-size (contact) meshes per part name. */
export class MeshStore {
  private shrunk = new Map<string, CollisionMesh | null>();
  private full = new Map<string, CollisionMesh | null>();
  readonly resolver: Resolver;
  readonly inset: number;
  constructor(resolver: Resolver, inset: number) {
    this.resolver = resolver;
    this.inset = inset;
  }
  mesh(part: string): PartMesh {
    return partMesh(this.resolver, part);
  }
  collision(part: string): CollisionMesh | null {
    return this.get(this.shrunk, part, this.inset);
  }
  contact(part: string): CollisionMesh | null {
    return this.get(this.full, part, 0);
  }
  private get(cache: Map<string, CollisionMesh | null>, part: string, inset: number): CollisionMesh | null {
    if (cache.has(part)) return cache.get(part)!;
    const mesh = this.mesh(part);
    if (mesh.triangleCount === 0) {
      cache.set(part, null);
      return null;
    }
    let probe: ThicknessProbe | undefined;
    if (inset > 0) {
      const full = this.contact(part)!;
      const ray = new Ray();
      probe = (o, d) => {
        // start just inside the surface so the face itself is not hit
        ray.origin.set(o[0] + d[0] * 1e-3, o[1] + d[1] * 1e-3, o[2] + d[2] * 1e-3);
        ray.direction.set(d[0], d[1], d[2]);
        const hit = full.bvh.raycastFirst(ray, DoubleSide, 0, 4 * inset);
        return hit ? hit.distance + 1e-3 : null;
      };
    }
    const { geometry, bvh } = toGeometry(shrinkPositions(mesh, inset, probe));
    const cm = { part, mesh, geometry, bvh };
    cache.set(part, cm);
    return cm;
  }
}

/** Transform taking b's local frame into a's local frame, as a three.js Matrix4. */
export function relativeMatrix(a: Mat, b: Mat): Matrix4 {
  return new Matrix4().fromArray(toMatrix4Elements(mul(invert(a), b)));
}
