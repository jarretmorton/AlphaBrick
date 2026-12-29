/**
 * Connection points from LDCad Shadow-library metas (CC BY-SA 4.0 data,
 * https://www.melkert.net/LDCad/tech/meta). Supported: SNAP_CYL, SNAP_CLP,
 * SNAP_FGR, SNAP_GEN, SNAP_INCL, SNAP_CLEAR, with pos/ori/grid/center/scale.
 *
 * A cylinder snap runs from its position along the local -Y axis (LDraw "up"),
 * or is centred on the position when center=true.
 */
import { applyDir, apply, len, normalize, type Mat, type Vec3 } from './math.ts';
import { canonicalName, parseLDraw, type LDrawFile } from './parse.ts';
import type { FileSource, Resolver } from './resolver.ts';
import { libraryCandidates } from './resolver.ts';

export type SnapKind = 'cyl' | 'clp' | 'fgr' | 'gen';
export type Shape = 'R' | 'A' | 'S' | 'L';

export interface Section {
  shape: Shape;
  radius: number;
  length: number;
}

export interface Snap {
  kind: SnapKind;
  id?: string;
  group?: string;
  gender: 'M' | 'F';
  /** Start (or centre, see t0) of the axis. */
  origin: Vec3;
  /** Unit axis direction along which sections extend. */
  axis: Vec3;
  /** Offset along the axis where the first section starts (negative when centred). */
  t0: number;
  secs: Section[];
  caps: string;
  /** Shadow file the snap was defined in (for reports). */
  source: string;
  /** LDCad scale mode when the defining file is referenced scaled: none, YOnly, ROnly, YandR. */
  scale?: string;
  /** SNAP_GEN with a sphere bounding (LDCad's ball joint: free rotation about the centre): its radius. */
  ball?: number;
}

export interface SnapMeta {
  type: 'SNAP_CYL' | 'SNAP_CLP' | 'SNAP_FGR' | 'SNAP_GEN' | 'SNAP_INCL' | 'SNAP_CLEAR';
  params: Record<string, string>;
}

/** Parse `!LDCAD SNAP_xxx [k=v] [k=v]` lines. Returns null for other lines. */
export function parseSnapMeta(text: string): SnapMeta | null {
  const m = /^!LDCAD\s+(SNAP_CYL|SNAP_CLP|SNAP_FGR|SNAP_GEN|SNAP_INCL|SNAP_CLEAR)\b(.*)$/.exec(text.trim());
  if (!m) return null;
  const params: Record<string, string> = {};
  const re = /\[\s*([A-Za-z_]+)\s*=\s*([^\]]*)\]/g;
  let p: RegExpExecArray | null;
  while ((p = re.exec(m[2]))) params[p[1].toLowerCase()] = p[2].trim();
  return { type: m[1] as SnapMeta['type'], params };
}

function nums(s: string | undefined): number[] {
  return s ? s.trim().split(/\s+/).map(Number) : [];
}

/** 3x3 ori + pos as an LDraw affine. */
function metaMatrix(params: Record<string, string>): Mat {
  const pos = nums(params.pos);
  const ori = nums(params.ori);
  const r = Float64Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
  if (pos.length === 3) r.set(pos, 0);
  if (ori.length === 9) r.set(ori, 3);
  return r;
}

/**
 * Expand an LDCad grid into offsets in the snap's local frame:
 * grid=[C] nx [C] nz sx sz (X/Z plane), or the three-axis form
 * grid=[C] nx [C] ny [C] nz sx sy sz (e.g. 61904's pin holes in two walls).
 */
export function gridOffsets(spec: string | undefined): Vec3[] {
  if (!spec) return [[0, 0, 0]];
  const t = spec.trim().split(/\s+/);
  const numbers = t.filter((x) => x.toUpperCase() !== 'C').length;
  const dims = numbers === 6 ? 3 : 2;
  let i = 0;
  const axis = () => {
    let centred = false;
    if (t[i]?.toUpperCase() === 'C') {
      centred = true;
      i++;
    }
    return { centred, n: Number(t[i++]) };
  };
  const counts = Array.from({ length: dims }, axis);
  const steps = Array.from({ length: dims }, () => Number(t[i++]));
  if (![...counts.map((c) => c.n), ...steps].every(Number.isFinite)) return [[0, 0, 0]];
  // the two-axis form spans X and Z
  const [ax, ay, az] = dims === 3 ? counts : [counts[0], { centred: false, n: 1 }, counts[1]];
  const [sx, sy, sz] = dims === 3 ? steps : [steps[0], 0, steps[1]];
  const at = (c: { centred: boolean; n: number }, k: number) => (c.centred ? k - (c.n - 1) / 2 : k);
  const out: Vec3[] = [];
  for (let a = 0; a < ax.n; a++)
    for (let b = 0; b < ay.n; b++)
      for (let c = 0; c < az.n; c++) out.push([at(ax, a) * sx, at(ay, b) * sy, at(az, c) * sz]);
  return out;
}

