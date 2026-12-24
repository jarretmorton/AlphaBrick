/**
 * What holds up a separate model (DECISIONS J20): level faces under its own, with
 * its weight over them.
 */
import { apply, type PartInstance } from '@alphabrick/core';
import type { Bounds } from './l2.ts';
import type { MeshStore } from './meshes.ts';

/** Steepest face that still holds something up: within 30 degrees of level. */
const LEVEL = Math.cos(Math.PI / 6);
type Tri = [number, number, number][];

/** A placed part's triangles that face down (`dir` 1) or up (`dir` -1), in world LDU; -Y is up. */
function levelFaces(store: MeshStore, p: PartInstance, dir: 1 | -1): Tri[] {
  const cm = store.contact(p.part);
  if (!cm) return [];
  const a = cm.geometry.getAttribute('position').array;
  const out: Tri[] = [];
  for (let o = 0; o < a.length; o += 9) {
    const t = [0, 3, 6].map((k) => apply(p.matrix, a[o + k], a[o + k + 1], a[o + k + 2])) as unknown as Tri;
    const u = [0, 1, 2].map((k) => t[1][k] - t[0][k]);
    const v = [0, 1, 2].map((k) => t[2][k] - t[0][k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l > 1e-9 && (n[1] / l) * dir >= LEVEL) out.push(t);
  }
  return out;
}

/** A triangle's extent: min x, max x, min z, max z, min y, max y. */
function box(t: Tri): number[] {
  return [0, 2, 1].flatMap((k) => [Math.min(t[0][k], t[1][k], t[2][k]), Math.max(t[0][k], t[1][k], t[2][k])]);
}

/** Height (y) of a triangle's plane at x, z. */
function planeY(t: Tri, x: number, z: number): number {
  const [a, b, c] = t;
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
  const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
  return u * a[1] + v * b[1] + (1 - u - v) * c[1];
}

/** The part of triangle `a` above or below triangle `b`, seen from above: its corners as x, z. */
function overlapXZ(a: Tri, b: Tri): [number, number][] {
  let poly = a.map((v) => [v[0], v[2]] as [number, number]);
  const area = (b[1][0] - b[0][0]) * (b[2][2] - b[0][2]) - (b[2][0] - b[0][0]) * (b[1][2] - b[0][2]);
  const s = Math.sign(area);
  for (let k = 0; k < 3 && poly.length; k++) {
    const p = b[k];
    const q = b[(k + 1) % 3];
    const side = (v: [number, number]) => s * ((q[0] - p[0]) * (v[1] - p[2]) - (q[2] - p[2]) * (v[0] - p[0]));
    const next: [number, number][] = [];
    poly.forEach((v, i) => {
      const w = poly[(i + 1) % poly.length];
      const dv = side(v);
      const dw = side(w);
      if (dv >= 0) next.push(v);
      if (dv * dw < 0) next.push([v[0] + ((w[0] - v[0]) * dv) / (dv - dw), v[1] + ((w[1] - v[1]) * dv) / (dv - dw)]);
    });
    poly = next;
  }
  return poly;
}

/** How far a point is inside the convex hull of points (negative: outside), or -Infinity without an area. */
function insideHull(points: [number, number][], c: [number, number]): number {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(pts), ...half(pts.reverse())];
  if (hull.length < 3) return -Infinity;
  return Math.min(
    ...hull.map((p, i) => {
      const q = hull[(i + 1) % hull.length];
      return cross(p, q, c) / Math.hypot(q[0] - p[0], q[1] - p[1]);
    }),
  );
}

/**
 * Would a group stay put under gravity on the parts below it: level faces of
 * other parts within `gap` under its own (or up to `clash` into them), and its
 * centre of mass over the area they span? Returns how far inside that area the
 * centre lies, in LDU: negative when the group would tip, -Infinity when nothing
 * is below it. Touching from the side, or clashing, holds nothing up.
 */
export function support(comp: number[], parts: PartInstance[], store: MeshStore, bounds: Bounds[], gap: number, clash: number): number {
  const inGroup = new Set(comp);
  const points: [number, number][] = [];
  const mass = [0, 0, 0];
  for (const i of comp) {
    const a = bounds[i];
    // brick parts are thin shells, so mass goes with surface area
    const shell = store.contact(parts[i].part)?.geometry.getAttribute('position').array ?? [];
    for (let o = 0; o < shell.length; o += 9) {
      const [p, q, r] = [0, 3, 6].map((k) => apply(parts[i].matrix, shell[o + k], shell[o + k + 1], shell[o + k + 2]));
      const u = [0, 1, 2].map((k) => q[k] - p[k]);
      const w = [0, 1, 2].map((k) => r[k] - p[k]);
      const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
      mass[0] += (area * (p[0] + q[0] + r[0])) / 3;
      mass[1] += (area * (p[2] + q[2] + r[2])) / 3;
      mass[2] += area;
    }
    let down: Tri[] | undefined;
    for (let j = 0; j < parts.length; j++) {
      const b = bounds[j];
      if (inGroup.has(j) || [0, 1, 2].some((k) => a.min[k] - gap > b.max[k] || b.min[k] - gap > a.max[k])) continue;
      down ??= levelFaces(store, parts[i], 1);
      const up = levelFaces(store, parts[j], -1).map((t) => ({ t, b: box(t) }));
      for (const d of down) {
        const e = box(d);
        for (const u of up) {
          if (e[0] >= u.b[1] || u.b[0] >= e[1] || e[2] >= u.b[3] || u.b[2] >= e[3] || u.b[4] - e[5] > gap || e[4] - u.b[5] > clash) continue;
          for (const [x, z] of overlapXZ(d, u.t)) {
            const g = planeY(u.t, x, z) - planeY(d, x, z);
            if (g <= gap && g >= -clash) points.push([x, z]);
          }
        }
      }
    }
  }
  return insideHull(points, [mass[0] / mass[2], mass[1] / mass[2]]);
}
