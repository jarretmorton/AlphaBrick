/**
 * Collision meshes: part meshes shrunk by an inset, as three.js geometries
 * with a BVH (three-mesh-bvh), cached per part.
 */
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { invert, mul, partMesh, toMatrix4Elements, type Mat, type PartMesh, type Resolver } from '@alphabrick/core';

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

/**
 * Shrink each triangle on its own: move it inward along its outward normal by
 * `inset`, then pull its edges in by `inset` within its plane (scaling about
 * the incentre). Triangles narrower than 2 x inset are dropped. Unlike moving
 * welded vertices, this cannot push a long face that meets others at a
 * T-junction the wrong way (2412b's grille bar into the stud below it).
 */
export function shrinkTriangles(mesh: PartMesh, inset: number): Float32Array {
  const p = mesh.positions;
  if (inset <= 0) return Float32Array.from(p);
  const centre = [0, 1, 2].map((k) => (mesh.min[k] + mesh.max[k]) / 2);
  const out = new Float32Array(p.length);
  let w = 0;
  for (let t = 0; t < mesh.triangleCount; t++) {
    const o = t * 9;
    const ax = p[o], ay = p[o + 1], az = p[o + 2];
    const bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const cx = p[o + 6], cy = p[o + 7], cz = p[o + 8];
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const area2 = Math.hypot(nx, ny, nz);
    if (area2 < 1e-9) continue;
    nx /= area2;
    ny /= area2;
    nz /= area2;
    let flip = false;
    if (!mesh.certified[t]) {
      // unknown winding: assume the normal points away from the part's centre
      const dx = (ax + bx + cx) / 3 - centre[0], dy = (ay + by + cy) / 3 - centre[1], dz = (az + bz + cz) / 3 - centre[2];
      if (nx * dx + ny * dy + nz * dz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
        flip = true;
      }
    }
    const la = Math.hypot(bx - cx, by - cy, bz - cz), lb = Math.hypot(ax - cx, ay - cy, az - cz), lc = Math.hypot(ax - bx, ay - by, az - bz);
    const per = la + lb + lc;
    const r = area2 / per; // inradius = area / semiperimeter = (area2 / 2) / (per / 2)
    if (r <= inset) continue;
    const ix = (la * ax + lb * bx + lc * cx) / per, iy = (la * ay + lb * by + lc * cy) / per, iz = (la * az + lb * bz + lc * cz) / per;
    const k = (r - inset) / r;
    // write counter-clockwise about the outward normal, so L2 can tell facing
    for (const v of flip ? [0, 2, 1] : [0, 1, 2]) {
      const vx = p[o + v * 3], vy = p[o + v * 3 + 1], vz = p[o + v * 3 + 2];
      out[w++] = ix + (vx - ix) * k - nx * inset;
      out[w++] = iy + (vy - iy) * k - ny * inset;
      out[w++] = iz + (vz - iz) * k - nz * inset;
    }
  }
  return out.slice(0, w);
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
    const positions = shrinkTriangles(mesh, inset);
    const { geometry, bvh } = toGeometry(positions);
    const cm = { part, mesh, geometry, bvh };
    cache.set(part, cm);
    return cm;
  }
}

/** Transform taking b's local frame into a's local frame, as a three.js Matrix4. */
export function relativeMatrix(a: Mat, b: Mat): Matrix4 {
  return new Matrix4().fromArray(toMatrix4Elements(mul(invert(a), b)));
}
