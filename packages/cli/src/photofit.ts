/**
 * Fits the --camera view of a model to a photo, and scores a camera against
 * the photo (DECISIONS J11b, J11c). Ported from tests/photo/prototype.
 *
 * Distances are in px with the photo scaled so its long side is 1000 px, so
 * scores compare between photos of different sizes.
 */
import { apply, partMesh, type ColorDef, type PartInstance, type Resolver } from '@alphabrick/core';
import { fitSize, resize, type Image } from './image.ts';
import { colorClasses, hexRgb, labelPhoto, OTHER, type ColorClass } from './photomask.ts';
import { cameraView, type View } from './raster.ts';

const deg = Math.PI / 180;
/** yaw, pitch, roll, fov, dist, tx, ty, tz: the --camera spec. */
export type Camera = [number, number, number, number, number, number, number, number];
export const parseCamera = (spec: string): Camera => {
  cameraView(spec); // throws on a bad spec
  return spec.split(',').map(Number) as Camera;
};
export const cameraSpec = (c: Camera) => c.map((v) => String(+v.toFixed(2))).join(',');

// ---- the model as triangles -------------------------------------------------

export interface Soup {
  count: number;
  /** Corner points, 3 numbers each, LDU. */
  verts: Float32Array;
  /** 3 corner points a triangle. */
  index: Uint32Array;
  /** Color class of each triangle. */
  cls: Uint8Array;
  /** Part id of each triangle. */
  part: Int32Array;
  /** 1 for triangles of a trusted part (--trust). */
  ruler: Uint8Array;
  classes: ColorClass[];
  center: [number, number, number];
  radius: number;
  /** Most of the view each class ever covers (0-1), from visibleSoup. */
  share?: number[];
}

/**
 * A printed color under this much of the model's surface counts as its part's
 * own color. As a class of its own it would claim photo pixels it cannot be:
 * the black of a face print took a whole dark blue shirt.
 */
const PRINT_SHARE = 0.01;

export function modelSoup(parts: PartInstance[], resolver: Resolver, colors: Map<number, ColorDef>, rulers: Set<number> = new Set()): Soup {
  const verts: number[] = [], index: number[] = [], code: number[] = [], ruler: number[] = [];
  const area = new Map<number, number>();
  const areas: number[] = [];
  const part: number[] = [];
  const own: number[] = []; // each triangle's part color
  const known = new Map<string, number>(); // triangles share corners: each is projected once
  for (const p of parts) {
    const mesh = partMesh(resolver, p.part);
    for (let t = 0; t < mesh.triangleCount; t++) {
      const c = mesh.colors[t] === 16 ? p.color : mesh.colors[t];
      if (c === 24) continue;
      const v: number[] = [];
      for (let k = 0; k < 3; k++) v.push(...apply(p.matrix, mesh.positions[t * 9 + k * 3], mesh.positions[t * 9 + k * 3 + 1], mesh.positions[t * 9 + k * 3 + 2]));
      const ux = v[3] - v[0], uy = v[4] - v[1], uz = v[5] - v[2], wx = v[6] - v[0], wy = v[7] - v[1], wz = v[8] - v[2];
      const a = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
      if (a < 1e-6) continue;
      for (let k = 0; k < 9; k += 3) {
        const key = `${v[k].toFixed(2)},${v[k + 1].toFixed(2)},${v[k + 2].toFixed(2)}`;
        let i = known.get(key);
        if (i == null) {
          known.set(key, (i = verts.length / 3));
          verts.push(v[k], v[k + 1], v[k + 2]);
        }
        index.push(i);
      }
      code.push(c);
      own.push(p.color);
      part.push(p.id);
      ruler.push(rulers.has(p.id) ? 1 : 0);
      areas.push(a);
      area.set(c, (area.get(c) ?? 0) + a);
    }
  }
  const least = PRINT_SHARE * areas.reduce((s, a) => s + a, 0);
  const small = new Set([...area].filter(([, a]) => a < least).map(([c]) => c));
  code.forEach((c, t) => {
    if (c === own[t] || !small.has(c)) return;
    code[t] = own[t];
    area.set(own[t], (area.get(own[t]) ?? 0) + areas[t]);
    area.set(c, area.get(c)! - areas[t]);
  });
  const classes = colorClasses(
    [...area].filter(([c]) => code.includes(c)).sort((a, b) => b[1] - a[1]).map(([c]) => {
      const def = colors.get(c);
      return { code: c, name: def?.name.replace(/_/g, ' ') ?? `color ${c}`, rgb: c >= 0x2000000 ? [(c >> 16) & 255, (c >> 8) & 255, c & 255] : def ? hexRgb(def.value) : [160, 160, 160] };
    }),
  );
  const of = new Map<number, number>();
  classes.forEach((c, i) => c.codes.forEach((k) => of.set(k, i)));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < verts.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], verts[i]);
    hi[i % 3] = Math.max(hi[i % 3], verts[i]);
  }
  return {
    count: code.length,
    verts: Float32Array.from(verts),
    index: Uint32Array.from(index),
    cls: Uint8Array.from(code, (c) => of.get(c) ?? 0),
    part: Int32Array.from(part),
    ruler: Uint8Array.from(ruler),
    classes,
    center: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as [number, number, number],
    radius: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2,
  };
}

