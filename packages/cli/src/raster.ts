/**
 * Software renderer for brick render: orthographic views, z-buffer, flat
 * shading, 2x supersampling. No browser or GPU needed.
 */
import { apply, partMesh, type ColourDef, type PartInstance, type Resolver } from '@alphabrick/core';

export interface View {
  name: string;
  /** Rotation rows: screen x, screen y (down), depth (towards the viewer). */
  rot: [number[], number[], number[]];
}

const deg = Math.PI / 180;
function viewFrom(yawDeg: number, pitchDeg: number, name: string): View {
  // LDraw: -Y is up. Yaw about the vertical axis, then pitch down onto the model.
  const cy = Math.cos(yawDeg * deg), sy = Math.sin(yawDeg * deg);
  const cp = Math.cos(pitchDeg * deg), sp = Math.sin(pitchDeg * deg);
  const right = [cy, 0, -sy];
  const fwd = [sy * cp, sp, cy * cp]; // direction the camera looks (into the screen)
  // screen x, y, depth-in form a right-handed frame in LDraw (y down): down = fwd x right
  const down = [fwd[1] * right[2] - fwd[2] * right[1], fwd[2] * right[0] - fwd[0] * right[2], fwd[0] * right[1] - fwd[1] * right[0]];
  return { name, rot: [right, down, fwd.map((v) => -v)] };
}

/** The four standard views written by brick render. */
export const VIEWS: View[] = [
  viewFrom(-45, 30, 'iso-front'),
  viewFrom(135, 30, 'iso-back'),
  viewFrom(0, 0, 'front'),
  viewFrom(0, 89.9, 'top'),
];

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface RenderOptions {
  width?: number;
  height?: number;
  background?: [number, number, number];
  /** Part ids to tint (diff highlight). */
  highlight?: Map<number, [number, number, number]>;
}

export function renderView(
  parts: PartInstance[],
  resolver: Resolver,
  colours: Map<number, ColourDef>,
  view: View,
  opts: RenderOptions = {},
): { width: number; height: number; rgb: Uint8Array } {
  const W = (opts.width ?? 800) * 2;
  const H = (opts.height ?? 600) * 2;
  const bg = opts.background ?? [245, 245, 242];
  const [rx, ry, rz] = view.rot;
  const project = (p: number[]) => [rx[0] * p[0] + rx[1] * p[1] + rx[2] * p[2], ry[0] * p[0] + ry[1] * p[1] + ry[2] * p[2], rz[0] * p[0] + rz[1] * p[1] + rz[2] * p[2]];

  // gather projected triangles with colours
  const tris: number[] = [];
  const cols: number[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of parts) {
    const mesh = partMesh(resolver, p.part);
    const tint = opts.highlight?.get(p.id);
    for (let t = 0; t < mesh.triangleCount; t++) {
      const code = mesh.colors[t] === 16 ? p.color : mesh.colors[t];
      if (code === 24) continue;
      const def = colours.get(code);
      let rgb: [number, number, number] = code >= 0x2000000 ? [(code >> 16) & 255, (code >> 8) & 255, code & 255] : def ? hexToRgb(def.value) : [160, 160, 160];
      if (tint) rgb = [(rgb[0] + tint[0] * 2) / 3, (rgb[1] + tint[1] * 2) / 3, (rgb[2] + tint[2] * 2) / 3];
      for (let k = 0; k < 3; k++) {
        const o = t * 9 + k * 3;
        const w = apply(p.matrix, mesh.positions[o], mesh.positions[o + 1], mesh.positions[o + 2]);
        const s = project(w);
        tris.push(s[0], s[1], s[2]);
        if (s[0] < minX) minX = s[0];
        if (s[0] > maxX) maxX = s[0];
        if (s[1] < minY) minY = s[1];
        if (s[1] > maxY) maxY = s[1];
      }
      cols.push(rgb[0], rgb[1], rgb[2], def?.alpha != null && def.alpha < 255 ? 1 : 0);
    }
  }
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) rgb.set(bg, i * 3);
  const depth = new Float32Array(W * H).fill(-Infinity);
  if (!tris.length) return downsample(W, H, rgb);

  const margin = 0.06;
  const scale = Math.min((W * (1 - 2 * margin)) / Math.max(maxX - minX, 1), (H * (1 - 2 * margin)) / Math.max(maxY - minY, 1));
  const ox = W / 2 - ((minX + maxX) / 2) * scale;
  const oy = H / 2 - ((minY + maxY) / 2) * scale;
  const light = normalise([-0.4, -0.8, 0.6]);

  for (let t = 0; t < tris.length / 9; t++) {
    const o = t * 9;
    const x0 = tris[o] * scale + ox, y0 = tris[o + 1] * scale + oy, z0 = tris[o + 2];
    const x1 = tris[o + 3] * scale + ox, y1 = tris[o + 4] * scale + oy, z1 = tris[o + 5];
    const x2 = tris[o + 6] * scale + ox, y2 = tris[o + 7] * scale + oy, z2 = tris[o + 8];
    // flat shading from the view-space normal (two-sided)
    const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = z1 - z0;
    const vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = z2 - z0;
    const n = normalise([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
    const shade = 0.5 + 0.5 * Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
    const c = t * 4;
    const r = cols[c] * shade, g = cols[c + 1] * shade, b = cols[c + 2] * shade;
    const trans = cols[c + 3] === 1;
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-9) continue;
    const bx0 = Math.max(0, Math.floor(Math.min(x0, x1, x2))), bx1 = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const by0 = Math.max(0, Math.floor(Math.min(y0, y1, y2))), by1 = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
        const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * z0 + w1 * z1 + w2 * z2;
        const i = y * W + x;
        if (z <= depth[i]) continue;
        if (trans) {
          // blend without writing depth
          rgb[i * 3] = (rgb[i * 3] + r) / 2;
          rgb[i * 3 + 1] = (rgb[i * 3 + 1] + g) / 2;
          rgb[i * 3 + 2] = (rgb[i * 3 + 2] + b) / 2;
          continue;
        }
        depth[i] = z;
        rgb[i * 3] = r;
        rgb[i * 3 + 1] = g;
        rgb[i * 3 + 2] = b;
      }
    }
  }
  return downsample(W, H, rgb);
}

function normalise(v: number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function downsample(W: number, H: number, src: Uint8Array) {
  const w = W / 2, h = H / 2;
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 3; k++) {
        const s = ((2 * y) * W + 2 * x) * 3 + k;
        out[(y * w + x) * 3 + k] = (src[s] + src[s + 3] + src[s + W * 3] + src[s + W * 3 + 3]) >> 2;
      }
  return { width: w, height: h, rgb: out };
}
