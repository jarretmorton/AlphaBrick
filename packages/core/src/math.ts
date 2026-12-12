/**
 * Affine transforms in LDraw order: [x, y, z, a, b, c, d, e, f, g, h, i]
 * where world = (a b c; d e f; g h i) * local + (x y z).
 */
export type Mat = Float64Array; // length 12
export type Vec3 = [number, number, number];

export function identity(): Mat {
  return Float64Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
}

export function matFromLDraw(n: number[]): Mat {
  return Float64Array.from(n.slice(0, 12));
}

/** a ∘ b : apply b first, then a. */
export function mul(a: Mat, b: Mat): Mat {
  const r = new Float64Array(12);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      r[3 + row * 3 + col] =
        a[3 + row * 3] * b[3 + col] + a[3 + row * 3 + 1] * b[6 + col] + a[3 + row * 3 + 2] * b[9 + col];
    }
    r[row] = a[3 + row * 3] * b[0] + a[3 + row * 3 + 1] * b[1] + a[3 + row * 3 + 2] * b[2] + a[row];
  }
  return r;
}

export function apply(m: Mat, x: number, y: number, z: number): Vec3 {
  return [
    m[3] * x + m[4] * y + m[5] * z + m[0],
    m[6] * x + m[7] * y + m[8] * z + m[1],
    m[9] * x + m[10] * y + m[11] * z + m[2],
  ];
}

export function applyDir(m: Mat, x: number, y: number, z: number): Vec3 {
  return [m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z, m[9] * x + m[10] * y + m[11] * z];
}

export function det(m: Mat): number {
  return (
    m[3] * (m[7] * m[11] - m[8] * m[10]) -
    m[4] * (m[6] * m[11] - m[8] * m[9]) +
    m[5] * (m[6] * m[10] - m[7] * m[9])
  );
}

/** Inverse of a rigid or general affine transform. */
export function invert(m: Mat): Mat {
  const d = det(m);
  if (Math.abs(d) < 1e-12) throw new Error('singular matrix');
  const [a, b, c, e, f, g, h, i, j] = [m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]];
  const r = new Float64Array(12);
  r[3] = (f * j - g * i) / d;
  r[4] = (c * i - b * j) / d;
  r[5] = (b * g - c * f) / d;
  r[6] = (g * h - e * j) / d;
  r[7] = (a * j - c * h) / d;
  r[8] = (c * e - a * g) / d;
  r[9] = (e * i - f * h) / d;
  r[10] = (b * h - a * i) / d;
  r[11] = (a * f - b * e) / d;
  const t = applyDir(r, m[0], m[1], m[2]);
  r[0] = -t[0];
  r[1] = -t[1];
  r[2] = -t[2];
  return r;
}

/** Largest deviation of the 3x3 part from a proper rotation (orthonormal, det +1). */
export function rotationError(m: Mat): { orthoError: number; det: number } {
  let err = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      // column dot products: M^T M = I
      const dot = m[3 + i] * m[3 + j] + m[6 + i] * m[6 + j] + m[9 + i] * m[9 + j];
      err = Math.max(err, Math.abs(dot - (i === j ? 1 : 0)));
    }
  }
  return { orthoError: err, det: det(m) };
}

/** Convert to a column-major 4x4 (three.js Matrix4.elements order). */
export function toMatrix4Elements(m: Mat): number[] {
  return [m[3], m[6], m[9], 0, m[4], m[7], m[10], 0, m[5], m[8], m[11], 0, m[0], m[1], m[2], 1];
}

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};

/** Nearest proper rotation (polar decomposition by iteration), keeping the translation. */
export function orthonormalize(m: Mat): Mat {
  let r = Float64Array.from(m);
  for (let k = 0; k < 20; k++) {
    // R <- (R + R^-T) / 2
    const inv = invert(r);
    const next = Float64Array.from(r);
    let delta = 0;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const v = (r[3 + i * 3 + j] + inv[3 + j * 3 + i]) / 2;
        delta = Math.max(delta, Math.abs(v - r[3 + i * 3 + j]));
        next[3 + i * 3 + j] = v;
      }
    r = next;
    if (delta < 1e-12) break;
  }
  return r;
}