/** Drops triangles no camera sees at a size (inside parts, or smaller than a pixel), so each trial render is quicker. */
export function visibleSoup(s: Soup, side = 420): Soup {
  const seen = new Uint8Array(s.count);
  const f = frame(side, side);
  const share = s.classes.map(() => 0);
  for (const pitch of [-60, -20, 10, 35, 60, 89])
    for (let yaw = 0; yaw < 360; yaw += pitch === 89 ? 180 : 45) {
      drawModel(s, fromPose(s, [yaw, pitch, 0, Math.log(20), 0, 0, Math.log(0.45 / s.radius)]), f);
      const n = s.classes.map(() => 0);
      let all = 0;
      for (const t of f.tri)
        if (t >= 0) {
          seen[t] = 1;
          n[s.cls[t]]++;
          all++;
        }
      n.forEach((v, k) => (share[k] = Math.max(share[k], v / Math.max(all, 1))));
    }
  const keep: number[] = [];
  for (let t = 0; t < s.count; t++) if (seen[t]) keep.push(t);
  const verts: number[] = [], moved = new Map<number, number>();
  const index = keep.flatMap((t) =>
    [0, 1, 2].map((k) => {
      const v = s.index[t * 3 + k];
      if (!moved.has(v)) {
        moved.set(v, verts.length / 3);
        verts.push(s.verts[v * 3], s.verts[v * 3 + 1], s.verts[v * 3 + 2]);
      }
      return moved.get(v)!;
    }),
  );
  return { ...s, share: s.share ?? share, count: keep.length, verts: Float32Array.from(verts), index: Uint32Array.from(index), cls: Uint8Array.from(keep, (t) => s.cls[t]), part: Int32Array.from(keep, (t) => s.part[t]), ruler: Uint8Array.from(keep, (t) => s.ruler[t]) };
}

// ---- drawing it: which triangle each pixel shows ------------------------------

interface Frame {
  w: number;
  h: number;
  /** Triangle at each pixel, -1 for none. */
  tri: Int32Array;
  /** 1 / distance from the camera. */
  z: Float32Array;
  /** Camera-space plane of each drawn triangle: unit normal towards the camera, and offset. */
  plane: Float32Array;
  /** Per corner point: camera x, y, distance, then pixel x, y and 1 / distance. */
  pts: Float64Array;
  focal: number;
}
const frame = (w: number, h: number): Frame => ({ w, h, tri: new Int32Array(w * h), z: new Float32Array(w * h), plane: new Float32Array(0), pts: new Float64Array(0), focal: 1 });

function drawModel(s: Soup, cam: Camera, f: Frame): void {
  const { w, h, tri, z } = f;
  const { rot: [rx, ry, rz], persp } = cameraView(cam.join(',')) as Required<View>;
  const focal = (f.focal = h / 2 / Math.tan((persp.fov * deg) / 2));
  const [tx, ty, tz] = persp.target;
  if (f.plane.length < s.count * 4) f.plane = new Float32Array(s.count * 4);
  const plane = f.plane;
  tri.fill(-1);
  z.fill(0);
  const nv = s.verts.length / 3;
  if (f.pts.length < nv * 6) f.pts = new Float64Array(nv * 6);
  const c = f.pts, p = s.verts;
  for (let i = 0; i < nv; i++) {
    const x = p[i * 3] - tx, y = p[i * 3 + 1] - ty, zz = p[i * 3 + 2] - tz, o = i * 6;
    const cx = rx[0] * x + rx[1] * y + rx[2] * zz, cy = ry[0] * x + ry[1] * y + ry[2] * zz;
    const d = persp.dist - (rz[0] * x + rz[1] * y + rz[2] * zz);
    c[o] = cx;
    c[o + 1] = cy;
    c[o + 2] = d;
    c[o + 3] = (cx * focal) / d + w / 2;
    c[o + 4] = (cy * focal) / d + h / 2;
    c[o + 5] = 1 / d;
  }
  for (let t = 0; t < s.count; t++) {
    const A = s.index[t * 3] * 6, B = s.index[t * 3 + 1] * 6, C = s.index[t * 3 + 2] * 6;
    if (c[A + 2] < 1 || c[B + 2] < 1 || c[C + 2] < 1) continue; // behind the camera
    const x0 = c[A + 3], y0 = c[A + 4], x1 = c[B + 3], y1 = c[B + 4], x2 = c[C + 3], y2 = c[C + 4];
    // pixel centers inside the triangle's box
    const bx0 = Math.max(0, Math.ceil(Math.min(x0, x1, x2) - 0.5)), bx1 = Math.min(w - 1, Math.floor(Math.max(x0, x1, x2) - 0.5));
    if (bx0 > bx1) continue;
    const by0 = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5)), by1 = Math.min(h - 1, Math.floor(Math.max(y0, y1, y2) - 0.5));
    if (by0 > by1) continue;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const z0 = c[A + 5], z1 = c[B + 5], z2 = c[C + 5];
    let drawn = false;
    for (let y = by0; y <= by1; y++)
      for (let x = bx0; x <= bx1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const v = w0 * z0 + w1 * z1 + w2 * z2;
        const i = y * w + x;
        if (v <= z[i]) continue;
        z[i] = v;
        tri[i] = t;
        drawn = true;
      }
    if (!drawn) continue;
    const ux = c[B] - c[A], uy = c[B + 1] - c[A + 1], uz = c[B + 2] - c[A + 2], vx = c[C] - c[A], vy = c[C + 1] - c[A + 1], vz = c[C + 2] - c[A + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    const side = nx * c[A] + ny * c[A + 1] + nz * c[A + 2] > 0 ? -1 / l : 1 / l;
    nx *= side;
    ny *= side;
    nz *= side;
    plane[t * 4] = nx;
    plane[t * 4 + 1] = ny;
    plane[t * 4 + 2] = nz;
    plane[t * 4 + 3] = nx * c[A] + ny * c[A + 1] + nz * c[A + 2];
  }
}