function parseSecs(s: string | undefined): Section[] {
  const t = (s ?? '').trim().split(/\s+/).filter(Boolean);
  const out: Section[] = [];
  for (let i = 0; i + 2 < t.length; i += 3) {
    const raw = t[i].toUpperCase();
    const shape: Shape = raw === 'A' ? 'A' : raw === 'S' ? 'S' : raw.includes('L') ? 'L' : 'R';
    out.push({ shape, radius: Number(t[i + 1]), length: Number(t[i + 2]) });
  }
  return out;
}

const truthy = (v: string | undefined) => v != null && /^(true|yes|1)$/i.test(v);

/** Snaps defined directly by one meta (grid expanded), in the meta's file coordinates. */
export function snapsFromMeta(meta: SnapMeta, source: string): Snap[] {
  const p = meta.params;
  const base = metaMatrix(p);
  const out: Snap[] = [];
  for (const off of gridOffsets(p.grid)) {
    const m = Float64Array.from(base);
    const o = apply(base, off[0], off[1], off[2]);
    m[0] = o[0];
    m[1] = o[1];
    m[2] = o[2];
    const axis = normalize(applyDir(m, 0, -1, 0));
    const origin: Vec3 = [m[0], m[1], m[2]];
    let snap: Snap | null = null;
    if (meta.type === 'SNAP_CYL') {
      const secs = parseSecs(p.secs);
      const total = secs.reduce((s, x) => s + x.length, 0);
      snap = {
        kind: 'cyl',
        gender: (p.gender ?? 'M').toUpperCase().startsWith('F') ? 'F' : 'M',
        origin,
        axis,
        t0: truthy(p.center) ? -total / 2 : 0,
        secs,
        caps: p.caps ?? 'one',
        source,
      };
    } else if (meta.type === 'SNAP_CLP') {
      const radius = Number(p.radius ?? 4);
      const length = Number(p.length ?? 8);
      snap = {
        kind: 'clp',
        gender: 'F',
        origin,
        axis,
        t0: truthy(p.center) ? -length / 2 : 0,
        secs: [{ shape: 'R', radius, length }],
        caps: 'none',
        source,
      };
    } else if (meta.type === 'SNAP_FGR') {
      const seq = nums(p.seq);
      const total = seq.reduce((s, x) => s + x, 0);
      snap = {
        kind: 'fgr',
        gender: (p.genderofs ?? 'M').toUpperCase().startsWith('F') ? 'F' : 'M',
        origin,
        axis,
        // finger runs are centred on pos unless center=false (a 1 x 2 hinge spans -20..20)
        t0: p.center != null && !truthy(p.center) ? 0 : -total / 2,
        secs: [{ shape: 'R', radius: Number(p.radius ?? 4), length: total }],
        caps: 'none',
        source,
      };
    } else if (meta.type === 'SNAP_GEN') {
      const sph = /^\s*sph\s+([\d.]+)/i.exec(p.bounding ?? '');
      snap = {
        kind: 'gen',
        gender: (p.gender ?? 'M').toUpperCase().startsWith('F') ? 'F' : 'M',
        origin,
        axis,
        t0: 0,
        secs: [],
        caps: 'none',
        source,
        ...(sph ? { ball: Number(sph[1]) } : {}),
      };
    }
    if (snap) {
      if (p.id) snap.id = p.id;
      if (p.group) snap.group = p.group;
      out.push(snap);
    }
  }
  return out;
}

