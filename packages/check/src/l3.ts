/**
 * L3 Connectivity: connection points from Shadow-library metas. Two points
 * connect when they are coaxial, overlap along the axis, have compatible
 * shapes and opposite genders. Parts without any connection data are treated
 * as connected by contact (and listed as warnings). Each model and submodel
 * must be one connected body.
 */
import { placeSnaps, type ConnectionModel, type PartInstance, type Snap } from '@alphabrick/core';
import { overlappingPairs, partBounds, type Bounds } from './l2.ts';
import { Vector3 } from 'three';
import { relativeMatrix, type MeshStore } from './meshes.ts';
import { support } from './support.ts';
import { ref } from './l1.ts';
import type { Issue } from './report.ts';

export interface L3Tolerances {
  /** Max distance between axes (LDU), the smaller of the two measured from each part's axis (J17b). */
  lateral: number;
  /** Min |cos| between axes. */
  parallel: number;
  /** Min overlap along the axis (LDU). */
  overlap: number;
  /** Max radius difference for compatible sections (LDU). */
  radius: number;
  /** Max mesh distance counted as contact for parts without connection data (LDU). */
  contact: number;
  /** Max gap (LDU) between a flexible segment and its neighbours (J4 #1). */
  flexGap?: number;
  /** A sticker counts as attached to a face within this gap (held-out 2 cluster 10). */
  stickerGap?: number;
  /**
   * A separate model in the main file must touch another part within this gap
   * (LDU), or stand on the model's floor. One that touches nothing floats.
   */
  restGap?: number;
  /**
   * How far above the model's floor (LDU) a separate model may stand: authors
   * place vehicles and minifigs at a baseplate's top surface beside it, 4 LDU
   * above the baseplate's underside.
   */
  floorGap?: number;
}

export const DEFAULT_L3: L3Tolerances = { lateral: 0.6, parallel: 0.99, overlap: 0.5, radius: 0.75, contact: 0.5, flexGap: 2, stickerGap: 2, restGap: 1, floorGap: 5 };

export type EdgeKind = 'snap' | 'contact' | 'hose';
export interface Edge {
  a: number;
  b: number;
  kind: EdgeKind;
  /**
   * A snap through an axle, pin or bar (J4 #3), or a ball in its socket (J8b):
   * a nominal fit, which L2 compares at the compliant inset.
   */
  fit?: boolean;
}

/**
 * True when a snap pair is a nominal fit: a ball in its socket (J8b), or a
 * cylinder pair whose male is an axle, a pin (rounded ends or a long round
 * section) or a bar. Studs (R 6 x 4) are not.
 */
export function isFit(x: Snap, y: Snap): boolean {
  if (isBallJoint(x, y)) return true;
  if (x.kind !== 'cyl' || y.kind !== 'cyl' || x.gender === y.gender) return false;
  const male = x.gender === 'M' ? x : y;
  return male.secs.some((s) => s.shape === 'A' || s.shape === 'L' || (s.shape === 'R' && s.radius <= 6 && s.length >= 8));
}

/**
 * True for a ball and its socket (J8b, approved Dec 15): two SNAP_GEN snaps
 * with a sphere bounding, LDCad's ball joint, of opposite gender. The pair
 * joins only when the centres coincide (snapsConnect), so a misplaced ball
 * gets no edge and stays at the base inset.
 */
export function isBallJoint(x: Snap, y: Snap): boolean {
  return x.kind === 'gen' && y.kind === 'gen' && x.ball != null && y.ball != null && x.gender !== y.gender;
}