const CREASE = Math.cos(33 * deg);
/** Gap between two parallel faces that shows as a line, LDU. */
const DEPTH_STEP = 2;

/** 1 at edges a photo would show: outlines, color changes, creases and steps; 2 when on a ruler part. */
function renderEdges(s: Soup, f: Frame, out: Uint8Array): number {
  const { w, h, tri, z, plane, focal } = f;
  out.fill(0);
  const off = (t: number, i: number) => {
    // distance of the surface point at pixel i from triangle t's plane
    const d = 1 / z[i], x = (((i % w) + 0.5 - w / 2) * d) / focal, y = ((((i / w) | 0) + 0.5 - h / 2) * d) / focal;
    return Math.abs(plane[t * 4] * x + plane[t * 4 + 1] * y + plane[t * 4 + 2] * d - plane[t * 4 + 3]);
  };
  const isEdge = (i: number, j: number) => {
    const a = tri[i], b = tri[j];
    if (a === b) return false;
    if (a < 0 || b < 0 || s.cls[a] !== s.cls[b]) return true;
    if (plane[a * 4] * plane[b * 4] + plane[a * 4 + 1] * plane[b * 4 + 1] + plane[a * 4 + 2] * plane[b * 4 + 2] < CREASE) return true;
    return off(a, j) > DEPTH_STEP && off(b, i) > DEPTH_STEP;
  };
  let n = 0;
  const mark = (i: number, j: number) => {
    const k = tri[i] < 0 || (tri[j] >= 0 && z[j] > z[i]) ? j : i; // on the nearer surface
    if (!out[k]) n++;
    out[k] = s.ruler[tri[k]] ? 2 : 1;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x < w - 1 && isEdge(i, i + 1)) mark(i, i + 1);
      if (y < h - 1 && isEdge(i, i + w)) mark(i, i + w);
    }
  return n;
}

// ---- the photo at one working size --------------------------------------------

export interface PhotoLevel {
  w: number;
  h: number;
  /** px at a 1000 px long side per working px. */
  unit: number;
  labels: Uint8Array;
  /** Pixels on the photo's edges near model colors. */
  edges: Int32Array;
  /** How much each of those counts (clutterWeights). */
  edgeWeight: Float32Array;
  /** Distance to the nearest of those edges, working px. */
  dist: Float32Array;
}

/**
 * How much each class's edges in the photo count, 0-1: less for a color the
 * photo shows far more of than the model could, because most of it is then
 * something else (the sled's green present, against the elf's green hat).
 * The scale comes from the class the model shows most of.
 */
function clutterWeights(labels: Uint8Array, share: number[]): number[] {
  const px = share.map(() => 0);
  for (const k of labels) if (k < OTHER) px[k]++;
  const main = share.indexOf(Math.max(...share));
  const perShare = px[main] / share[main];
  return px.map((n, k) => (n && perShare ? Math.min(1, Math.max(0.05, (perShare * share[k]) / n)) : 1));
}