/** Apply an affine transform to a snap. Scaling follows the snap's scale mode. */
export function transformSnap(s: Snap, m: Mat, scaleMode = 'none'): Snap {
  const ax = applyDir(m, s.axis[0], s.axis[1], s.axis[2]);
  const ys = len(ax);
  // radial scale: transform a vector perpendicular to the axis
  const perp: Vec3 = Math.abs(s.axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const d = perp[0] * s.axis[0] + perp[1] * s.axis[1] + perp[2] * s.axis[2];
  const pv: Vec3 = [perp[0] - d * s.axis[0], perp[1] - d * s.axis[1], perp[2] - d * s.axis[2]];
  const pl = len(pv);
  const rs = pl > 0 ? len(applyDir(m, pv[0] / pl, pv[1] / pl, pv[2] / pl)) : 1;
  const mode = scaleMode.toLowerCase();
  const sy = mode === 'yonly' || mode === 'yandr' ? ys : 1;
  const sr = mode === 'ronly' || mode === 'yandr' ? rs : 1;
  // keep the axis centre fixed when the length is not scaled
  const centreLocal = s.t0 + s.secs.reduce((a, x) => a + x.length, 0) / 2;
  const centreWorld = apply(m, ...addScaled(s.origin, s.axis, centreLocal));
  const axis = normalize(ax);
  const secs = s.secs.map((x) => ({ shape: x.shape, radius: x.radius * sr, length: x.length * sy }));
  const total = secs.reduce((a, x) => a + x.length, 0);
  const t0 = s.t0 * sy;
  const centreNew = t0 + total / 2;
  const origin: Vec3 = [
    centreWorld[0] - axis[0] * centreNew,
    centreWorld[1] - axis[1] * centreNew,
    centreWorld[2] - axis[2] * centreNew,
  ];
  return { ...s, origin, axis, t0, secs };
}

function addScaled(a: Vec3, d: Vec3, t: number): [number, number, number] {
  return [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
}

/** Shadow-library lookup: same file names as the LDraw library. */
export class ShadowLibrary {
  private sources: FileSource[];
  private metas = new Map<string, SnapMeta[]>();
  private undersides = new Map<string, SnapMeta[]>();
  /** Sources are merged: metas from every source that has the file, in order. */
  constructor(source: FileSource | null | FileSource[]) {
    this.sources = Array.isArray(source) ? source : source ? [source] : [];
  }

  /** Inline shadow content (e.g. connections/spike files) keyed by part name. */
  addInline(name: string, text: string) {
    this.metas.set(canonicalName(name), extractMetas(parseLDraw(text, name).files.values().next().value));
  }

  /** Underside snaps for many parts in one file (data/shadow-extra/undersides.txt), merged like another source. */
  addUndersides(text: string) {
    for (const [name, metas] of undersideMetas(text)) this.undersides.set(canonicalName(name), metas);
  }

  async load(name: string): Promise<SnapMeta[]> {
    const n = canonicalName(name);
    const hit = this.metas.get(n);
    if (hit) return hit;
    const list: SnapMeta[] = [];
    for (const src of this.sources) {
      for (const p of libraryCandidates(n)) {
        const text = await src.read(p);
        if (text == null) continue;
        list.push(...extractMetas(parseLDraw(text, n).files.values().next().value));
        break;
      }
    }
    list.push(...(this.undersides.get(n) ?? []));
    this.metas.set(n, list);
    return list;
  }

  get(name: string): SnapMeta[] | undefined {
    return this.metas.get(canonicalName(name));
  }
}

/**
 * Lines `<part> H|R <x> <y> <z> [<nx> <nz>]`: nx by nz places 20 LDU apart from
 * x, z, opening downward at height y. H is a stud hole (F R 6 4); R is the rim of a
 * round 1 x 1 bottom (M R 8 4), which fits between four studs.
 */
export function undersideMetas(text: string): Map<string, SnapMeta[]> {
  const out = new Map<string, SnapMeta[]>();
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('//')) continue;
    const [part, kind, ...rest] = line.trim().split(/\s+/);
    const [x, y, z, nx = 1, nz = 1] = rest.map(Number);
    const name = `${part}.dat`;
    const list = out.get(name) ?? [];
    out.set(name, list);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const at = (h: number) => `[pos=${x + 20 * i} ${h} ${z + 20 * j}]`;
        const meta = parseSnapMeta(kind === 'R' ? `!LDCAD SNAP_CYL [gender=M] [caps=one] [secs=R 8 4] ${at(y - 4)} [ori=1 0 0 0 -1 0 0 0 -1]` : `!LDCAD SNAP_CYL [gender=F] [caps=one] [secs=R 6 4] ${at(y)}`);
        if (meta) list.push(meta);
      }
  }
  return out;
}