interface WorldSnap {
  part: number;
  snap: Snap;
  start: [number, number, number];
  total: number;
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function compatible(male: { shape: string; radius: number }, female: { shape: string; radius: number }, tol: number): boolean {
  // a bar (R 4) is held by the inner corners of an axle hole
  if (female.shape === 'A' && (male.shape === 'R' || male.shape === 'L') && Math.abs(male.radius - 4) <= tol) return true;
  // a square socket takes any male that fits inside it (a stud in a 2 x 2 plate's centre socket, S16)
  if (female.shape === 'S') return male.radius <= female.radius + tol;
  if (Math.abs(male.radius - female.radius) > tol) return false;
  const round = (s: string) => s === 'R' || s === 'L';
  // round holes take round pegs and axles; axle holes take axles; square holes take anything that fits
  if (round(female.shape)) return round(male.shape) || male.shape === 'A';
  if (female.shape === 'A') return male.shape === 'A';
  return false;
}

/**
 * Do two placed snaps connect? On axes a few degrees apart, the lateral offset
 * differs with the axis it is measured from (0.44 or 0.69 LDU for a 6397-1
 * flower on its pin). The pair is measured from each axis and joins if either
 * passes, so the order of parts in the file can't change the result (J17b).
 */
export function snapsConnect(x: WorldSnap, y: WorldSnap, tol: L3Tolerances): boolean {
  return connectsAlong(x, y, tol) || connectsAlong(y, x, tol);
}

/** How near a loose item may come to a joint it could make before it counts as misplaced (LDU, J26). */
const NEAR_JOINT = 5;
/** Min |cos| between the axes of a joint a misplaced part nearly makes. */
const NEAR_PARALLEL = 0.95;

/**
 * Is a group within NEAR_JOINT LDU of a joint it could make with another part?
 * Then it is more likely a misplaced part than an item left loose (J26). The
 * distance is the offset between the axes plus any gap along them.
 */
export function nearJoint(group: Set<number>, parts: PartInstance[], cm: ConnectionModel, bounds: Bounds[], tol: L3Tolerances = DEFAULT_L3): boolean {
  const near = parts.map((_, j) => j).filter((j) => !group.has(j) && [...group].some((i) => boxGap(bounds[i], bounds[j]) <= NEAR_JOINT));
  const members = [...group];
  const ws = worldSnaps([...members, ...near].map((k) => parts[k]), cm);
  const mine = ws.slice(0, members.length).flat();
  return ws.slice(members.length).flat().some((y) => mine.some((x) => nearlyAlong(x, y, tol) || nearlyAlong(y, x, tol)));
}

/** Largest distance between two boxes along any axis (LDU); 0 or less when they overlap. */
function boxGap(a: Bounds, b: Bounds): number {
  return Math.max(...[0, 1, 2].map((k) => Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k])));
}

function nearlyAlong(x: WorldSnap, y: WorldSnap, tol: L3Tolerances): boolean {
  const a = x.snap;
  const b = y.snap;
  const d = [y.start[0] - x.start[0], y.start[1] - x.start[1], y.start[2] - x.start[2]];
  if (a.kind === 'gen' || b.kind === 'gen') {
    return a.kind === b.kind && a.gender !== b.gender && (a.group ?? '') === (b.group ?? '') && Math.hypot(d[0], d[1], d[2]) <= NEAR_JOINT;
  }
  const fingers = a.kind === 'fgr' && b.kind === 'fgr';
  if (!fingers && (a.kind === 'fgr' || b.kind === 'fgr' || a.gender === b.gender)) return false;
  const c = dot(a.axis, b.axis);
  if (Math.abs(c) < NEAR_PARALLEL) return false;
  const along = dot(d, a.axis);
  const lat = Math.hypot(d[0] - along * a.axis[0], d[1] - along * a.axis[1], d[2] - along * a.axis[2]);
  const end = along + Math.sign(c) * y.total;
  const apart = Math.max(0, Math.min(along, end) - x.total, -Math.max(along, end));
  if (lat + apart > NEAR_JOINT) return false;
  if (fingers) return true;
  const [male, female] = a.gender === 'M' ? [a, b] : [b, a];
  return male.secs.some((m) => female.secs.some((f) => compatible(m, f, tol.radius)));
}