export function photoLevel(photo: Image, soup: Soup, side: number): PhotoLevel {
  const { classes } = soup;
  const [w, h] = fitSize(photo.width, photo.height, side);
  const im = resize(photo, w, h);
  const labels = labelPhoto(im, classes);
  const canny = photoEdges(im);
  // only edges on or right beside model colors: not the table's, nor inside other objects
  const near = new Uint8Array(w * h);
  const r = 2;
  for (let i = 0; i < w * h; i++) {
    if (labels[i] >= OTHER) continue;
    const x = i % w, y = (i / w) | 0;
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) near.fill(1, v * w + Math.max(0, x - r), v * w + Math.min(w - 1, x + r) + 1);
  }
  const weights = soup.share ? clutterWeights(labels, soup.share) : classes.map(() => 1);
  const edges: number[] = [], edgeWeight: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!canny[i] || !near[i]) {
      canny[i] = 0;
      continue;
    }
    // an edge belongs to the model color beside it that counts most
    let wt = 0;
    const x = i % w, y = (i / w) | 0;
    for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++)
      for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) if (labels[v * w + u] < OTHER) wt = Math.max(wt, weights[labels[v * w + u]]);
    edges.push(i);
    edgeWeight.push(wt);
  }
  return { w, h, unit: 1000 / Math.max(w, h), labels, edges: Int32Array.from(edges), edgeWeight: Float32Array.from(edgeWeight), dist: distanceTo(canny, w, h, new Float32Array(w * h)) };
}

/** Canny edges on the strongest of the three color channels. */
export function photoEdges(im: Image, low = 14, high = 40): Uint8Array {
  const { width: w, height: h, rgb } = im;
  const n = w * h;
  const mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
  const K = [0.0625, 0.25, 0.375, 0.25, 0.0625];
  const tmp = new Float32Array(n), ch = new Float32Array(n);
  const cl = (v: number, m: number) => (v < 0 ? 0 : v >= m ? m - 1 : v);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) s += K[k + 2] * rgb[(y * w + cl(x + k, w)) * 3 + c];
        tmp[y * w + x] = s;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) s += K[k + 2] * tmp[cl(y + k, h) * w + x];
        ch[y * w + x] = s;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = cl(y - 1, h) * w, b = y * w, d = cl(y + 1, h) * w, l = cl(x - 1, w), r = cl(x + 1, w);
        const dx = ch[a + r] + 2 * ch[b + r] + ch[d + r] - ch[a + l] - 2 * ch[b + l] - ch[d + l];
        const dy = ch[d + l] + 2 * ch[d + x] + ch[d + r] - ch[a + l] - 2 * ch[a + x] - ch[a + r];
        const m = Math.hypot(dx, dy), i = b + x;
        if (m > mag[i]) {
          mag[i] = m;
          gx[i] = dx;
          gy[i] = dy;
        }
      }
  }
  // thin to ridges, then keep weak edges that touch strong ones
  const out = new Uint8Array(n);
  const stack: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, m = mag[i];
      if (m < low) continue;
      const a = Math.abs(gx[i]), b = Math.abs(gy[i]);
      const step = b < 0.414 * a ? 1 : a < 0.414 * b ? w : gx[i] * gy[i] > 0 ? w + 1 : w - 1;
      if (m < mag[i - step] || m <= mag[i + step]) continue;
      out[i] = 1;
      if (m >= high) stack.push(i);
    }
  const strong = new Uint8Array(n);
  for (const i of stack) strong[i] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    for (const j of [i - w - 1, i - w, i - w + 1, i - 1, i + 1, i + w - 1, i + w, i + w + 1])
      if (out[j] && !strong[j]) {
        strong[j] = 1;
        stack.push(j);
      }
  }
  return strong;
}

/** Chamfer distance (px) from each pixel to the nearest set one; `src`, if given, gets the index of that pixel. Only within the window, when one is given. */
function distanceTo(set: Uint8Array, w: number, h: number, d: Float32Array, src?: Int32Array, [x0, y0, x1, y1] = [0, 0, w - 1, h - 1]): Float32Array {
  const D = Math.SQRT2;
  for (let y = y0; y <= y1; y++)
    for (let i = y * w + x0; i <= y * w + x1; i++) {
      d[i] = set[i] ? 0 : 1e6;
      if (src) src[i] = i;
    }
  const relax = (i: number, j: number, c: number) => {
    if (d[j] + c < d[i]) {
      d[i] = d[j] + c;
      if (src) src[i] = src[j];
    }
  };
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      if (x > x0) relax(i, i - 1, 1);
      if (y > y0) {
        relax(i, i - w, 1);
        if (x > x0) relax(i, i - w - 1, D);
        if (x < x1) relax(i, i - w + 1, D);
      }
    }
  for (let y = y1; y >= y0; y--)
    for (let x = x1; x >= x0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      if (x < x1) relax(i, i + 1, 1);
      if (y < y1) {
        relax(i, i + w, 1);
        if (x < x1) relax(i, i + w + 1, D);
        if (x > x0) relax(i, i + w - 1, D);
      }
    }
  return d;
}

