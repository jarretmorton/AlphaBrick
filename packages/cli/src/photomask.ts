/**
 * Reads a photo against a model's colors (DECISIONS J11b): each pixel is
 * background, one of the model's color classes, or something else (an object
 * that is not in the model). The background is sampled from the image border.
 */
import type { Image } from './image.ts';

export type Lab = [number, number, number];

/** A model color, or several that a photo cannot tell apart. */
export interface ColorClass {
  codes: number[];
  name: string;
  rgb: [number, number, number];
}

/** Pixel labels other than a color class index. */
export const BACKGROUND = 255;
export const OTHER = 254;

const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const LIN = Float64Array.from({ length: 256 }, (_, i) => lin(i));
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
export function lab(r: number, g: number, b: number): Lab {
  const R = LIN[r | 0], G = LIN[g | 0], B = LIN[b | 0];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Lightness counts less than hue: the same plastic is lighter or darker by face and shadow. */
const L_WEIGHT = 0.6;
export const labDist = (a: Lab, b: Lab) => Math.hypot(L_WEIGHT * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);

/** Distance to a model color: hue counts fully, how grey the light made it only half. */
function modelDist(a: Lab, b: Lab): number {
  const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2]);
  const hue2 = Math.max(0, 2 * (ca * cb - a[1] * b[1] - a[2] * b[2])); // squared CIE hue difference
  return Math.sqrt((L_WEIGHT * (a[0] - b[0])) ** 2 + hue2 + (0.5 * (ca - cb)) ** 2);
}

/**
 * The looks a color takes in a photo: darker in shade, a little lighter and
 * greyer in light. Each with a penalty for how far it is from the plain color,
 * so white in shadow does not claim what is plainly grey.
 */
function looks(rgb: [number, number, number]): { lab: Lab; penalty: number }[] {
  const out: { lab: Lab; penalty: number }[] = [];
  for (const s of [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.15])
    for (const w of [0, 0.1, 0.2, 0.3]) {
      const m = rgb.map((v) => Math.min(255, v * s * (1 - w) + 255 * w * Math.min(1, s)));
      out.push({ lab: lab(m[0], m[1], m[2]), penalty: 11 * Math.abs(Math.log(s)) + 20 * w });
    }
  return out;
}

/** Farthest a pixel may be from every model color and still be one. */
const MAX_DIST = 26;
/** Near enough to a model color to learn from. */
const SURE_DIST = 16;
/** How near a pixel is to a border color to be background there. */
const BG_DIST = 9;

export function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Groups colors too close to tell apart in a photo; the class is named and colored after its first (most used) one. */
export function colorClasses(used: { code: number; name: string; rgb: [number, number, number] }[]): ColorClass[] {
  const out: ColorClass[] = [];
  for (const c of used) {
    const hit = out.find((o) => labDist(lab(...o.rgb), lab(...c.rgb)) < 11);
    if (hit) {
      hit.codes.push(c.code);
      hit.name += ` / ${c.name}`;
    } else if (out.length < 250) out.push({ codes: [c.code], name: c.name, rgb: c.rgb });
  }
  return out;
}

