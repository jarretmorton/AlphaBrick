/**
 * Part search and alternates for the picker, over data/part-index.json
 * (official LDraw parts: number, name, category; built by
 * scripts/build-part-index.ts and bundled as a lazy chunk).
 */

export interface PartEntry {
  /** LDraw id without .dat, lower case, e.g. "3023". */
  id: string;
  name: string;
  category: string;
}

export interface PartIndex {
  parts: PartEntry[];
  byId: Map<string, PartEntry>;
}

export function makeIndex(raw: { parts: Record<string, [string, string?]> }): PartIndex {
  const parts = Object.entries(raw.parts).map(([id, [name, cat]]) => ({ id, name, category: cat ?? name.split(' ')[0] }));
  return { parts, byId: new Map(parts.map((p) => [p.id, p])) };
}

let indexPromise: Promise<PartIndex | null> | null = null;
/** data/part-index.json, loaded once on first use (null when the build has none). */
export function loadPartIndex(): Promise<PartIndex | null> {
  if (!indexPromise) {
    const mods = import.meta.glob('../../../data/part-index.json', { import: 'default' }) as Record<string, () => Promise<{ parts: Record<string, [string, string?]> }>>;
    const f = Object.values(mods)[0];
    indexPromise = f ? f().then(makeIndex, () => null) : Promise.resolve(null);
  }
  return indexPromise;
}

/** "3023.dat" or "3023" → "3023". */
export function partId(part: string): string {
  return part.toLowerCase().replace(/\\/g, '/').replace(/^parts\//, '').replace(/\.dat$/, '');
}

/** Name of a part from the index, else null. */
export function indexName(index: PartIndex | null, part: string): string | null {
  return index?.byId.get(partId(part))?.name ?? null;
}

/** All words must match number, name or category (case-insensitive); exact number first. */
export function searchParts(index: PartIndex, query: string, limit = 40): PartEntry[] {
  const q = query.trim().toLowerCase().replace(/\.dat$/, '');
  // sizes ("1 x 2", "1x2") match as a whole, so "2" does not match part 3024
  const SIZE = /\d+(?:\.\d+)?(?:\s*x\s*\d+(?:\.\d+)?)+/g;
  const sizeRes = [...q.matchAll(SIZE)].map((m) => new RegExp(`(^|[^\\d.])${m[0].split(/\s*x\s*/).join(' x ').replace(/\./g, '\\.')}(?![\\d.]|\\s*x\\s*\\d)`));
  const words = q.replace(SIZE, ' ').split(/\s+/).filter(Boolean);
  if (!words.length && !sizeRes.length) return [];
  const hits: PartEntry[] = [];
  for (const p of index.parts) {
    const hay = `${p.id} ${p.name} ${p.category}`.toLowerCase();
    if (words.every((w) => hay.includes(w)) && sizeRes.every((r) => r.test(p.name.toLowerCase()))) hits.push(p);
  }
  const score = (p: PartEntry) => (p.id === q ? 0 : p.id.startsWith(q) ? 1 : p.name.toLowerCase().startsWith(q) ? 2 : 3);
  return hits.sort((a, b) => score(a) - score(b) || a.name.length - b.name.length || a.id.localeCompare(b.id, 'en', { numeric: true })).slice(0, limit);
}

/** Size words: "1 x 2", "2 x 2 x 3" → [[1,2],[2,2,3]]. */
export function sizes(name: string): number[][] {
  return [...name.matchAll(/\d+(?:\.\d+)?(?:\s*x\s*\d+(?:\.\d+)?)+/g)].map((m) => m[0].split(/\s*x\s*/).map(Number));
}

const STOP = new Set(['x', 'with', 'and', 'on', 'of', 'the', 'to', 'in', 'type', 'for']);
function words(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .replace(/\d+(?:\.\d+)?(?:\s*x\s*\d+(?:\.\d+)?)+/g, ' ')
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)),
  );
}

