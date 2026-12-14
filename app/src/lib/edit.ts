/**
 * Rotating and connecting a placed part. Pure maths on LDraw transforms
 * (core's Mat: [x y z a b c d e f g h i], world = R * local + t, -Y up).
 *
 * A part's line holds its matrix in its own model file's coordinates; the
 * view works in world coordinates. With P the parent transform (the
 * submodel placement, identity for the main model), world W = P ∘ L, so a
 * world-space change T gives the new line matrix L' = P⁻¹ ∘ T ∘ W.
 */
import { apply, invert, mul, type Mat, type Vec3 } from '@alphabrick/core';

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A pure rotation (3x3, row-major) as a Mat. */
export function rotMat(r: number[]): Mat {
  return Float64Array.of(0, 0, 0, ...r);
}
export const translation = (v: Vec3): Mat => Float64Array.of(v[0], v[1], v[2], 1, 0, 0, 0, 1, 0, 0, 0, 1);

/** Rotation by `angle` (radians) about unit axis u (Rodrigues). */
export function axisAngle(u: Vec3, angle: number): number[] {
  const [x, y, z] = norm(u);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

/** Smallest rotation taking unit vector a to unit vector b. */
export function rotationBetween(a: Vec3, b: Vec3): number[] {
  const c = dot(a, b);
  if (c > 1 - 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-9) {
    // half turn about a world axis perpendicular to a (keeps matrices tidy)
    const p: Vec3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    return axisAngle(norm(sub(p, scale(a, dot(p, a)))), Math.PI);
  }
  return axisAngle(cross(a, b), Math.acos(Math.max(-1, Math.min(1, c))));
}

/** Rotation entries within 1e-9 of 0 or ±1 become exact; translations keep 4 decimals. */
export function tidy(m: Mat): Mat {
  const r = Float64Array.from(m);
  for (let i = 0; i < 12; i++) {
    if (i < 3) r[i] = Math.round(r[i] * 1e4) / 1e4;
    else for (const v of [0, 1, -1]) if (Math.abs(r[i] - v) < 1e-9) r[i] = v;
    if (Object.is(r[i], -0)) r[i] = 0;
  }
  return r;
}

/** Number as written in an LDraw line: up to 6 decimals, no trailing zeros. */
export function fmt(v: number): string {
  const s = (Math.round(v * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

/** The 12 numbers of a type 1 line (x y z a b c d e f g h i). */
export function matrixText(m: Mat): string {
  return Array.from(m, fmt).join(' ');
}

/** Parent transform of a placed part: P = W ∘ L⁻¹. */
export function parentOf(world: Mat, local: Mat): Mat {
  return mul(world, invert(local));
}

/** New line matrix after a world-space change T. */
export function localAfter(world: Mat, local: Mat, t: Mat): Mat {
  return tidy(mul(invert(parentOf(world, local)), mul(t, world)));
}

export type RotateAxis = 'x' | 'y' | 'z';
export const ROTATE_AXES: Record<RotateAxis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Rotation by `angle` (radians) about a model axis through point c (model coordinates). */
export function rotationAbout(c: Vec3, axis: RotateAxis, angle: number): Mat {
  const r = rotMat(axisAngle(ROTATE_AXES[axis], angle));
  return mul(translation(c), mul(r, translation(scale(c, -1))));
}

/**
 * Rotate a part a quarter (quarters = ±1, ±2) about a model axis through its
 * centre (`centre` in the part's own coordinates, e.g. its bounding-box
 * middle). Returns the new line matrix.
 */
export function rotate(world: Mat, local: Mat, centre: Vec3, axis: RotateAxis, quarters: number): Mat {
  return rotateAbout(world, local, apply(world, ...centre), axis, (quarters * Math.PI) / 2);
}

/** Rotate a part by `angle` radians about a model axis through `pivot` (model coordinates). Returns the new line matrix. */
export function rotateAbout(world: Mat, local: Mat, pivot: Vec3, axis: RotateAxis, angle: number): Mat {
  return localAfter(world, local, rotationAbout(pivot, axis, angle));
}

/** A step in degrees as typed: a number above 0 and at most 360, or null. */
export function parseStep(text: string): number | null {
  const v = Number(text.trim().replace(/°$/, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 && v <= 360 ? v : null;
}

/**
 * Points on the path `start` (model coordinates) takes as rotate() turns it
 * about `axis` through c, from 0 to `angle` radians: the same rotation, so a
 * drawn arc points the way the part will go.
 */
export function rotationArc(c: Vec3, axis: RotateAxis, start: Vec3, angle: number, n = 24): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i <= n; i++) out.push(apply(rotationAbout(c, axis, (angle * i) / n), ...start));
  return out;
}

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** World axis-aligned box of a part's local box under a transform. */
export function worldBox(m: Mat, b: Box): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const p = apply(m, k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]);
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p[i]);
      max[i] = Math.max(max[i], p[i]);
    }
  }
  return { min, max };
}

/** Point in a part's own coordinates at the middle of its box. */
export function boxCentre(b: Box): Vec3 {
  return scale(add(b.min, b.max), 0.5);
}