// ---- the score ----------------------------------------------------------------

/** Trusted parts (--trust) count this many times in the cost. */
export const RULER_WEIGHT = 3;
/** An edge farther off than this has no counterpart; it counts this much and no more. */
export const EDGE_CAP = 15;

export interface PhotoScore {
  /** renderToPhoto + photoToRender + 20 x (1 - colorIou): lower is better. */
  cost: number;
  /** Overlap (IoU, 0-1) of the model's outline with everything in the photo in one of its colors. */
  outline: number;
  /**
   * The per-color overlaps averaged, each by how much of the render it covers.
   * The fit uses this one: the plain outline is just as happy to cover an
   * object that is not in the model with parts of another color.
   */
  colorIou: number;
  /** Overlap per color, for colors the camera sees or the photo shows. */
  colors: { name: string; codes: number[]; iou: number; render: number; photo: number }[];
  /** Mean distances, px at a 1000 px long side, each capped at EDGE_CAP. */
  renderToPhoto: number;
  photoToRender: number;
  /** Their mean: the two-way edge distance. */
  edge: number;
  /** renderToPhoto over the trusted parts only, when there are any in view. */
  rulerEdge?: number;
}

/** A spot where photo and model differ. */
export interface Mismatch {
  /** The spot, as fractions of the photo's width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** How much, for ranking: px of difference per row. */
  amount: number;
  /** Ids of the parts there, the most affected first. */
  parts: number[];
}
/** An edge this near its counterpart (px at 1000) is right. */
const FINE = 3;
/** What a pixel of the wrong color counts, next to px of edge distance. */
const WRONG_COLOR = 0.5;

export class Scorer {
  readonly soup: Soup;
  readonly photo: PhotoLevel;
  private f: Frame;
  private edges: Uint8Array;
  private d: Float32Array;
  private src: Int32Array;
  private hasRulers: boolean;
  constructor(soup: Soup, photo: PhotoLevel) {
    this.soup = soup;
    this.photo = photo;
    const n = photo.w * photo.h;
    this.f = frame(photo.w, photo.h);
    this.edges = new Uint8Array(n);
    this.d = new Float32Array(n);
    this.src = new Int32Array(n);
    this.hasRulers = soup.ruler.includes(1);
  }

  score(cam: Camera, cap = EDGE_CAP): PhotoScore {
    const { soup, photo, f, edges } = this;
    const { labels, unit } = photo;
    drawModel(soup, cam, f);
    const k = soup.classes.length;
    const both = new Float64Array(k), render = new Float64Array(k), shown = new Float64Array(k);
    let inter = 0, union = 0;
    for (let i = 0; i < labels.length; i++) {
      const t = f.tri[i], p = labels[i];
      if (t < 0 && p >= OTHER) continue;
      if (p === OTHER) continue; // something in front of the model, or not part of it
      const r = t < 0 ? -1 : soup.cls[t];
      const wt = t >= 0 && soup.ruler[t] ? RULER_WEIGHT : 1;
      union += wt;
      if (r >= 0) render[r] += wt;
      if (p < OTHER) {
        shown[p] += wt;
        if (r >= 0) inter += wt;
        if (r === p) both[p] += wt;
      }
    }
    let colorIou = 0, seen = 0;
    for (let j = 0; j < k; j++) {
      seen += render[j];
      if (render[j]) colorIou += (render[j] * both[j]) / (render[j] + shown[j] - both[j]);
    }
    colorIou = seen ? colorIou / seen : 0;

    const n = renderEdges(soup, f, edges);
    let a = cap, b = cap, ruler: number | undefined;
    if (n >= 20 && photo.edges.length) {
      let s = 0, sw = 0, rs = 0, rn = 0;
      for (let i = 0; i < edges.length; i++) {
        if (!edges[i] || labels[i] === OTHER) continue;
        const d = Math.min(photo.dist[i] * unit, cap);
        const wt = edges[i] === 2 ? RULER_WEIGHT : 1;
        s += d * wt;
        sw += wt;
        if (edges[i] === 2) {
          rs += d;
          rn++;
        }
      }
      if (sw) a = s / sw;
      if (rn) ruler = rs / rn;
      distanceTo(edges, photo.w, photo.h, this.d, this.hasRulers ? this.src : undefined, this.window());
      s = sw = 0;
      for (let e = 0; e < photo.edges.length; e++) {
        const i = photo.edges[e];
        const wt = photo.edgeWeight[e] * (this.hasRulers && edges[this.src[i]] === 2 ? RULER_WEIGHT : 1);
        s += Math.min(this.d[i] * unit, cap) * wt;
        sw += wt;
      }
      b = s / sw;
    }
    return {
      cost: a + b + 20 * (1 - colorIou),
      outline: union ? inter / union : 0,
      colorIou,
      colors: soup.classes
        .map((c, i) => ({ name: c.name, codes: c.codes, iou: both[i] / Math.max(render[i] + shown[i] - both[i], 1), render: render[i], photo: shown[i] }))
        .filter((c) => c.render + c.photo > 0),
      renderToPhoto: a,
      photoToRender: b,
      edge: (a + b) / 2,
      ...(ruler != null ? { rulerEdge: ruler } : {}),
    };
  }

