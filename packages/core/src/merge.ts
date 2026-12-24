/**
 * Three-way merge of LDraw model text by part, for a draft two people edit at
 * once (Jarret in the app, Claude through `brick draft`). Changes to different
 * parts are combined. When both sides changed the same line, one side's
 * version is kept and the clash is reported, never settled silently.
 *
 * Lines are matched inside each `0 FILE` section by a diff, then a changed
 * type 1 line is paired with its old self when it still has the same part and
 * color, or the same place. A line that cannot be paired counts as removed
 * and added, so nothing is lost: at worst both versions stay and overlap.
 */
import { normalizeName } from './parse.ts';

export interface MergeConflict {
  /** Model file (0 FILE name, normalised); '' before the first 0 FILE. */
  file: string;
  kind: 'part' | 'text';
  /** The line before either change, and on each side (null: removed there). */
  base: string;
  mine: string | null;
  theirs: string | null;
}

export interface MergeResult {
  text: string;
  conflicts: MergeConflict[];
}

interface Section {
  key: string;
  lines: string[];
  /** 0-based index of the first line in the whole text. */
  at: number;
}

/** What a line says, whatever its spacing or number format. */
function lineKey(line: string): string {
  const t = line.trim();
  if (t[0] !== '1' || !/^1\s/.test(t)) return t.replace(/\s+/g, ' ');
  const tok = t.split(/\s+/);
  if (tok.length < 15) return tok.join(' ');
  const num = (s: string) => {
    const v = Number(s);
    return Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6 || 0) : s;
  };
  return `1 ${tok[1].toLowerCase()} ${tok.slice(2, 14).map(num).join(' ')} ${normalizeName(tok.slice(14).join(' '))}`;
}

const isPart = (key: string) => key.startsWith('1 ');

function split(text: string): Section[] {
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const out: Section[] = [];
  const seen = new Map<string, number>();
  let cur: Section | null = null;
  lines.forEach((l, i) => {
    const m = /^\s*0\s+FILE\s+(.+?)\s*$/.exec(l);
    if (m || !cur) {
      const name = m ? normalizeName(m[1]) : '';
      const n = seen.get(name) ?? 0;
      seen.set(name, n + 1);
      cur = { key: n ? `${name}#${n}` : name, lines: [], at: i };
      out.push(cur);
    }
    cur.lines.push(l);
  });
  return out;
}

/** Matching pairs of a longest common subsequence (Myers), or null when the two differ too much to afford it. */
function lcs(a: string[], b: string[], maxD = 1200): [number, number][] | null {
  const n = a.length;
  const m = b.length;
  const off = maxD + 1;
  const v = new Int32Array(2 * off + 1);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= Math.min(maxD, n + m); d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return backtrack(trace, d, n, m);
    }
  }
  return null;
}

function backtrack(trace: Int32Array[], dEnd: number, n: number, m: number): [number, number][] {
  const out: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = dEnd; d >= 0; d--) {
    const at = (k: number) => trace[d][k + d + 1];
    const k = x - y;
    const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = d === 0 ? 0 : at(pk);
    const py = d === 0 ? 0 : px - pk;
    while (x > px && y > py) out.push([--x, --y]);
    x = px;
    y = py;
  }
  return out.reverse();
}

/** The fallback for two very different texts: equal lines paired in order, keeping the longest run that does not cross. */
function roughMatch(a: string[], b: string[]): [number, number][] {
  const where = new Map<string, number[]>();
  b.forEach((k, j) => where.get(k)?.push(j) ?? where.set(k, [j]));
  const used = new Map<string, number>();
  const pairs: [number, number][] = [];
  a.forEach((k, i) => {
    const n = used.get(k) ?? 0;
    const j = where.get(k)?.[n];
    if (j == null) return;
    used.set(k, n + 1);
    pairs.push([i, j]);
  });
  const tails: number[] = [];
  const prev = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], p) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < j) lo = mid + 1;
      else hi = mid;
    }
    if (lo) prev[p] = tails[lo - 1];
    tails[lo] = p;
  });
  const out: [number, number][] = [];
  for (let p = tails.at(-1) ?? -1; p >= 0; p = prev[p]) out.push(pairs[p]);
  return out.reverse();
}

type How = 'same' | 'changed' | 'moved' | 'deleted';
interface Alignment {
  /** Per base line: what became of it, and its index on the other side (-1 when deleted). */
  how: How[];
  to: number[];
  /** Per other line: the base line it came from, or -1 when it is new. */
  from: number[];
}

