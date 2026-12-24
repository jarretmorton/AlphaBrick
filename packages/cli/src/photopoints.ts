/**
 * Camera and sizes from corners picked by hand in a photo. Each corner has
 * its pixel and its place in the model; a coordinate may use a named unknown
 * (a wall's distance from the middle, the seat's height), solved together
 * with the camera. This is what tells one construction from another when the
 * outline alone cannot: the numbers come out before any part is chosen.
 */
import { cameraView } from './raster.ts';
import type { Camera } from './photofit.ts';

const deg = Math.PI / 180;

/** constant + sum of factor x unknown. */
interface Expr {
  c: number;
  k: Record<string, number>;
}
export interface PhotoPoint {
  px: [number, number];
  at: [Expr, Expr, Expr];
  label: string;
}
export interface PointsFile {
  /** First guess of each unknown. */
  unknowns: Record<string, number>;
  points: PhotoPoint[];
  photo?: string;
}

/** "-20", "seat-16", "-w-8", "2*h+4" */
export function parseExpr(s: string): Expr {
  const e: Expr = { c: 0, k: {} };
  const re = /([+-]?)(?:(\d+(?:\.\d+)?|\.\d+)(?:\*([a-z]\w*))?|([a-z]\w*))/iy;
  let end = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (end && !m[1]) break;
    const f = (m[1] === '-' ? -1 : 1) * (m[2] ? Number(m[2]) : 1);
    const name = m[3] ?? m[4];
    if (name) e.k[name] = (e.k[name] ?? 0) + f;
    else e.c += f;
    end = re.lastIndex;
  }
  if (!s || end !== s.length) throw new Error(`"${s}" is not a coordinate: use a number, an unknown, or a sum such as seat-16`);
  return e;
}