/** Mould family: 3794a, 3794b → 3794; 3001old → 3001. */
function family(id: string): string {
  return /^(\d+)/.exec(id)?.[1] ?? id;
}

export interface Suggestion extends PartEntry {
  /** Why it is suggested, in a few words. */
  why: string;
  score: number;
}

/** Not stud-compatible with System parts: suggested only for each other. */
const OTHER_SYSTEMS = /^(Duplo|Quatro|Primo|Mursten|Znap|Fabuland|Baby|Scala|Galidor|Clikits)\b/i;

/**
 * Parts like `part`, best first and mixed so one kind does not fill the
 * list: other parts with the same base number, the same category and size,
 * the same size as a plate, tile or brick, neighbouring sizes, the same
 * category, and the closest names. Name-based only: it proposes; the 3D
 * preview and the check judge.
 */
export function suggestAlternates(index: PartIndex, part: string, limit = 8): Suggestion[] {
  const id = partId(part);
  const self = index.byId.get(id);
  if (!self) return [];
  const sw = words(self.name);
  const s0 = sizes(self.name)[0];
  const selfOther = OTHER_SYSTEMS.test(self.name);
  const BASIC = ['Plate', 'Tile', 'Brick'];
  const buckets: Suggestion[][] = Array.from({ length: 7 }, () => []);
  for (const p of index.parts) {
    if (p.id === id || OTHER_SYSTEMS.test(p.name) !== selfOther) continue;
    const pw = words(p.name);
    let common = 0;
    for (const w of pw) if (sw.has(w)) common++;
    // shared words count for it; words the candidate adds count against it
    const sim = common / Math.max(1, sw.size) - 0.8 * (pw.size - common);
    const ps = sizes(p.name)[0];
    const sameSize = !!(s0 && ps && s0.length === ps.length && s0.every((v, i) => v === ps[i]));
    const near = !!(s0 && ps && !sameSize && s0.length === ps.length && s0.reduce((d, v, i) => d + Math.abs(v - ps[i]), 0) <= 2);
    const sameCat = p.category === self.category;
    let b: number;
    let why: string;
    if (/^\d/.test(id) && family(p.id) === family(id)) [b, why] = [0, 'same base number'];
    else if (sameCat && sameSize) [b, why] = [1, `same size ${self.category.toLowerCase()}`];
    else if (sameSize && BASIC.includes(p.category) && BASIC.includes(self.category)) [b, why] = [2, `same size ${p.category.toLowerCase()}`];
    else if (sameCat && near) [b, why] = [3, 'nearby size'];
    else if (sameSize) [b, why] = [4, 'same size'];
    else if (sameCat && sim > -0.5) [b, why] = [5, 'same category'];
    else if (common && sim > 0.3) [b, why] = [6, 'similar name'];
    else continue;
    buckets[b].push({ ...p, why, score: sim });
  }
  for (const l of buckets) l.sort((a, c) => c.score - a.score || a.name.length - c.name.length);
  // round-robin over the buckets, in order, so each kind gets a place
  const out: Suggestion[] = [];
  for (let i = 0; out.length < limit && buckets.some((l) => l.length > i); i++)
    for (const l of buckets) if (l[i] && out.length < limit) out.push(l[i]);
  return out;
}

/**
 * Official ids a Studio/BrickLink or unknown part name may stand for, most
 * specific first: without the "bl_" prefix, then without a print or pattern
 * suffix ("bl_3626cpb1004" → "3626cpb1004", "3626c"). Only ids in the index.
 */
export function baseCandidates(index: PartIndex | null, part: string): string[] {
  const id = partId(part).replace(/^bl_/, '');
  const tries = [id, id.replace(/(?:pb|pr|pat|px|pc)\d+[a-z0-9]*$/, ''), id.replace(/p[0-9a-z]{2,4}$/, '')];
  const out: string[] = [];
  for (const t of tries) if (t && t !== partId(part) && !out.includes(t) && index?.byId.has(t)) out.push(t);
  return out;
}