/** snapsConnect with offsets and overlap measured along x's axis. */
function connectsAlong(x: WorldSnap, y: WorldSnap, tol: L3Tolerances): boolean {
  const a = x.snap;
  const b = y.snap;
  if (a.kind === 'gen' || b.kind === 'gen') {
    if (a.kind !== b.kind || a.gender === b.gender || (a.group ?? '') !== (b.group ?? '')) return false;
    const d = [b.origin[0] - a.origin[0], b.origin[1] - a.origin[1], b.origin[2] - a.origin[2]];
    return Math.hypot(d[0], d[1], d[2]) <= 1;
  }
  const fingers = a.kind === 'fgr' && b.kind === 'fgr';
  if (!fingers) {
    if (a.kind === 'fgr' || b.kind === 'fgr') return false;
    if (a.gender === b.gender) return false;
  }
  const c = dot(a.axis, b.axis);
  if (Math.abs(c) < tol.parallel) return false;
  const d = [y.start[0] - x.start[0], y.start[1] - x.start[1], y.start[2] - x.start[2]];
  const along = dot(d, a.axis);
  const lat = Math.hypot(d[0] - along * a.axis[0], d[1] - along * a.axis[1], d[2] - along * a.axis[2]);
  if (lat > tol.lateral) return false;
  // sections of a in a's axis coordinates; b mapped into the same coordinates
  const dir = Math.sign(c);
  let ta = 0;
  for (const sa of a.secs) {
    const a0 = ta;
    const a1 = ta + sa.length;
    ta = a1;
    let tb = 0;
    for (const sb of b.secs) {
      const p = along + dir * tb;
      const q = along + dir * (tb + sb.length);
      tb += sb.length;
      const ov = Math.min(a1, Math.max(p, q)) - Math.max(a0, Math.min(p, q));
      if (ov < tol.overlap) continue;
      if (fingers) {
        if (Math.abs(sa.radius - sb.radius) <= 2 * tol.radius) return true;
        continue;
      }
      const [male, female] = a.gender === 'M' ? [sa, sb] : [sb, sa];
      if (compatible(male, female, tol.radius)) return true;
    }
  }
  return false;
}

function worldSnaps(parts: PartInstance[], cm: ConnectionModel): WorldSnap[][] {
  return parts.map((p) =>
    placeSnaps(cm.snaps(p.part), p.matrix).map((s) => {
      const total = s.secs.reduce((t, x) => t + x.length, 0);
      return {
        part: p.id,
        snap: s,
        total,
        start: [s.origin[0] + s.axis[0] * s.t0, s.origin[1] + s.axis[1] * s.t0, s.origin[2] + s.axis[2] * s.t0] as [number, number, number],
      };
    }),
  );
}

/** Does any part of a group touch (within `gap` LDU) one of the other parts that `test` picks? */
export function touchesPart(group: Set<number>, parts: PartInstance[], store: MeshStore, bounds: Bounds[], test: (part: string) => boolean, gap: number): boolean {
  for (let j = 0; j < parts.length; j++) {
    if (group.has(j) || !test(parts[j].part)) continue;
    for (const i of group) {
      if (boxGap(bounds[i], bounds[j]) > gap) continue;
      const a = store.contact(parts[i].part);
      const b = store.contact(parts[j].part);
      if (!a || !b) continue;
      const m = relativeMatrix(parts[i].matrix, parts[j].matrix);
      if (a.bvh.intersectsGeometry(b.geometry, m) || a.bvh.closestPointToGeometry(b.geometry, m, hit(), hit(), 0, gap)) return true;
    }
  }
  return false;
}

const hit = () => ({ point: new Vector3(), distance: 0, faceIndex: 0 });

export interface L3Result {
  issues: Issue[];
  edges: Edge[];
  /** Parts (by index) with no connection data at all. */
  noData: number[];
  components: number[][];
  stats: { snaps: number; snapEdges: number; contactEdges: number; components: number; floating: number; flexibleRuns: number; ms: number };
}

function isWholeSubmodels(comp: number[], parts: PartInstance[], perTop: Map<number, number>): boolean {
  const count = new Map<number, number>();
  for (const i of comp) {
    if (parts[i].path.length < 2) return false;
    count.set(parts[i].topLine, (count.get(parts[i].topLine) ?? 0) + 1);
  }
  for (const [top, n] of count) if (perTop.get(top) !== n) return false;
  return true;
}

