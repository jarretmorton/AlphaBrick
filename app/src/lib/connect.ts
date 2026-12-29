/**
 * Connect: poses that seat one connection point of a part in one of
 * another part's, judged with the checker's own rules (L3 snapsConnect, and
 * an L2 collision callback). Loaded only when Connect is used: it brings the
 * checker code with it.
 */
import { apply, invert, mul, placeSnaps, type Mat, type Snap, type Vec3 } from '@alphabrick/core';
import { snapsConnect, DEFAULT_L3 } from '@alphabrick/check';
import { add, axisAngle, localAfter, norm, rotationBetween, rotMat, scale, sub, tidy, translation } from './edit.ts';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface WorldSnap {
  part: number;
  snap: Snap;
  start: [number, number, number];
  total: number;
}

function worldSnap(part: number, s: Snap): WorldSnap {
  return { part, snap: s, total: s.secs.reduce((t, x) => t + x.length, 0), start: add(s.origin, scale(s.axis, s.t0)) };
}

export interface ConnectInput {
  /** Moving part: world and line matrices, connection points in its own coordinates. */
  world: Mat;
  local: Mat;
  snaps: Snap[];
  /** Where the moving part was tapped (world), if known. */
  tap?: Vec3 | null;
  /** Target part: world matrix, its snaps in its own coordinates, tapped point (world). */
  target: { world: Mat; snaps: Snap[]; tap: Vec3 };
  /** Does the moving part, placed at this world matrix, collide with the target (the checker's L2)? */
  collides?: (world: Mat) => boolean;
}

export interface ConnectCandidate {
  /** New line matrix for the moving part. */
  local: Mat;
  world: Mat;
  /** Which snaps, flipped or not, shift along the joint: poses with the same key are the same joint turned. */
  key: string;
  quarter: number;
  /** Connections made with the target part in this pose. */
  links: number;
  collides: boolean;
  score: number;
}

/** Could these two points ever connect (kind and gender)? */
function mates(a: Snap, b: Snap): boolean {
  if (a.kind === 'fgr' || b.kind === 'fgr') return a.kind === b.kind;
  if (a.kind === 'gen' || b.kind === 'gen') return a.kind === b.kind && a.gender !== b.gender && (a.group ?? '') === (b.group ?? '');
  return a.gender !== b.gender;
}

/**
 * Poses that put one connection point of the moving part into one of the
 * target's, each confirmed by the checker's own rule (snapsConnect). The
 * target's points nearest the tap are tried, with the moving part's points
 * of the opposite kind (nearest its tap, when it has one). Studs and other
 * one-sided points keep their direction; centred ones (pins, bars) may also
 * flip and slide to either end. Best first: no collision, most
 * connections, nearest the tap on the target, least turning, least sliding.
 */