/**
 * The gap between each 2 x 2 group of studs holds the rim of a round 1 x 1 part
 * (outer radius 8): a ring for every group, on any part and any axis-aligned face,
 * unless the data has one there already.
 */
export function studGaps(snaps: Snap[]): Snap[] {
  const studs = snaps.filter((s) => s.kind === 'cyl' && s.gender === 'M' && s.secs[0]?.shape === 'R' && s.secs[0].radius === 6);
  if (studs.length < 4) return [];
  const key = (p: ArrayLike<number>, a: ArrayLike<number>) => [p[0], p[1], p[2]].map((v) => Math.round(v * 10)).join(',') + '|' + [a[0], a[1], a[2]].map((v) => Math.round(v)).join(',');
  const at = new Set(studs.map((s) => key(s.origin, s.axis)));
  const holes = new Set(snaps.filter((s) => s.kind === 'cyl' && s.gender === 'F' && s.secs[0]?.radius === 8).flatMap((s) => [key(s.origin, s.axis), key(s.origin, s.axis.map((v) => -v))]));
  const out: Snap[] = [];
  const done = new Set<string>();
  for (const s of studs) {
    const k = [0, 1, 2].findIndex((i) => Math.abs(s.axis[i]) > 0.9999);
    if (k < 0) continue;
    const [u, v] = [0, 1, 2].filter((i) => i !== k);
    const move = (i: number, j: number): Vec3 => {
      const p: Vec3 = [s.origin[0], s.origin[1], s.origin[2]];
      p[u] += i;
      p[v] += j;
      return p;
    };
    if (!at.has(key(move(20, 0), s.axis)) || !at.has(key(move(0, 20), s.axis)) || !at.has(key(move(20, 20), s.axis))) continue;
    const c = move(10, 10);
    const ck = key(c, s.axis);
    if (done.has(ck) || holes.has(ck)) continue;
    done.add(ck);
    out.push({ ...s, gender: 'F', origin: c, secs: [{ ...s.secs[0], radius: 8, length: 4 }], id: undefined });
  }
  return out;
}

function extractMetas(f: LDrawFile | undefined): SnapMeta[] {
  if (!f) return [];
  const out: SnapMeta[] = [];
  for (const l of f.lines) if (l.kind === 0) {
    const m = parseSnapMeta(l.text);
    if (m) out.push(m);
  }
  return out;
}

/** Snap metas written inside LDraw files themselves (custom parts, connections/spike). */
function inlineMetas(f: LDrawFile): SnapMeta[] {
  return extractMetas(f);
}

/**
 * Connection set of a part in its own coordinates: inherited from subfiles,
 * then modified by the part's shadow metas (SNAP_CLEAR, SNAP_INCL, SNAP_*).
 */
export class ConnectionModel {
  private cache = new Map<string, Snap[]>();
  readonly resolver: Resolver;
  readonly shadow: ShadowLibrary;
  constructor(resolver: Resolver, shadow: ShadowLibrary) {
    this.resolver = resolver;
    this.shadow = shadow;
  }

  /** Preload shadow files for a part and every file it references. */
  async preload(name: string): Promise<void> {
    const seen = new Set<string>();
    const queue = [canonicalName(name)];
    while (queue.length) {
      const batch = queue.splice(0, 32).filter((n) => !seen.has(n) && (seen.add(n), true));
      const metas = await Promise.all(batch.map((n) => this.shadow.load(n)));
      batch.forEach((n, i) => {
        const f = this.resolver.get(n)?.file;
        if (f) for (const r of f.refs) queue.push(r.file);
        for (const m of metas[i]) if (m.type === 'SNAP_INCL' && m.params.ref) queue.push(canonicalName(m.params.ref));
      });
    }
  }

  private aliases = new Map<string, string>();
  /**
   * Give a file the connection data of another: an embedded copy of an
   * official part takes the official part's snaps (call before snaps(), and
   * preload the target).
   */
  alias(name: string, official: string): void {
    this.aliases.set(canonicalName(name), canonicalName(official));
    this.cache.delete(canonicalName(name));
    this.placed.delete(canonicalName(name));
  }