  /**
   * The spots where photo and model differ most: windows a sixth of the
   * model across, scored by edges without a counterpart and pixels of the
   * wrong color, picked worst first without overlapping.
   */
  worst(cam: Camera, count = 5): Mismatch[] {
    const { colors } = this.score(cam);
    const { soup, photo, f, edges } = this;
    const { w, h, labels, unit } = photo;
    const trusted = new Map(colors.map((c) => [c.name, c.iou]));
    const sure = soup.classes.map((c) => trusted.get(c.name) ?? 0); // a color the photo hides everywhere says little
    const off = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = labels[i], t = f.tri[i];
      if (p === OTHER) continue;
      if (edges[i]) off[i] += Math.max(0, Math.min(photo.dist[i] * unit, EDGE_CAP) - FINE);
      const r = t < 0 ? -1 : soup.cls[t], q = p < OTHER ? p : -1;
      if (r !== q) off[i] += WRONG_COLOR * Math.min(r < 0 ? 1 : sure[r], q < 0 ? 1 : sure[q]);
    }
    photo.edges.forEach((i, e) => (off[i] += Math.max(0, Math.min(this.d[i] * unit, EDGE_CAP) - FINE) * photo.edgeWeight[e]));
    // running sums, so any window is four reads
    const W = w + 1, sum = new Float64Array(W * (h + 1));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sum[(y + 1) * W + x + 1] = off[y * w + x] + sum[y * W + x + 1] + sum[(y + 1) * W + x] - sum[y * W + x];
    const b = box(f.tri, w, h, (v) => v >= 0);
    if (!b) return [];
    const side = Math.max(16, Math.round((b.size * h) / 5)), step = Math.max(2, side >> 3);
    const at: { x: number; y: number; s: number }[] = [];
    for (let y = 0; y + side <= h; y += step)
      for (let x = 0; x + side <= w; x += step) at.push({ x, y, s: sum[(y + side) * W + x + side] - sum[y * W + x + side] - sum[(y + side) * W + x] + sum[y * W + x] });
    at.sort((p, q) => q.s - p.s);
    const out: Mismatch[] = [];
    const taken: typeof at = [];
    for (const p of at) {
      if (taken.length >= count || p.s <= side) break; // under a pixel's worth per row: nothing to see
      if (taken.some((q) => Math.abs(p.x - q.x) < side && Math.abs(p.y - q.y) < side)) continue;
      taken.push(p);
      const by = new Map<number, number>();
      for (let y = p.y; y < p.y + side; y++)
        for (let x = p.x; x < p.x + side; x++) {
          const i = y * w + x, id = f.tri[i] < 0 ? -1 : soup.part[f.tri[i]];
          if (id >= 0) by.set(id, (by.get(id) ?? 0) + 0.02 + off[i]);
        }
      const parts = [...by].sort((m, n) => n[1] - m[1]).slice(0, 3).map(([id]) => id);
      out.push({ x: p.x / w, y: p.y / h, w: side / w, h: side / h, amount: p.s / side, parts });
    }
    return out;
  }

  /** The part of the frame with any edge in it, rendered or photographed. */
  private window(): [number, number, number, number] {
    const { w, h } = this.photo;
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    const add = (i: number) => {
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    };
    for (let i = 0; i < this.edges.length; i++) if (this.edges[i]) add(i);
    for (const i of this.photo.edges) add(i);
    return [x0, y0, x1, y1];
  }

  /** Extent of the model colors in the photo, and of the model at a camera: center and size, in frame heights. */
  photoBox(): Box | null {
    return box(this.photo.labels, this.photo.w, this.photo.h, (v) => v < OTHER);
  }
  modelBox(cam: Camera): Box | null {
    drawModel(this.soup, cam, this.f);
    return box(this.f.tri, this.photo.w, this.photo.h, (v) => v >= 0);
  }
}

interface Box {
  u: number;
  v: number;
  /** Square root of the area. */
  size: number;
}
function box(px: ArrayLike<number>, w: number, h: number, on: (v: number) => boolean): Box | null {
  let n = 0, sx = 0, sy = 0;
  for (let i = 0; i < w * h; i++)
    if (on(px[i])) {
      n++;
      sx += i % w;
      sy += (i / w) | 0;
    }
  if (!n) return null;
  return { u: (sx / n + 0.5 - w / 2) / h, v: (sy / n + 0.5 - h / 2) / h, size: Math.sqrt(n) / h };
}