export function connectCandidates(o: ConnectInput, opts: { nearA?: number; nearB?: number; collisionTests?: number } = {}): ConnectCandidate[] {
  const placedA = placeSnaps(o.snaps, o.world);
  const placedB = placeSnaps(o.target.snaps, o.target.world).map((s) => worldSnap(1, s));
  if (!placedA.length || !placedB.length) return [];
  const rank = <T>(list: T[], pos: (x: T) => Vec3, p: Vec3) =>
    list.map((x, i) => ({ x, i, d: Math.hypot(...sub(pos(x), p)) })).sort((a, b) => a.d - b.d);
  const nearB = rank(placedB, (s) => s.snap.origin, o.target.tap).slice(0, opts.nearB ?? 6);
  const rankedA = o.tap ? rank(placedA, (s) => s.origin, o.tap) : placedA.map((x, i) => ({ x, i, d: 0 }));
  const rot0 = o.world;
  const out: ConnectCandidate[] = [];
  const seen = new Set<string>();
  for (const { x: wb, i: bi, d: dB } of nearB) {
    const b = wb.snap;
    const nearA = rankedA.filter((r) => mates(r.x, b)).slice(0, o.tap ? (opts.nearA ?? 4) : 24);
    for (const { x: a, i: ai, d: dA } of nearA) {
      const centred = a.t0 < 0 || b.t0 < 0;
      for (const flip of centred ? [1, -1] : [1]) {
        const dir = scale(b.axis, flip);
        const r1 = rotationBetween(norm(a.axis), dir);
        for (let q = 0; q < 4; q++) {
          const r = mul(rotMat(axisAngle(dir, (q * Math.PI) / 2)), rotMat(r1));
          const base = mul(translation(b.origin), mul(r, translation(scale(a.origin, -1))));
          const aw = worldSnap(0, placeSnaps([a], base)[0]);
          const ivA = interval(aw, b.origin, dir);
          const ivB = interval(wb, b.origin, dir);
          const shifts = centred ? [0, ivB[0] - ivA[0], ivB[1] - ivA[1]].filter((s, i, l) => l.findIndex((x) => Math.abs(x - s) < 0.01) === i) : [0];
          for (const s of shifts) {
            const world = tidy(mul(mul(translation(scale(dir, s)), base), o.world));
            const sig = Array.from(world, (v) => v.toFixed(3)).join(',');
            if (seen.has(sig)) continue;
            const moved = worldSnap(0, placeSnaps([o.snaps[ai]], world)[0]);
            if (!snapsConnect(moved, wb, DEFAULT_L3)) continue;
            seen.add(sig);
            let links = 0;
            for (const x of placeSnaps(o.snaps, world)) {
              const wx = worldSnap(0, x);
              for (const y of placedB) if (snapsConnect(wx, y, DEFAULT_L3)) links++;
            }
            let trace = 0;
            for (let k = 3; k < 12; k++) trace += world[k] * rot0[k];
            const score = -links * 10 + dB / 2 + (3 - trace) + Math.abs(s) / 40 + dA / 20;
            out.push({ local: localAfter(o.world, o.local, mul(world, invert(o.world))), world, key: `${ai}|${bi}|${flip}|${s.toFixed(2)}`, quarter: q, links, collides: false, score });
          }
        }
      }
    }
  }
  out.sort((a, b) => a.score - b.score);
  // collision tests cost more: run them on the best few, which then sort ahead of colliding ones
  if (o.collides) {
    const n = Math.min(out.length, opts.collisionTests ?? 150);
    for (let i = 0; i < n; i++) if ((out[i].collides = o.collides(out[i].world))) out[i].score += 1000;
    for (let i = n; i < out.length; i++) out[i].score += 500; // untested: after the tested clean ones
    out.sort((a, b) => a.score - b.score);
  }
  return out;
}

/** The connection points of parts that move as one, placed in the model. */
export function placedPoints(parts: { world: Mat; snaps: Snap[] }[]): WorldSnap[] {
  return parts.flatMap((p, i) => placeSnaps(p.snaps, p.world).map((s) => worldSnap(i, s)));
}

/** Does any point of one connect with a point of the other? */
export function joins(a: WorldSnap[], b: WorldSnap[]): boolean {
  return a.some((x) => b.some((y) => Math.hypot(...sub(x.start, y.start)) < x.total + y.total + 1 && snapsConnect(x, y, DEFAULT_L3)));
}

export interface Landing {
  /** How far the parts move from where they were (model coordinates), without turning. */
  by: Vec3;
  /** Connections made with the target part there. */
  links: number;
}

/**
 * Where parts dragged over another one could land without turning: each place
 * puts one of their connection points into one of the target's near `hit`,
 * confirmed by the checker's own rule. Nearest first, judged by how far
 * `anchor` (the middle of their underside) ends up beside `hit`, with a
 * little preference for places that hold better.
 */
export function landings(moving: WorldSnap[], target: WorldSnap[], anchor: Vec3, hit: Vec3, opts: { near?: number; count?: number } = {}): Landing[] {
  const by = target.map((w) => ({ w, d: Math.hypot(...sub(w.snap.origin, hit)) })).sort((a, b) => a.d - b.d);
  const near = by.slice(0, opts.near ?? 12).map((x) => x.w);
  const around = by.slice(0, 60).map((x) => x.w);
  const goal = sub(hit, anchor);
  const found = new Map<string, { by: Vec3; cost: number; a: WorldSnap; b: WorldSnap }>();
  for (const wb of near) {
    const b = wb.snap;
    for (const wa of moving) {
      const a = wa.snap;
      if (!mates(a, b)) continue;
      const along = dot(a.axis, b.axis);
      const centred = a.t0 < 0 || b.t0 < 0;
      if (along < 0.999 && !(centred && along < -0.999)) continue;
      const base = sub(b.origin, a.origin);
      let shifts = [0];
      if (centred) {
        const [a0, a1] = interval(wa, a.origin, b.axis);
        const [b0, b1] = interval(wb, b.origin, b.axis);
        shifts = [0, b0 - a0, b1 - a1];
      }
      for (const s of shifts) {
        const v = add(base, scale(b.axis, s));
        const key = v.map((x) => x.toFixed(2)).join();
        const off = sub(v, goal);
        const deep = dot(off, b.axis);
        const cost = Math.hypot(...sub(off, scale(b.axis, deep))) + Math.abs(deep) / 10;
        const old = found.get(key);
        if (!old || cost < old.cost) found.set(key, { by: v, cost, a: wa, b: wb });
      }
    }
  }
  const shifted = (w: WorldSnap, v: Vec3): WorldSnap => ({ ...w, start: add(w.start, v), snap: { ...w.snap, origin: add(w.snap.origin, v) } });
  const best: (Landing & { cost: number })[] = [];
  for (const f of [...found.values()].sort((x, y) => x.cost - y.cost)) {
    if (best.length >= (opts.count ?? 16)) break;
    if (!snapsConnect(shifted(f.a, f.by), f.b, DEFAULT_L3)) continue;
    let links = 0;
    for (const m of moving) {
      const at = shifted(m, f.by);
      // points further apart than any two sections reach can't connect
      for (const t of around) if (Math.hypot(...sub(at.start, t.start)) < at.total + t.total + 1 && snapsConnect(at, t, DEFAULT_L3)) links++;
    }
    best.push({ by: f.by.map((x) => Math.round(x * 1e4) / 1e4) as Vec3, links, cost: f.cost - 3 * Math.min(links, 4) });
  }
  return best.sort((x, y) => x.cost - y.cost).map(({ by, links }) => ({ by, links }));
}