function closeness(a: string, b: string): number {
  const x = a.split(' ');
  const y = b.split(' ');
  const part = x.slice(14).join(' ') === y.slice(14).join(' ');
  const color = x[1] === y[1];
  const place = x[2] === y[2] && x[3] === y[3] && x[4] === y[4];
  // the same part in the same color, or anything standing in the same place
  if (!place && !(part && color)) return -1;
  const d = Math.hypot(Number(x[2]) - Number(y[2]), Number(x[3]) - Number(y[3]), Number(x[4]) - Number(y[4]));
  return (part ? 3 : 0) + (color ? 1 : 0) + (place ? 3 : 0) + 1 / (1 + (d || 0));
}

function align(a: string[], b: string[]): Alignment {
  const how = new Array<How>(a.length).fill('deleted');
  const to = new Array<number>(a.length).fill(-1);
  const from = new Array<number>(b.length).fill(-1);
  const link = (i: number, j: number, h: How) => {
    how[i] = h;
    to[i] = j;
    from[j] = i;
  };
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) link(s, s++, 'same');
  let ea = a.length;
  let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) link(--ea, --eb, 'same');
  const ma = a.slice(s, ea);
  const mb = b.slice(s, eb);
  for (const [i, j] of lcs(ma, mb) ?? roughMatch(ma, mb)) link(s + i, s + j, 'same');
  // the same part line somewhere else in the file: moved, not removed and added
  const loose = new Map<string, number[]>();
  for (let j = s; j < eb; j++) if (from[j] < 0 && isPart(b[j])) loose.get(b[j])?.push(j) ?? loose.set(b[j], [j]);
  for (let i = s; i < ea; i++) {
    const j = to[i] < 0 ? loose.get(a[i])?.shift() : undefined;
    if (j != null) link(i, j, 'moved');
  }
  // between two unchanged lines: pair each changed part line with its old self
  let i = s;
  let j = s;
  while (i < ea || j < eb) {
    const gone: number[] = [];
    const come: number[] = [];
    for (; i < ea && how[i] !== 'same'; i++) if (how[i] === 'deleted' && isPart(a[i])) gone.push(i);
    const stop = i < ea ? to[i] : eb;
    for (; j < stop; j++) if (from[j] < 0 && isPart(b[j])) come.push(j);
    if (gone.length && come.length && gone.length * come.length < 250_000) {
      const cand: [number, number, number][] = [];
      for (const x of gone) for (const y of come) {
        const c = closeness(a[x], b[y]);
        if (c >= 0) cand.push([c, x, y]);
      }
      cand.sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2]);
      for (const [, x, y] of cand) if (to[x] < 0 && from[y] < 0) link(x, y, 'changed');
    }
    i++;
    j++;
  }
  return { how, to, from };
}

/** New lines of one side, by the base line they follow (-1: before the first). */
function inserts(al: Alignment, lines: string[]): Map<number, { text: string; base: number }[]> {
  const out = new Map<number, { text: string; base: number }[]>();
  let slot = -1;
  al.from.forEach((i, j) => {
    if (i >= 0 && al.how[i] !== 'moved') slot = Math.max(slot, i);
    else out.get(slot)?.push({ text: lines[j], base: i }) ?? out.set(slot, [{ text: lines[j], base: i }]);
  });
  return out;
}