/** Parts of the submodel instances (by root line) that a group touches. */
function instanceParts(comp: number[], parts: PartInstance[], perTop: Map<number, number>): number {
  return [...new Set(comp.map((i) => parts[i].topLine))].reduce((n, t) => n + (perTop.get(t) ?? 0), 0);
}

/** A group of submodel parts that holds more than half of the parts of the instances it touches. */
function isMostOfSubmodels(comp: number[], parts: PartInstance[], perTop: Map<number, number>): boolean {
  if (comp.some((i) => parts[i].path.length < 2)) return false;
  return comp.length * 2 > instanceParts(comp, parts, perTop);
}

/** How a group stands: its height above the model's floor, and the nearest part outside it. */
interface Rest {
  rests: boolean;
  /** LDU between the group's lowest point and the model's floor (the lowest point of any part). */
  floorGap: number;
  /** The nearest part outside the group, within `look` LDU; a touching one ends the search. */
  near?: { gap: number; part: string; line: number };
}

/**
 * Does a group stay put under gravity (J20)? It stands on the ground, within
 * `floor` LDU of the model's lowest point or level with the main body's
 * underside (a horse beside a fort whose cannon pokes below the baseplates), or
 * it sits on other parts (see support.ts). Touching a part from the side, or
 * clashing with it, does not hold a group up: a minifig lifted off its seat
 * brushes the steering stand and floats. -Y is up, so a larger y is lower.
 * Also measures the nearest part within `look` LDU, for the message.
 */
function rest(comp: number[], main: number[], parts: PartInstance[], store: MeshStore, bounds: Bounds[], gap: number, clash: number, floor: number, look = 20): Rest {
  const underside = (group: number[]) => Math.max(...group.map((i) => bounds[i].max[1]));
  const bottom = underside(comp);
  const floorGap = Math.max(...bounds.map((b) => b.max[1])) - bottom;
  if (floorGap <= floor || Math.abs(underside(main) - bottom) <= floor) return { rests: true, floorGap };
  if (support(comp, parts, store, bounds, gap, clash) >= 0) return { rests: true, floorGap };
  const inGroup = new Set(comp);
  let near: Rest['near'];
  for (const i of comp) {
    const a = bounds[i];
    for (let j = 0; j < parts.length; j++) {
      if (inGroup.has(j)) continue;
      const b = bounds[j];
      const reach = near ? Math.min(near.gap, look) : look;
      if (a.min[0] - reach > b.max[0] || b.min[0] - reach > a.max[0] || a.min[2] - reach > b.max[2] || b.min[2] - reach > a.max[2]) continue;
      if (a.min[1] - reach > b.max[1] || b.min[1] - reach > a.max[1]) continue;
      const ma = store.contact(parts[i].part);
      const mb = store.contact(parts[j].part);
      if (!ma || !mb) continue;
      const m = relativeMatrix(parts[i].matrix, parts[j].matrix);
      let d: number | undefined;
      if (ma.bvh.intersectsGeometry(mb.geometry, m)) d = 0;
      else {
        const t = hit();
        if (ma.bvh.closestPointToGeometry(mb.geometry, m, t, hit(), 0, reach)) d = t.distance;
      }
      if (d === undefined || (near && d >= near.gap)) continue;
      near = { gap: d, part: parts[j].part, line: parts[j].line };
      if (d <= gap) return { rests: false, floorGap, near };
    }
  }
  return { rests: false, floorGap, near };
}