  /** True when a file has connection metas of its own: inline, or in the Shadow library (call preload first). */
  hasOwnData(name: string): boolean {
    const n = canonicalName(name);
    const f = this.resolver.get(n)?.file;
    return (f ? inlineMetas(f).length > 0 : false) || (this.shadow.get(n)?.length ?? 0) > 0;
  }

  /**
   * True when a file's connection metas are all its own inline snap lines and
   * none has a position (J17b): some tools drop `pos` and `ori` when they embed
   * a part, which leaves every snap at the part origin. A snap may also sit at
   * the origin by design, so this alone does not make the data wrong.
   */
  hasOnlyUnplacedData(name: string): boolean {
    const n = canonicalName(name);
    const f = this.resolver.get(n)?.file;
    const own = f ? inlineMetas(f).filter((m) => m.type !== 'SNAP_CLEAR') : [];
    return own.length > 0 && own.every((m) => !m.params.pos) && !this.shadow.get(n)?.length;
  }

  private placed = new Map<string, Snap[]>();
  /** Snaps of a part, with the gaps between its studs (call preload first). */
  snaps(name: string): Snap[] {
    const n = canonicalName(name);
    let hit = this.placed.get(n);
    if (!hit) this.placed.set(n, (hit = withGaps(this.collect(n))));
    return hit;
  }

  private collect(name: string, depth = 0): Snap[] {
    const n = canonicalName(name);
    const hit = this.cache.get(n);
    if (hit) return hit;
    const to = this.aliases.get(n);
    if (to && to !== n && depth <= 32) {
      const acc = this.collect(to, depth + 1);
      this.cache.set(n, acc);
      return acc;
    }
    if (depth > 32) return [];
    let acc: Snap[] = [];
    const f = this.resolver.get(n)?.file;
    if (f) {
      for (const r of f.refs) {
        for (const s of this.collect(r.file, depth + 1)) acc.push(transformSnap(s, r.matrix, scaleOf(s)));
      }
    }
    const metas = [...(f ? inlineMetas(f) : []), ...(this.shadow.get(n) ?? [])];
    for (const meta of metas) {
      if (meta.type === 'SNAP_CLEAR') {
        const id = meta.params.id;
        acc = id ? acc.filter((s) => s.id !== id) : [];
      } else if (meta.type === 'SNAP_INCL') {
        const ref = meta.params.ref;
        if (!ref) continue;
        const inc = this.collect(ref, depth + 1);
        const base = metaMatrix(meta.params);
        for (const off of gridOffsets(meta.params.grid)) {
          const o = apply(base, off[0], off[1], off[2]);
          const m = Float64Array.from(base);
          m[0] = o[0];
          m[1] = o[1];
          m[2] = o[2];
          for (const s of inc) acc.push(transformSnap(s, m, scaleOf(s)));
        }
      } else {
        for (const s of snapsFromMeta(meta, n)) {
          if (meta.params.scale) s.scale = meta.params.scale;
          acc.push(s);
        }
      }
    }
    acc = dedupeSnaps(acc);
    this.cache.set(n, acc);
    return acc;
  }

  /** True if the part or anything it includes carries any snap metas. */
  hasData(name: string): boolean {
    return this.snaps(name).length > 0;
  }
}

function withGaps(snaps: Snap[]): Snap[] {
  const gaps = studGaps(snaps);
  return gaps.length ? [...snaps, ...gaps] : snaps;
}

function scaleOf(s: Snap): string {
  return s.scale ?? 'none';
}

/** World-space snaps for a placed part. */
export function placeSnaps(snaps: Snap[], m: Mat): Snap[] {
  return snaps.map((s) => transformSnap(s, m, 'none'));
}


/**
 * Drop exact duplicates (same kind, gender, group, shape and pose), keeping the
 * first. Two connection patches that both add a hole the library file already
 * has, or a part that includes a hub through two paths, then count it once.
 */
export function dedupeSnaps(snaps: Snap[]): Snap[] {
  const r = (v: number) => (Math.round(v * 1000) / 1000 || 0).toFixed(3);
  const seen = new Set<string>();
  return snaps.filter((s) => {
    const key = [
      s.kind,
      s.gender,
      s.group ?? '',
      s.caps,
      s.scale ?? '',
      r(s.t0),
      ...s.origin.map(r),
      ...s.axis.map(r),
      s.secs.map((x) => `${x.shape}${r(x.radius)}/${r(x.length)}`).join(','),
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