/** Up to k colors that stand for the image border (a table, a wall, a gradient). */
function borderColors(L: Float32Array, w: number, h: number, k = 6): Lab[] {
  const ring = Math.max(1, Math.round(Math.min(w, h) * 0.02));
  const px: Lab[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (x < ring || y < ring || x >= w - ring || y >= h - ring) {
        const o = (y * w + x) * 3;
        px.push([L[o], L[o + 1], L[o + 2]]);
      }
  // farthest-point start, then a few rounds of k-means
  let centers: Lab[] = [px[0]];
  while (centers.length < k) {
    let far = px[0], best = 0;
    for (const p of px) {
      const d = Math.min(...centers.map((c) => labDist(c, p)));
      if (d > best) [best, far] = [d, p];
    }
    if (best < 5) break;
    centers.push(far);
  }
  let size: number[] = [];
  for (let it = 0; it < 6; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let j = 0, best = Infinity;
      centers.forEach((c, i) => {
        const d = labDist(c, p);
        if (d < best) [best, j] = [d, i];
      });
      const s = sum[j];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    centers = centers.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
    size = sum.map((s) => s[3]);
  }
  // a color on under 4% of the border is something poking into the frame
  return centers.filter((_, i) => size[i] >= px.length * 0.04);
}

/** One label per pixel: a class index, BACKGROUND or OTHER. */
export function labelPhoto(im: Image, classes: ColorClass[]): Uint8Array {
  const { width: w, height: h, rgb } = im;
  const n = w * h;
  const L = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) L.set(lab(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]), i * 3);
  const bg = borderColors(L, w, h);
  const pal = classes.map((c) => looks(c.rgb));
  // a colored background (a wooden table) also has glare: the same hue, lighter or paler
  const glare = bg.filter((c) => Math.hypot(c[1], c[2]) > 12).flatMap((c) =>
    [0, 12, 24, 36].flatMap((dl) => [1, 0.75, 0.55].map((k) => ({ lab: [c[0] + dl, c[1] * k, c[2] * k] as Lab, penalty: dl * 0.15 + (1 - k) * 10 }))),
  );

  const out = new Uint8Array(n);
  const bgDist = new Float32Array(n);
  const sure = new Uint8Array(n);
  const classify = () => {
    const memo = new Map<number, [number, number, boolean]>(); // rgb (6 bits each) -> background distance, label, sure
    for (let i = 0; i < n; i++) {
      const key = ((rgb[i * 3] >> 2) << 12) | ((rgb[i * 3 + 1] >> 2) << 6) | (rgb[i * 3 + 2] >> 2);
      let hit = memo.get(key);
      if (!hit) {
        const p: Lab = [L[i * 3], L[i * 3 + 1], L[i * 3 + 2]];
        const db = Math.min(...bg.map((c) => labDist(p, c)));
        let best = MAX_DIST, k = OTHER;
        for (let j = 0; j < pal.length; j++)
          for (const q of pal[j]) {
            const d = modelDist(p, q.lab) + q.penalty;
            if (d < best) [best, k] = [d, j];
          }
        if ((db < BG_DIST && db < best) || Math.min(...glare.map((g) => modelDist(p, g.lab) + g.penalty)) < Math.min(best, 14)) k = BACKGROUND;
        memo.set(key, (hit = [db, k, best < SURE_DIST]));
      }
      bgDist[i] = hit[0];
      out[i] = hit[1];
      sure[i] = hit[2] ? 1 : 0;
    }
  };
  classify();
  // Plastic photographs a little off its LDraw color (the light, the camera):
  // take each well-covered color as this photo shows it, and label again.
  for (let j = 0; j < pal.length; j++) {
    const px: number[] = [];
    for (let i = 0; i < n; i++) if (out[i] === j && sure[i]) px.push(i);
    if (px.length < n * 0.004) continue;
    const median = (c: number) => px.map((i) => rgb[i * 3 + c]).sort((a, b) => a - b)[px.length >> 1];
    pal[j].push(...looks([median(0), median(1), median(2)]));
  }
  classify();

  // background also spreads inward from the border over smooth changes (a
  // gradient, a soft shadow), which model parts are cut off from by an edge
  const stack: number[] = [];
  const seen = new Uint8Array(n);
  const push = (i: number) => {
    if (!seen[i]) {
      seen[i] = 1;
      stack.push(i);
    }
  };
  for (let i = 0; i < n; i++) {
    const x = i % w, y = (i / w) | 0;
    if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && bgDist[i] < BG_DIST) push(i);
  }
  const step = 1.6 * Math.max(1, 500 / Math.max(w, h));
  while (stack.length) {
    const i = stack.pop()!;
    out[i] = BACKGROUND;
    const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j < 0 || seen[j] || bgDist[j] > 3 * BG_DIST) continue;
      if (Math.hypot(L[i * 3] - L[j * 3], L[i * 3 + 1] - L[j * 3 + 1], L[i * 3 + 2] - L[j * 3 + 2]) < step) push(j);
    }
  }
  return despeckle(dropFringes(out, w, h), w, h, Math.max(4, Math.round(n * 0.00012)));
}

/**
 * Pixels at an outline mix both sides and look like some third color, a line
 * one or two pixels wide. Labels with no 3 x 3 block of their own around them
 * are dropped, and the gaps filled from the labels next to them.
 */
function dropFringes(lab: Uint8Array, w: number, h: number): Uint8Array {
  const GAP = 253;
  const keep = new Uint8Array(lab.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, k = lab[i];
      let solid = true;
      for (let v = -1; v <= 1 && solid; v++) for (let u = -1; u <= 1; u++) if (lab[i + v * w + u] !== k) solid = false;
      if (solid) for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) keep[i + v * w + u] = 1;
    }
  let cur = lab.map((k, i) => (keep[i] ? k : GAP));
  for (let round = 0, left = true; left && round < 50; round++) {
    left = false;
    const next = cur.slice();
    for (let i = 0; i < cur.length; i++) {
      if (cur[i] !== GAP) continue;
      left = true;
      const x = i % w, y = (i / w) | 0;
      const near = [x > 0 ? cur[i - 1] : GAP, x < w - 1 ? cur[i + 1] : GAP, y > 0 ? cur[i - w] : GAP, y < h - 1 ? cur[i + w] : GAP].filter((k) => k !== GAP);
      if (near.length) next[i] = near.includes(lab[i]) ? lab[i] : near[0];
    }
    cur = next;
  }
  return cur.map((k, i) => (k === GAP ? lab[i] : k));
}

/** Small islands of one label take the label around them. */
function despeckle(lab: Uint8Array, w: number, h: number, min: number): Uint8Array {
  const seen = new Uint8Array(lab.length);
  for (let s = 0; s < lab.length; s++) {
    if (seen[s]) continue;
    const k = lab[s];
    const comp = [s];
    seen[s] = 1;
    const around = new Map<number, number>();
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0) continue;
        if (lab[j] !== k) around.set(lab[j], (around.get(lab[j]) ?? 0) + 1);
        else if (!seen[j]) {
          seen[j] = 1;
          comp.push(j);
        }
      }
    }
    if (comp.length >= min || !around.size) continue;
    const to = [...around].sort((a, b) => b[1] - a[1])[0][0];
    for (const i of comp) lab[i] = to;
  }
  return lab;
}