export class UnionFind {
  parent: Int32Array;
  constructor(n: number) {
    this.parent = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
  groups(members: Iterable<number>): number[][] {
    const m = new Map<number, number[]>();
    for (const i of members) {
      const r = this.find(i);
      m.set(r, [...(m.get(r) ?? []), i]);
    }
    return [...m.values()].sort((a, b) => b.length - a.length);
  }
}

/** Connection graph of a set of placed parts (indices are positions in `parts`). */
export function connectionGraph(
  parts: PartInstance[],
  cm: ConnectionModel,
  store: MeshStore,
  tol: L3Tolerances = DEFAULT_L3,
  segment?: (part: string) => boolean,
  sticker?: (part: string) => boolean,
): { edges: Edge[]; noData: number[]; snapCount: number } {
  const local = parts.map((p, i) => ({ ...p, id: i }));
  const ws = worldSnaps(local, cm);
  // Parts with no data, or only generic (SNAP_GEN) data whose partners are often
  // missing from the library (e.g. tyre/rim groups), connect by contact.
  const noData = local.filter((_, i) => ws[i].every((s) => s.snap.kind === 'gen')).map((p) => p.id);
  const edges: Edge[] = [];
  const linked = new Set<string>();
  const byKey = new Map<string, Edge>();
  const addEdge = (a: number, b: number, kind: EdgeKind, fit = false) => {
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    const old = byKey.get(k);
    if (old) {
      if (fit) old.fit = true;
      return;
    }
    linked.add(k);
    const e: Edge = { a: Math.min(a, b), b: Math.max(a, b), kind };
    if (fit) e.fit = true;
    byKey.set(k, e);
    edges.push(e);
  };

  // spatial hash of snap segments
  const CELL = 20;
  const grid = new Map<string, WorldSnap[]>();
  const all = ws.flat();
  for (const s of all) {
    const end = [s.start[0] + s.snap.axis[0] * s.total, s.start[1] + s.snap.axis[1] * s.total, s.start[2] + s.snap.axis[2] * s.total];
    const lo = [0, 1, 2].map((k) => Math.floor((Math.min(s.start[k], end[k]) - 1) / CELL));
    const hi = [0, 1, 2].map((k) => Math.floor((Math.max(s.start[k], end[k]) + 1) / CELL));
    for (let x = lo[0]; x <= hi[0]; x++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let z = lo[2]; z <= hi[2]; z++) {
          const k = `${x},${y},${z}`;
          const list = grid.get(k);
          if (list) list.push(s);
          else grid.set(k, [s]);
        }
  }
  for (const list of grid.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i];
        const y = list[j];
        if (x.part === y.part) continue;
        const k = x.part < y.part ? `${x.part},${y.part}` : `${y.part},${x.part}`;
        const fit = isFit(x.snap, y.snap);
        // a pair already linked is still checked for a fit (a stud and a pin can join the same two parts)
        if (linked.has(k) && (!fit || byKey.get(k)!.fit)) continue;
        if (snapsConnect(x, y, tol)) addEdge(x.part, y.part, 'snap', fit);
      }
    }
  }

  // contact for parts without connection data; flexible segments (hose and
  // tube pieces, scaled in place) chain to each other and to their end parts
  // across a gap of up to tol.flexGap
  const seg = new Set(segment ? local.filter((p) => segment(p.part)).map((p) => p.id) : []);
  // stickers have no connection data: attached to the face they lie on within tol.stickerGap
  const stk = new Set(sticker ? local.filter((p) => sticker(p.part)).map((p) => p.id) : []);
  if (noData.length || seg.size) {
    const nd = new Set(noData);
    const flexGap = Math.max(tol.flexGap ?? 0, tol.contact);
    const stickerGap = Math.max(tol.stickerGap ?? 0, tol.contact);
    const bounds = partBounds(store, local);
    const margin = Math.max(seg.size ? flexGap : 0, stk.size ? stickerGap : 0, tol.contact);
    for (const [i0, j0] of overlappingPairs(bounds, -margin)) {
      const flex = seg.has(i0) || seg.has(j0);
      const stuck = stk.has(i0) || stk.has(j0);
      if (!flex && !nd.has(i0) && !nd.has(j0)) continue;
      const k = `${i0},${j0}`;
      if (linked.has(k)) continue;
      // distances are measured in the first part's frame: keep an unscaled part first
      const [i, j] = seg.has(i0) && !seg.has(j0) ? [j0, i0] : [i0, j0];
      const ma = store.contact(local[i].part);
      const mb = store.contact(local[j].part);
      if (!ma || !mb) continue;
      const m = relativeMatrix(local[i].matrix, local[j].matrix);
      const gap = flex ? flexGap : stuck ? stickerGap : tol.contact;
      if (ma.bvh.intersectsGeometry(mb.geometry, m) || ma.bvh.closestPointToGeometry(mb.geometry, m, hit(), hit(), 0, gap)) {
        addEdge(i, j, 'contact');
      }
    }
  }
  return { edges, noData, snapCount: all.length };
}