export function parsePoints(text: string): PointsFile {
  const out: PointsFile = { unknowns: {}, points: [] };
  text.split(/\r?\n/).forEach((raw, i) => {
    const photo = raw.match(/^\s*#.*?refs\/(.+?\.(?:jpe?g|png))/i);
    if (photo && !out.photo) out.photo = `refs/${photo[1]}`;
    const line = raw.replace(/#.*/, '').trim();
    if (!line) return;
    try {
      const guess = line.match(/^([a-z]\w*)\s*=\s*(-?[\d.]+)$/i);
      if (guess) {
        out.unknowns[guess[1]] = Number(guess[2]);
        return;
      }
      const w = line.split(/\s+/);
      const px = w.slice(0, 2).map(Number);
      if (w.length < 5 || px.some((v) => !Number.isFinite(v))) throw new Error('want "px py  x y z  label", or "name = first guess"');
      out.points.push({ px: px as [number, number], at: w.slice(2, 5).map(parseExpr) as PhotoPoint['at'], label: w.slice(5).join(' ') });
    } catch (e) {
      throw new Error(`points line ${i + 1}: ${e instanceof Error ? e.message : e}`);
    }
  });
  const missing = [...new Set(out.points.flatMap((p) => p.at.flatMap((e) => Object.keys(e.k))))].filter((k) => !(k in out.unknowns));
  if (missing.length) throw new Error(`no first guess for ${missing.join(', ')}: add a line such as "${missing[0]} = 20"`);
  return out;
}

/** Pixel of a model point at a camera, in a w x h photo. */
export function projectPoint(cam: Camera, [w, h]: [number, number], p: number[]): [number, number] {
  const { rot: [rx, ry, rz] } = cameraView(cam.join(','));
  const f = h / 2 / Math.tan((cam[3] * deg) / 2);
  const q = p.map((v, i) => v - cam[5 + i]);
  const dot = (r: number[]) => r[0] * q[0] + r[1] * q[1] + r[2] * q[2];
  const d = cam[4] - dot(rz);
  return [w / 2 + (f * dot(rx)) / d, h / 2 + (f * dot(ry)) / d];
}

/** Where the line of sight through a pixel meets the plane x, y or z = value. */
export function pointOnPlane(cam: Camera, [w, h]: [number, number], px: [number, number], axis: 0 | 1 | 2, value: number): [number, number, number] {
  const { rot: [rx, ry, rz] } = cameraView(cam.join(','));
  const f = h / 2 / Math.tan((cam[3] * deg) / 2);
  const a = (px[0] - w / 2) / f, b = (px[1] - h / 2) / f;
  const eye = [0, 1, 2].map((i) => cam[5 + i] + rz[i] * cam[4]);
  const dir = [0, 1, 2].map((i) => a * rx[i] + b * ry[i] - rz[i]);
  if (Math.abs(dir[axis]) < 0.02) throw new Error(`the camera looks along the plane ${'xyz'[axis]} = ${value}: pick another plane`);
  const t = (value - eye[axis]) / dir[axis];
  return eye.map((v, i) => v + t * dir[i]) as [number, number, number];
}

/** The same view with yaw and roll within half a turn and pitch within a quarter. */
export function upright(cam: Camera): void {
  const wrap = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
  cam[1] = wrap(cam[1]);
  if (Math.abs(cam[1]) > 90) {
    cam[1] = wrap(180 - cam[1]);
    cam[0] += 180;
    cam[2] += 180;
  }
  cam[0] = wrap(cam[0]);
  cam[2] = wrap(cam[2]);
}

export interface PointsFit {
  camera: Camera;
  unknowns: { name: string; value: number; /** About one standard deviation, from how well the points agree. */ give: number }[];
  /** Px between each point and where the solution puts it. */
  misses: number[];
  rms: number;
}

/** Misses beyond this many px count less and less, so one bad pick does not bend the rest. */
const SOFT = 3;

export function fitPoints(file: PointsFile, size: [number, number]): PointsFit {
  const { points } = file;
  const names = Object.keys(file.unknowns).filter((n) => points.some((p) => p.at.some((e) => n in e.k)));
  const nv = 7 + names.length;
  const need = Math.ceil(nv / 2) + 1;
  if (points.length < need) throw new Error(`${points.length} points are too few for a camera and ${names.length} unknown${names.length === 1 ? '' : 's'}: pick at least ${need}`);
  const guess = names.map((n) => file.unknowns[n]);
  const place = (u: number[]) => points.map((p) => p.at.map((e) => e.c + names.reduce((s, n, i) => s + (e.k[n] ?? 0) * u[i], 0)));
  const first = place(guess);
  const mean = (rows: number[][], k: number) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  const mid = [0, 1, 2].map((k) => mean(first, k)), midPx = [0, 1].map((k) => mean(points.map((p) => p.px), k));
  const spread = (rows: number[][], c: number[]) => Math.sqrt(rows.reduce((s, r) => s + r.reduce((t, v, k) => t + (v - c[k]) ** 2, 0), 0) / rows.length);
  const flat = [0, 1, 2].some((k) => first.every((p) => Math.abs(p[k] - first[0][k]) < 1));
  if (flat) throw new Error('all the points lie in one plane: add some off it');

  // yaw, pitch, roll, log(px per LDU), log fov, where the middle lands (px), then the unknowns
  const camera = (v: number[]): Camera => {
    const fov = Math.min(90, Math.max(5, Math.exp(v[4])));
    const f = size[1] / 2 / Math.tan((fov * deg) / 2);
    const k = Math.exp(v[3]);
    const { rot: [rx, ry] } = cameraView([v[0], v[1], v[2], fov, 1, 0, 0, 0].join(','));
    const du = (v[5] - size[0] / 2) / k, dv = (v[6] - size[1] / 2) / k;
    return [v[0], v[1], v[2], fov, f / k, ...(mid.map((c, i) => c - rx[i] * du - ry[i] * dv) as [number, number, number])];
  };
  const residuals = (v: number[]) => {
    // a step this wild is refused (its loss is infinite)
    if (!v.every(Number.isFinite) || Math.abs(v[3]) > 12 || Math.abs(v[4]) > 12) return points.flatMap(() => [NaN, NaN]);
    const cam = camera(v);
    return place(v.slice(7)).flatMap((p, i) => {
      const q = projectPoint(cam, size, p);
      return [q[0] - points[i].px[0], q[1] - points[i].px[1]];
    });
  };
  const steps = [0.01, 0.01, 0.01, 1e-4, 1e-3, 0.01, 0.01, ...names.map(() => 0.01)];
  // a whisper of a prior keeps what the points cannot tell where it was
  const prior = [0, 0, 0, 0, 0.05, 0, 0, ...names.map(() => 0.01)];
  const x0 = [0, 0, 0, 0, Math.log(20), 0, 0, ...guess];
  const loss = (r: number[], v: number[]) => {
    let s = v.reduce((t, x, i) => t + (prior[i] * (x - x0[i])) ** 2, 0);
    for (let i = 0; i < r.length; i += 2) s += 2 * SOFT ** 2 * (Math.sqrt(1 + (r[i] ** 2 + r[i + 1] ** 2) / SOFT ** 2) - 1);
    return Number.isFinite(s) ? s : Infinity;
  };
  /** Levenberg-Marquardt; also returns the last normal matrix, for the give. */
  const solve = (start: number[], rounds: number) => {
    let v = start, r = residuals(v), c = loss(r, v), damp = 1e-2;
    let N: number[][] = [];
    for (let it = 0; it < rounds; it++) {
      const J = steps.map((h, j) => residuals(v.map((x, i) => (i === j ? x + h : x))).map((q, i) => (q - r[i]) / h));
      const wt = r.map((_, i) => 1 / Math.sqrt(1 + (r[i - (i % 2)] ** 2 + r[i - (i % 2) + 1] ** 2) / SOFT ** 2));
      N = J.map((a, i) => J.map((b, j) => a.reduce((s, x, k) => s + x * b[k] * wt[k], 0) + (i === j ? prior[i] ** 2 : 0)));
      const g = J.map((a, i) => a.reduce((s, x, k) => s + x * r[k] * wt[k], 0) + prior[i] ** 2 * (v[i] - x0[i]));
      let better = false;
      for (let tries = 0; tries < 8 && !better; tries++) {
        const d = linear(N.map((row, i) => row.map((x, j) => (i === j ? x * (1 + damp) + 1e-9 : x))), g);
        const next = v.map((x, i) => x - (d[i] ?? 0));
        const nr = residuals(next), nc = loss(nr, next);
        if (nc < c) {
          better = true;
          const done = c - nc < 1e-7 * c;
          [v, r, c] = [next, nr, nc];
          damp = Math.max(damp / 5, 1e-9);
          if (done) return { v, c, N };
        } else damp *= 6;
      }
      if (!better) break;
    }
    return { v, c, N };
  };
  const scale = Math.log(spread(points.map((p) => p.px), midPx) / Math.max(spread(first, mid), 1e-6) * 1.2);
  const starts = [];
  for (const pitch of [-25, 10, 35, 65]) for (let yaw = -180; yaw < 180; yaw += 30) starts.push(solve([yaw, pitch, 0, scale, Math.log(20), ...midPx, ...guess], 25));
  starts.sort((a, b) => a.c - b.c);
  const ends = starts.slice(0, 5).flatMap((s) => [4, 12, 30, 55].map((fov) => solve(s.v.map((x, i) => (i === 4 ? Math.log(fov) : x)), 80)));
  const best = ends.sort((a, b) => a.c - b.c)[0];
  const cam = camera(best.v);
  upright(cam);
  const r = residuals(best.v);
  const misses = points.map((_, i) => Math.hypot(r[2 * i], r[2 * i + 1]));
  const rms = Math.sqrt(misses.reduce((s, m) => s + m * m, 0) / misses.length);
  // nobody picks better than about a pixel
  const sigma = Math.max(1, Math.sqrt(misses.reduce((s, m) => s + m * m, 0) / Math.max(2 * points.length - nv, 1)));
  const give = (j: number) => sigma * Math.sqrt(Math.max(linear(best.N.map((row, i) => row.map((x, k) => (i === k ? x + 1e-9 : x))), steps.map((_, i) => (i === j ? 1 : 0)))[j], 0));
  return { camera: cam, unknowns: names.map((name, i) => ({ name, value: best.v[7 + i], give: give(7 + i) })), misses, rms };
}

/** Solves A x = b (Gauss, partial pivoting). */
function linear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    if (!M[i][i]) continue;
    for (let j = i + 1; j < n; j++) {
      const f = M[j][i] / M[i][i];
      for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) if (M[i][i]) x[i] = (M[i][n] - x.reduce((s, v, k) => (k > i ? s + M[i][k] * v : s), 0)) / M[i][i];
  return x;
}
