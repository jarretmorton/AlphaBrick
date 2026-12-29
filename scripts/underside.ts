/**
 * Stud holes on a part's underside, found from its drawn geometry: the places
 * where a stud (radius 6, 4 tall) can be pushed up from below, touches the walls,
 * tubes or pins around it, and has a free way in. Used by shadow-extra.ts for
 * parts the Shadow library has no underside for.
 */
export type Hole = [x: number, y: number, z: number];

const FREE = 5.7; // nothing of the part closer than this to the stud's axis
const TOUCH = 6.6; // what holds the stud lies between FREE and this
const MAX_OPEN = 185; // degrees around the stud without anything holding it

/** Horizontal cut through a triangle soup at height y, as [x1, z1, x2, z2] segments. */
function cut(pos: ArrayLike<number>, y: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < pos.length; i += 9) {
    const ys = [pos[i + 1], pos[i + 4], pos[i + 7]];
    if (Math.min(...ys) >= y || Math.max(...ys) <= y) continue;
    const pts: number[] = [];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      if (ys[a] < y === ys[b] < y) continue;
      const t = (y - ys[a]) / (ys[b] - ys[a]);
      pts.push(pos[i + a * 3] + t * (pos[i + b * 3] - pos[i + a * 3]), pos[i + a * 3 + 2] + t * (pos[i + b * 3 + 2] - pos[i + a * 3 + 2]));
    }
    if (pts.length === 4) out.push(...pts);
  }
  return out;
}

/** Directions (degrees) in which the cut touches a stud at x, z; null when something is in the stud's way. */
function touches(seg: number[], x: number, z: number): number[] | null {
  const dirs: number[] = [];
  for (let i = 0; i < seg.length; i += 4) {
    const ax = seg[i] - x, az = seg[i + 1] - z;
    const dx = seg[i + 2] - seg[i], dz = seg[i + 3] - seg[i + 1];
    const l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + az * dz) / l2)) : 0;
    const px = ax + t * dx, pz = az + t * dz;
    const d = Math.hypot(px, pz);
    if (d < FREE) return null;
    if (d <= TOUCH) dirs.push((Math.atan2(pz, px) * 180) / Math.PI);
  }
  return dirs;
}

function held(dirs: number[]): boolean {
  if (dirs.length < 2) return false;
  const s = [...dirs].sort((a, b) => a - b);
  let open = s[0] + 360 - s[s.length - 1];
  for (let i = 1; i < s.length; i++) open = Math.max(open, s[i] - s[i - 1]);
  return open <= MAX_OPEN;
}

/** Whether a vertical line at x, z meets the soup between two heights. */
function blocked(pos: ArrayLike<number>, x: number, z: number, from: number, to: number): boolean {
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i] - x, az = pos[i + 2] - z, bx = pos[i + 3] - x, bz = pos[i + 5] - z, cx = pos[i + 6] - x, cz = pos[i + 8] - z;
    const u = bx * cz - bz * cx, v = cx * az - cz * ax, w = ax * bz - az * bx;
    const s = u + v + w;
    if (Math.abs(s) < 1e-9 || !((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    const y = (u * pos[i + 1] + v * pos[i + 4] + w * pos[i + 7]) / s;
    if (y > from && y < to) return true;
  }
  return false;
}

/** `anchor` is any stud position (the 10 LDU grid runs through it); -Y is up. */
export function undersideHoles(pos: ArrayLike<number>, anchor: [number, number]): Hole[] {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  const levels = new Map<number, number>();
  for (let i = 0; i < pos.length; i += 3) {
    lo[0] = Math.min(lo[0], pos[i]); hi[0] = Math.max(hi[0], pos[i]);
    lo[1] = Math.min(lo[1], pos[i + 2]); hi[1] = Math.max(hi[1], pos[i + 2]);
    // the holes open at a flat rim: only heights with horizontal faces count
    if (i % 9 || Math.abs(pos[i + 1] - pos[i + 4]) > 1e-3 || Math.abs(pos[i + 1] - pos[i + 7]) > 1e-3) continue;
    const y = Math.round(pos[i + 1] * 100) / 100;
    levels.set(y, (levels.get(y) ?? 0) + 1);
  }
  // 1/7 off the grid: a line through a stud's axis would run along triangle edges
  const e = 1 / 7;
  const out: Hole[] = [];
  const taken = new Set<string>();
  const first = (k: 0 | 1) => anchor[k] + 10 * Math.ceil((lo[k] - anchor[k] + 6) / 10);
  for (const y of [...levels].filter(([, n]) => n >= 4).map(([l]) => l).sort((a, b) => b - a)) {
    const low = cut(pos, y - 1.03), high = cut(pos, y - 3.03);
    if (!low.length || !high.length) continue;
    for (let x = first(0); x <= hi[0] - 6; x += 10)
      for (let z = first(1); z <= hi[1] - 6; z += 10) {
        const k = `${x},${z}`;
        if (taken.has(k)) continue;
        const a = touches(low, x, z);
        const b = a && held(a) ? touches(high, x, z) : null;
        if (!b || !held(b) || blocked(pos, x + e, z + e / 2, y - 3.6, Infinity)) continue;
        taken.add(k);
        out.push([x, y, z]);
      }
  }
  return out;
}

/** Whether a stud hole opens in a round 1 x 1 bottom: a ring of outer radius 8 with nothing beside it, which fits between four studs. */
export function roundBottom(pos: ArrayLike<number>, [x, y, z]: Hole): boolean {
  for (const [dy, inner] of [[0.53, 7.7], [3.03, 7]]) {
    const seg = cut(pos, y - dy);
    const at = new Set<number>();
    for (let i = 0; i < seg.length; i += 2) {
      const dx = seg[i] - x, dz = seg[i + 1] - z;
      const r = Math.hypot(dx, dz);
      if (r > 8.15 && r < 24) return false;
      if (r >= inner && r <= 8.15) at.add(Math.round((Math.atan2(dz, dx) * 8) / Math.PI + 16) % 16);
    }
    if (at.size < 12) return false;
  }
  return true;
}