function mergeSection(file: string, base: string[], mine: string[], theirs: string[], prefer: 'mine' | 'theirs', conflicts: MergeConflict[]): string[] {
  const keys = (l: string[]) => l.map(lineKey);
  const [kb, km, kt] = [keys(base), keys(mine), keys(theirs)];
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((k, i) => k === y[i]);
  if (same(kb, km)) return theirs;
  if (same(kb, kt) || same(km, kt)) return mine;
  const am = align(kb, km);
  const at = align(kb, kt);
  /** What each base line ends up as (null: gone). */
  const final = base.map((line, i): string | null => {
    const m = am.how[i];
    const t = at.how[i];
    const text = (h: How, al: Alignment, lines: string[]) => (h === 'deleted' ? null : h === 'changed' ? lines[al.to[i]] : line);
    const mt = text(m, am, mine);
    const tt = text(t, at, theirs);
    const touched = (h: How) => h === 'changed' || h === 'deleted';
    if (!touched(m)) return tt;
    if (!touched(t)) return mt;
    if (mt == null && tt == null) return null;
    if (mt != null && tt != null && lineKey(mt) === lineKey(tt)) return mt;
    conflicts.push({ file, kind: isPart(kb[i]) ? 'part' : 'text', base: line.trim(), mine: mt?.trim() ?? null, theirs: tt?.trim() ?? null });
    return prefer === 'mine' ? mt : tt;
  });
  const [first, second] = prefer === 'mine' ? [am, at] : [at, am];
  /** A moved line goes where the preferred side put it, else where the other did. */
  const movedBy = base.map((_, i) => (first.how[i] === 'moved' ? first : second.how[i] === 'moved' ? second : null));
  const im = inserts(am, mine);
  const it = inserts(at, theirs);
  const out: string[] = [];
  /** Parts one side added, so the same part added by both appears once. */
  const added = new Map<string, number>();
  for (const l of it.values()) for (const x of l) if (x.base < 0 && isPart(lineKey(x.text))) added.set(lineKey(x.text), (added.get(lineKey(x.text)) ?? 0) + 1);
  for (let i = -1; i < base.length; i++) {
    if (i >= 0 && !movedBy[i] && final[i] != null) out.push(final[i]!);
    const put = (list: { text: string; base: number }[], al: Alignment) => {
      for (const x of list) {
        if (x.base < 0) out.push(x.text);
        else if (movedBy[x.base] === al && final[x.base] != null) out.push(final[x.base]!);
      }
    };
    const t = it.get(i) ?? [];
    let m = im.get(i) ?? [];
    // both added the same text here (a step, a header): once is enough
    let n = 0;
    while (n < m.length && n < t.length && m[n].base < 0 && t[n].base < 0 && !isPart(lineKey(m[n].text)) && lineKey(m[n].text) === lineKey(t[n].text)) n++;
    m = m.slice(n).filter((x) => {
      const k = lineKey(x.text);
      const left = x.base < 0 ? (added.get(k) ?? 0) : 0;
      if (left) added.set(k, left - 1);
      return !left;
    });
    put(t, at);
    put(m, am);
  }
  return out;
}

/**
 * Merge two edited copies of `base`. Where both changed the same line, the
 * `prefer` side's version is kept and the clash is listed in `conflicts`.
 */
export function mergeModels(base: string, mine: string, theirs: string, prefer: 'mine' | 'theirs' = 'mine'): MergeResult {
  const conflicts: MergeConflict[] = [];
  if (mine === theirs || base === theirs) return { text: mine, conflicts };
  if (base === mine) return { text: theirs, conflicts };
  const end = /\n$/.test(mine) || /\n$/.test(theirs) ? '\n' : '';
  const sections = (t: string) => new Map((t.trim() === '' ? [] : split(t.replace(/[\r\n]+$/, ''))).map((s) => [s.key, s.lines]));
  const [b, m, t] = [sections(base), sections(mine), sections(theirs)];
  const out: string[] = [];
  for (const key of new Set([...b.keys(), ...t.keys(), ...m.keys()])) {
    const [sb, sm, st] = [b.get(key), m.get(key), t.get(key)];
    if (sb && (!sm || !st)) {
      // one side dropped the whole submodel: it goes, unless the other side changed it meanwhile
      const kept = sm ?? st;
      if (!kept || (kept.length === sb.length && kept.every((l, i) => lineKey(l) === lineKey(sb[i])))) continue;
      conflicts.push({ file: key, kind: 'text', base: sb[0].trim(), mine: sm ? sm[0].trim() : null, theirs: st ? st[0].trim() : null });
      out.push(...kept);
    } else out.push(...mergeSection(key, sb ?? [], sm ?? [], st ?? [], prefer, conflicts));
  }
  return { text: out.join('\n') + end, conflicts };
}

/**
 * Where each line of `before` is in `after` (1-based line numbers): unchanged,
 * changed in place or moved within its model file. Removed lines are absent.
 */
export function mapLines(before: string, after: string): Map<number, number> {
  const out = new Map<number, number>();
  const b = new Map(split(after).map((s) => [s.key, s]));
  for (const s of split(before)) {
    const o = b.get(s.key);
    if (!o) continue;
    align(s.lines.map(lineKey), o.lines.map(lineKey)).to.forEach((j, i) => {
      if (j >= 0) out.set(s.at + i + 1, o.at + j + 1);
    });
  }
  return out;
}