/** A snap's extent along direction d, measured from point p. */
function interval(w: WorldSnap, p: Vec3, d: Vec3): [number, number] {
  const s = dot(sub(w.start, p), d);
  const e = s + dot(w.snap.axis, d) * w.total;
  return s < e ? [s, e] : [e, s];
}

/** The same joint a quarter turn further round, if that pose also connects. */
export function nextRotation(list: ConnectCandidate[], cur: ConnectCandidate): ConnectCandidate | null {
  for (let k = 1; k < 4; k++) {
    const hit = list.find((c) => c.key === cur.key && c.quarter === (cur.quarter + k) % 4);
    if (hit) return hit;
  }
  return null;
}


/** A placed part for connectionPivot: world matrix and its connection points in its own coordinates. */
export interface PivotPart {
  world: Mat;
  snaps: Snap[];
}

export interface Pivot {
  /** World point to rotate about. */
  point: Vec3;
  /** 'joint': where the part connects to neighbours; 'points': the middle of its own points (connected to nothing). */
  kind: 'joint' | 'points';
  /** Joints found (kind 'joint'). */
  joints: number;
  /** Indices of the neighbours it connects to. */
  neighbours: number[];
}

/** Middle of the stretch two connected points share, along the first one's axis. */
function jointMiddle(x: WorldSnap, y: WorldSnap): Vec3 {
  const a = x.snap;
  if (a.kind === 'gen') return a.origin;
  const along = dot(sub(y.start, x.start), a.axis);
  const dir = Math.sign(dot(a.axis, y.snap.axis)) || 1;
  const p = along;
  const q = along + dir * y.total;
  let lo = Math.max(0, Math.min(p, q));
  let hi = Math.min(x.total, Math.max(p, q));
  if (hi < lo) lo = hi = Math.min(Math.max(along, 0), x.total);
  return add(x.start, scale(a.axis, (lo + hi) / 2));
}

/**
 * Where a part is held, to rotate it about: the middle of the joints its
 * connection points make with the neighbours' (the checker's L3 rule), so an
 * arm on one stud turns about that stud. Connected to nothing: the middle of
 * all its points. No points: null (rotate about the part's center).
 */
export function connectionPivot(moving: PivotPart, neighbours: PivotPart[]): Pivot | null {
  const own = placeSnaps(moving.snaps, moving.world).map((s) => worldSnap(-1, s));
  if (!own.length) return null;
  const mids: Vec3[] = [];
  const hit = new Set<number>();
  neighbours.forEach((n, i) => {
    const theirs = placeSnaps(n.snaps, n.world).map((s) => worldSnap(i, s));
    for (const x of own)
      for (const y of theirs)
        if (snapsConnect(x, y, DEFAULT_L3)) {
          mids.push(jointMiddle(x, y));
          hit.add(i);
        }
  });
  const mean = (ps: Vec3[]) => scale(ps.reduce((t, p) => add(t, p), [0, 0, 0] as Vec3), 1 / ps.length);
  if (mids.length) return { point: mean(mids), kind: 'joint', joints: mids.length, neighbours: [...hit].sort((a, b) => a - b) };
  return { point: mean(own.map((x) => add(x.start, scale(x.snap.axis, x.total / 2)))), kind: 'points', joints: 0, neighbours: [] };
}