// ---- the fit --------------------------------------------------------------------

/**
 * What the search varies: yaw, pitch, roll (degrees), log fov, where the
 * model's center lands (frame heights from mid-frame) and log scale (frame
 * heights per LDU there). Unlike the 8 spec numbers these hardly trade off
 * against each other: with fov and scale apart, a zoom does not need dist and
 * target to follow.
 */
type Pose = [number, number, number, number, number, number, number];

export function fromPose(s: Soup, [yaw, pitch, roll, logFov, u, v, logScale]: Pose): Camera {
  const fov = Math.min(100, Math.max(2, Math.exp(logFov)));
  const focal = 0.5 / Math.tan((fov * deg) / 2); // frame heights
  const dist = focal / Math.exp(logScale);
  const { rot: [rx, ry] } = cameraView([yaw, pitch, roll, fov, dist, 0, 0, 0].join(','));
  const du = (u * dist) / focal, dv = (v * dist) / focal;
  return [yaw, pitch, roll, fov, dist, ...(s.center.map((c, i) => c - rx[i] * du - ry[i] * dv) as [number, number, number])];
}

export function toPose(s: Soup, cam: Camera): Pose {
  const { rot: [rx, ry, rz] } = cameraView(cam.join(','));
  const focal = 0.5 / Math.tan((cam[3] * deg) / 2);
  const q = s.center.map((c, i) => c - cam[5 + i]);
  const dot = (r: number[]) => r[0] * q[0] + r[1] * q[1] + r[2] * q[2];
  const d = Math.max(cam[4] - dot(rz), 1);
  return [cam[0], cam[1], cam[2], Math.log(cam[3]), (dot(rx) * focal) / d, (dot(ry) * focal) / d, Math.log(focal / d)];
}

/** Nelder-Mead from x0 with a first simplex of the given steps. */
export function nelderMead(cost: (x: number[]) => number, x0: number[], steps: number[], maxEvals: number, tol = 1e-3): { x: number[]; cost: number; evals: number } {
  const n = x0.length;
  const pts = [x0, ...steps.map((s, i) => x0.map((v, k) => (k === i ? v + s : v)))].map((x) => ({ x, c: cost(x) }));
  let evals = n + 1;
  const at = (k: number, mid: number[], worst: number[]) => {
    const x = mid.map((m, i) => m + k * (m - worst[i]));
    evals++;
    return { x, c: cost(x) };
  };
  while (evals < maxEvals) {
    pts.sort((a, b) => a.c - b.c);
    if (pts[n].c - pts[0].c < tol && pts.every((p) => p.x.every((v, i) => Math.abs(v - pts[0].x[i]) <= Math.abs(steps[i]) * 0.02))) break;
    const mid = x0.map((_, i) => pts.slice(0, n).reduce((s, p) => s + p.x[i], 0) / n);
    const worst = pts[n];
    const r = at(1, mid, worst.x);
    if (r.c < pts[0].c) {
      const e = at(2, mid, worst.x);
      pts[n] = e.c < r.c ? e : r;
    } else if (r.c < pts[n - 1].c) pts[n] = r;
    else {
      const c = at(r.c < worst.c ? 0.5 : -0.5, mid, worst.x);
      if (c.c < Math.min(r.c, worst.c)) pts[n] = c;
      else
        for (let j = 1; j <= n; j++) {
          pts[j].x = pts[j].x.map((v, i) => (v + pts[0].x[i]) / 2);
          pts[j].c = cost(pts[j].x);
          evals++;
        }
    }
  }
  pts.sort((a, b) => a.c - b.c);
  return { x: pts[0].x, cost: pts[0].c, evals };
}

/** A small seeded random generator (mulberry32), so a fit gives the same answer every time. */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FitOptions {
  /** Also search closely around this camera, besides every direction. */
  start?: Camera;
  log?: (line: string) => void;
}

export interface FitResult {
  camera: Camera;
  score: PhotoScore;
  ms: number;
  evals: number;
}

const WIDE: Pose = [12, 9, 9, 0.35, 0.04, 0.04, 0.12];
const NARROW: Pose = [4, 4, 4, 0.2, 0.015, 0.015, 0.05];