/**
 * Runs of flexible segments (J4 #1): segments joined to each other, in file
 * order, with the other parts each run touches.
 */
export function flexibleRuns(parts: PartInstance[], edges: Edge[], isSeg: (i: number) => boolean): { segments: number[]; ends: number[] }[] {
  const uf = new UnionFind(parts.length);
  const segs = parts.map((_, i) => i).filter(isSeg);
  if (!segs.length) return [];
  for (const e of edges) if (isSeg(e.a) && isSeg(e.b)) uf.union(e.a, e.b);
  const touch = new Map<number, Set<number>>();
  for (const e of edges) {
    if (isSeg(e.a) === isSeg(e.b)) continue;
    const [s, o] = isSeg(e.a) ? [e.a, e.b] : [e.b, e.a];
    const r = uf.find(s);
    touch.set(r, (touch.get(r) ?? new Set()).add(o));
  }
  return uf.groups(segs).map((g) => {
    const segments = [...g].sort((a, b) => a - b);
    return { segments, ends: [...(touch.get(uf.find(segments[0])) ?? [])].sort((a, b) => a - b) };
  });
}

/** Run L3 on one model file's parts. `model` labels the issues. */
export function checkL3(
  parts: PartInstance[],
  cm: ConnectionModel,
  store: MeshStore,
  model: string,
  tol: L3Tolerances = DEFAULT_L3,
  opts: { separateModels?: boolean; segment?: (part: string) => boolean; hosePath?: (file: string) => boolean; sticker?: (part: string) => boolean } = {},
): L3Result {
  const t0 = performance.now();
  const { edges, noData: rawNoData, snapCount } = connectionGraph(parts, cm, store, tol, opts.segment, opts.sticker);
  // a generated hose path file (LDCad PATH): its tube ends and segments are one
  // flexible body, also where the segments are not separate parts
  if (opts.hosePath) {
    // one group per placement of the path file: parts come out in file order,
    // so the n-th occurrence of a line belongs to the n-th placement
    const byFile = new Map<string, number[]>();
    const seen = new Map<string, number>();
    parts.forEach((p, i) => {
      if (!opts.hosePath!(p.file)) return;
      const at = `${p.file}|${p.line}`;
      const n = seen.get(at) ?? 0;
      seen.set(at, n + 1);
      const k = `${p.file}|${n}`;
      byFile.set(k, [...(byFile.get(k) ?? []), i]);
    });
    for (const members of byFile.values()) for (let x = 1; x < members.length; x++) edges.push({ a: members[x - 1], b: members[x], kind: 'hose' });
  }
  const isSeg = (i: number) => !!opts.segment?.(parts[i].part);
  // flexible segments are reported per run below, not as parts without data
  const noData = rawNoData.filter((i) => !isSeg(i));
  const uf = new UnionFind(parts.length);
  for (const e of edges) uf.union(e.a, e.b);
  const components = uf.groups(parts.map((_, i) => i));
  const issues: Issue[] = [];
  if (noData.length) {
    const byPart = new Map<string, number>();
    for (const i of noData) byPart.set(parts[i].part, (byPart.get(parts[i].part) ?? 0) + 1);
    issues.push({
      level: 'L3',
      severity: 'warn',
      code: 'no-connection-data',
      model,
      message: `${noData.length} parts have no (or only generic) connection data and count as connected by contact: ${[...byPart].map(([p, n]) => `${p}×${n}`).join(', ')}`,
      parts: noData.map((i) => ref(parts[i])),
    });
  }
  const runs = flexibleRuns(parts, edges, isSeg);
  for (const run of runs) {
    const ends = run.ends.map((i) => `${parts[i].part} (line ${parts[i].line})`);
    const part = [...new Set(run.segments.map((i) => parts[i].part))].join(', ');
    issues.push({
      level: 'L3',
      severity: 'warn',
      code: 'flexible-run',
      model,
      message:
        `flexible run of ${run.segments.length} segment${run.segments.length > 1 ? 's' : ''} (${part}) checked as one body: ` +
        (ends.length >= 2 ? `its ends connect ${ends.slice(0, 4).join(', ')}${ends.length > 4 ? ', …' : ''}` : ends.length === 1 ? `only one end connects, to ${ends[0]}` : 'neither end connects'),
      parts: [run.segments[0], run.segments.at(-1)!].map((i) => ref(parts[i])),
    });
  }
  let floating = 0;
  const perTop = new Map<number, number>();
  for (const p of parts) perTop.set(p.topLine, (perTop.get(p.topLine) ?? 0) + 1);
  const restGap = Math.max(tol.restGap ?? 1, tol.contact);
  let bounds: Bounds[] | undefined;
  for (const comp of components.slice(1)) {
    let hover = '';
    // A set's main file often places several separate models (vehicle, robot,
    // minifig). A group made only of whole submodel instances, or holding most
    // of the parts of the instances it belongs to, is one of those, but only
    // if gravity would leave it there: on the ground, or sitting on other parts (J20).
    // Any other floats, also one that only touches or clashes (a plume submodel 8 LDU
    // above its base submodel). Parts of it that float are reported on their own.
    if (opts.separateModels && (isWholeSubmodels(comp, parts, perTop) || isMostOfSubmodels(comp, parts, perTop))) {
      bounds ??= partBounds(store, parts);
      const r = rest(comp, components[0], parts, store, bounds, restGap, tol.contact, tol.floorGap ?? 5);
      const it = comp.length > 1 ? '' : 's';
      const touches = r.near && r.near.gap <= restGap;
      const nearest = r.near
        ? touches
          ? `it touches ${r.near.part} (line ${r.near.line}), which does not hold it up`
          : `nearest other part ${+r.near.gap.toFixed(2)} LDU away (${r.near.part}, line ${r.near.line})`
        : 'no other part within 20 LDU';
      hover = `; ${[...new Set(comp.map((i) => parts[i].path[1]))].join(', ')} stand${it} apart but rest${it} on nothing: lowest point ${+r.floorGap.toFixed(2)} LDU above the floor, ${nearest}`;
      if (r.rests) {
        const missing = instanceParts(comp, parts, perTop) - comp.length;
        issues.push({
          level: 'L3',
          severity: 'info',
          code: 'separate-model',
          model,
          message: `${[...new Set(comp.map((i) => parts[i].path[1]))].join(', ')} stand${comp.length > 1 ? '' : 's'} apart from the main body (separate model in this file)${missing ? `; ${missing} of its parts are reported on their own` : ''}`,
        });
        continue;
      }
    }
    floating += comp.length;
    const names = comp.slice(0, 6).map((i) => `${parts[i].part} (line ${parts[i].line})`).join(', ');
    issues.push({
      level: 'L3',
      severity: 'block',
      code: 'floating',
      model,
      message: `${comp.length} part${comp.length > 1 ? 's' : ''} not connected to the main body in ${model}: ${names}${comp.length > 6 ? ', …' : ''}${hover}`,
      parts: comp.map((i) => ref(parts[i])),
    });
  }
  return {
    issues,
    edges,
    noData,
    components,
    stats: {
      snaps: snapCount,
      snapEdges: edges.filter((e) => e.kind === 'snap').length,
      contactEdges: edges.filter((e) => e.kind === 'contact').length,
      components: components.length,
      floating,
      flexibleRuns: runs.length,
      ms: Math.round(performance.now() - t0),
    },
  };
}