export function fitCamera(full: Soup, photo: Image, opts: FitOptions = {}): FitResult {
  const t0 = performance.now();
  const soup = visibleSoup(full);
  if (!soup.count) throw new Error('the model has no parts to fit');
  const log = opts.log ?? (() => {});
  log(`${soup.count} of ${full.count} triangles can be seen`);
  const [coarse, mid, fine] = [130, 260, 520].map((side) => new Scorer(side < 400 ? visibleSoup(soup, side) : soup, photoLevel(photo, soup, side)));
  const target = coarse.photoBox();
  if (!target) throw new Error("none of the model's colors were found in the photo: is it the right photo?");
  let evals = 0;
  const cost = (sc: Scorer, cap: number) => (x: number[]) => {
    evals++;
    return sc.score(fromPose(soup, x as Pose), cap).cost + limits(x as Pose);
  };
  /** Moves and scales a pose so the model covers what the photo shows of its colors. */
  const cover = (p: Pose): Pose => {
    let q = p;
    for (let i = 0; i < 2; i++) {
      const b = coarse.modelBox(fromPose(soup, q));
      if (!b) return q;
      const k = target.size / b.size;
      q = [q[0], q[1], q[2], q[3], target.u - (b.u - q[4]) * k, target.v - (b.v - q[5]) * k, q[6] + Math.log(k)];
    }
    return q;
  };

  let starts: { x: number[]; cost: number }[] = [];
  const c0 = cost(coarse, 60);
  if (opts.start) {
    const p = toPose(soup, opts.start);
    const rnd = random(1);
    for (let k = 0; k < 60; k++) {
      const x = p.map((v, i) => (k ? v + (rnd() + rnd() - 1) * 3 * WIDE[i] : v)) as Pose;
      for (const y of [x, cover(x)]) starts.push({ x: y, cost: c0(y) });
    }
  }
  // every direction, with a start too: a wrong one must not end worse than none
  const logScale = Math.log(0.4 / soup.radius);
  for (const pitch of [-15, 5, 25, 45, 70])
    for (let yaw = -180; yaw < 180; yaw += pitch === 70 ? 30 : 20)
      for (const roll of [-18, 0, 18]) {
        const x = cover([yaw, pitch, roll, Math.log(28), 0, 0, logScale]);
        starts.push({ x, cost: c0(x) });
      }
  log(`${starts.length} starts, best ${Math.min(...starts.map((s) => s.cost)).toFixed(2)}`);
  // each round: refine the best few that differ, at a finer size
  const round = (sc: Scorer, keep: number, steps: Pose, maxEvals: number, cap: number) => {
    starts.sort((a, b) => a.cost - b.cost);
    const picked: typeof starts = [];
    for (const s of starts) {
      if (picked.length >= keep) break;
      if (picked.every((p) => differ(p.x, s.x, steps))) picked.push(s);
    }
    starts = picked.map((s) => nelderMead(cost(sc, cap), s.x, steps, maxEvals));
    log(`${sc.photo.w}x${sc.photo.h}: ${starts.map((s) => s.cost.toFixed(2)).sort((a, b) => +a - +b).join(' ')} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  };
  round(coarse, 14, WIDE, 160, 60);
  round(mid, 5, NARROW, 200, 30);
  round(fine, 2, NARROW, 220, EDGE_CAP);
  round(fine, 1, NARROW.map((v) => v / 3) as Pose, 200, EDGE_CAP);
  round(fine, 1, NARROW.map((v) => v / 6) as Pose, 150, EDGE_CAP);
  const best = starts[0].x as Pose;
  best[0] = ((((best[0] + 180) % 360) + 360) % 360) - 180;
  const camera = parseCamera(cameraSpec(fromPose(soup, best))); // score what the spec says, rounded
  return { camera, score: scoreCamera(soup, photo, camera), ms: performance.now() - t0, evals };
}

/** Keeps the search to cameras a person could hold: upright-ish, with a lens that exists. */
function limits([, pitch, roll, logFov]: Pose): number {
  const over = (v: number, lo: number, hi: number, k: number) => k * Math.max(0, lo - v, v - hi);
  return over(pitch, -89, 89, 1) + over(roll, -50, 50, 0.5) + over(logFov, Math.log(8), Math.log(65), 20);
}

function differ(a: number[], b: number[], steps: number[]): boolean {
  const yaw = Math.abs(((((a[0] - b[0] + 180) % 360) + 360) % 360) - 180);
  return yaw > steps[0] || a.some((v, i) => i > 0 && i < 4 && Math.abs(v - b[i]) > steps[i]);
}

/** Working size for reported scores: as fine as the unit they are given in. */
const SCORE_SIDE = 1000;
export function scoreCamera(model: Soup, photo: Image, cam: Camera): PhotoScore {
  const soup = model.share ? model : visibleSoup(model);
  return new Scorer(soup, photoLevel(photo, soup, SCORE_SIDE)).score(cam);
}

/** Score above which the model's proportions, rather than the camera, are probably off. */
export const POOR_COST = 18;

/** The score, and where the differences are. */
export function comparePhoto(model: Soup, photo: Image, cam: Camera): { score: PhotoScore; worst: Mismatch[] } {
  const soup = model.share ? model : visibleSoup(model);
  const s = new Scorer(soup, photoLevel(photo, soup, SCORE_SIDE));
  return { score: s.score(cam), worst: s.worst(cam) };
}
