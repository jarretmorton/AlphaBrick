/**
 * Line edits made in the app: swap a part (keeping color, position and
 * rotation), rotate or move it (a new matrix), or delete it. The app shows
 * models from packed.mpd, but saves to model.mpd, so an edit remembers each
 * line by file and ordinal (packing keeps a model file's lines in order) and
 * is checked against model.mpd's own line before anything is written.
 */
import { setFolder } from './folders.ts';
import { normalizeName, parseLDraw, type LDrawDocument, type Mat, type RefLine } from '@alphabrick/core';
import { matrixText } from './edit.ts';
import { partId } from './part-index.ts';

/** One type 1 line to change, as it was in the model when the swap was made. */
export interface SwapTarget {
  /** Model file holding the line (normalised name). */
  file: string;
  /** Whether that file is the document's main model. */
  main: boolean;
  /** Index among the file's type 1 lines. */
  ordinal: number;
  color: number;
  matrix: Mat;
  /** Part before the swap, normalised ("3023.dat"). */
  from: string;
}

export interface Swap {
  targets: SwapTarget[];
  /** New part, normalised ("3623.dat"). */
  to: string;
}

export class SwapError extends Error {}

/** "3623" or "3623.DAT" → "3623.dat". */
export function partFile(id: string): string {
  return `${partId(id)}.dat`;
}

const REF_RE = /^(\s*1(?:\s+\S+){13}\s+)(.*?)(\s*)$/;

/** A type 1 line with its part replaced; everything else as it was. */
export function setLinePart(line: string, part: string): string {
  const m = REF_RE.exec(line);
  if (!m) throw new SwapError(`not a type 1 line: ${line.slice(0, 60)}`);
  return `${m[1]}${part}${m[3]}`;
}

/** Targets for refs of a parsed document (the one the app shows). */
export function targetsFor(doc: LDrawDocument, refs: { file: string; ref: RefLine }[]): SwapTarget[] {
  return refs.map(({ file, ref }) => {
    const f = doc.files.get(file);
    const ordinal = f ? f.refs.indexOf(ref) : -1;
    if (ordinal < 0) throw new SwapError(`line ${ref.line} is not in ${file}`);
    return { file, main: file === doc.main, ordinal, color: ref.color, matrix: ref.matrix, from: ref.file };
  });
}

const sameMatrix = (a: Mat, b: Mat) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
const sameRef = (r: RefLine, t: SwapTarget) => normalizeName(r.file) === normalizeName(t.from) && r.color === t.color && sameMatrix(r.matrix, t.matrix);

/** One line as it should end up: a part and matrix, or gone. Color is kept. */
export interface LineEdit {
  target: SwapTarget;
  part: string;
  matrix: Mat;
  deleted: boolean;
  /** New color code; absent or equal to target.color when unchanged. */
  color?: number;
}

/** Whether an edit changes the line's color. */
export const colorChanged = (e: LineEdit) => !e.deleted && e.color != null && e.color !== e.target.color;

/** A type 1 line with a new color code; everything else kept as written. */
export function setLineColor(line: string, color: number): string {
  const m = /^(\s*1\s+)(\S+)/.exec(line);
  if (!m) throw new SwapError(`not a type 1 line: ${line.slice(0, 60)}`);
  return `${m[1]}${colorCode(color)}${line.slice(m[0].length)}`;
}

/** LDraw writes direct colors as 0x2RRGGBB; codes stay decimal. */
export const colorCode = (c: number) => (c >= 0x2000000 ? `0x${c.toString(16).toUpperCase()}` : String(c));

/** A type 1 line rewritten with a new matrix and part; color, leading space and line ending kept. */
export function setLine(line: string, part: string, matrix: Mat): string {
  const m = /^(\s*)1\s+(\S+)(?:\s+\S+){12}\s+.*?(\s*)$/.exec(line);
  if (!m) throw new SwapError(`not a type 1 line: ${line.slice(0, 60)}`);
  return `${m[1]}1 ${m[2]} ${matrixText(matrix)} ${part}${m[3]}`;
}

/**
 * Model.mpd text with the edits applied. Each target is found by file and
 * ordinal and must still hold the same part, color and placement; if the
 * line moved (model.mpd edited since packed.mpd was made) the one line that
 * matches exactly is used, and if none or several do, nothing is changed.
 * A line whose matrix is unchanged keeps its exact text except the part.
 */
export function applyEdits(modelText: string, edits: LineEdit[], name = 'model.mpd'): { text: string; lines: number[]; removed: number[] } {
  const doc = parseLDraw(modelText, name);
  const lines = modelText.split('\n');
  const changed: number[] = [];
  const removed = new Set<number>();
  for (const e of edits) {
    const t = e.target;
    const f = doc.files.get(t.main ? doc.main : t.file);
    if (!f) throw new SwapError(`model.mpd has no ${t.file}: it changed since this view was loaded. Reload and try again.`);
    let ref: RefLine | undefined = f.refs[t.ordinal];
    if (!ref || !sameRef(ref, t)) {
      const hits = f.refs.filter((r) => sameRef(r, t));
      if (hits.length !== 1)
        throw new SwapError(`${t.from.replace(/\.dat$/, '')} in ${t.file} is not where it was in model.mpd (it changed since this view was loaded). Reload and try again.`);
      ref = hits[0];
    }
    if (changed.includes(ref.line) || removed.has(ref.line)) continue;
    const i = ref.line - 1;
    if (e.deleted) removed.add(ref.line);
    else {
      lines[i] = sameMatrix(e.matrix, t.matrix) ? setLinePart(lines[i], e.part) : setLine(lines[i], e.part, e.matrix);
      if (colorChanged(e)) lines[i] = setLineColor(lines[i], e.color!);
      changed.push(ref.line);
    }
  }
  const text = lines.filter((_, i) => !removed.has(i + 1)).join('\n');
  return { text, lines: changed.sort((a, b) => a - b), removed: [...removed].sort((a, b) => a - b) };
}

const swapEdits = (swaps: Swap[]): LineEdit[] => swaps.flatMap((s) => s.targets.map((t) => ({ target: t, part: s.to, matrix: t.matrix, deleted: false })));

/** Model.mpd text with part swaps applied (part changes only). */
export function applySwaps(modelText: string, swaps: Swap[], name = 'model.mpd'): { text: string; lines: number[] } {
  const r = applyEdits(modelText, swapEdits(swaps), name);
  return { text: r.text, lines: r.lines };
}

export type EditKind = 'delete' | 'swap' | 'move' | 'rotate' | 'move+rotate' | 'swap+move' | 'color' | 'none';

/** What an edit does, for the commit message and the save bar. */
export function editKind(e: LineEdit): EditKind {
  if (e.deleted) return 'delete';
  const swapped = normalizeName(e.part) !== normalizeName(e.target.from);
  const moved = !sameMatrix(e.matrix, e.target.matrix);
  if (swapped && moved) return 'swap+move';
  if (swapped) return 'swap';
  if (!moved) return colorChanged(e) ? 'color' : 'none';
  const shifted = [0, 1, 2].some((i) => Math.abs(e.matrix[i] - e.target.matrix[i]) > 1e-6);
  const rotated = [3, 4, 5, 6, 7, 8, 9, 10, 11].some((i) => Math.abs(e.matrix[i] - e.target.matrix[i]) > 1e-6);
  return rotated ? (shifted ? 'move+rotate' : 'rotate') : 'move';
}

/**
 * "alphy: swap 2x 3023 -> 3004 (white); delete 4593 (black); move 15573 (light bluish grey)":
 * edits grouped by kind, part and new part. Color names come from the caller.
 */
export function editMessage(slug: string, edits: LineEdit[], colorName: (code: number) => string, prefix = ''): string {
  return `${slug}: ${prefix}${editSummary(edits, colorName)}`;
}

export function editSummary(edits: LineEdit[], colorName: (code: number) => string): string {
  const groups = new Map<string, LineEdit[]>();
  const add = (key: string, e: LineEdit) => groups.set(key, [...(groups.get(key) ?? []), e]);
  for (const e of edits) {
    const k = editKind(e);
    if (k !== 'none' && k !== 'color') add(`${k}|${e.target.from}|${k.startsWith('swap') ? e.part : ''}`, e);
    // a color change is listed on its own, under the part the line ends with
    if (colorChanged(e)) add(`color|${e.part}|${e.target.color}|${e.color}`, e);
  }
  const id = (p: string) => p.replace(/\.dat$/, '');
  const name = (c: number) => colorName(c).replace(/_/g, ' ').toLowerCase();
  return [...groups.entries()]
    .map(([key, list]) => {
      const [k, from, to] = key.split('|');
      if (k === 'color') return `color ${id(from)} ${name(Number(to))} -> ${name(Number(key.split('|')[3]))}${list.length > 1 ? ` ×${list.length}` : ''}`;
      const n = list.length > 1 ? `${list.length}x ` : '';
      const cols = [...new Set(list.map((e) => colorName(e.target.color).toLowerCase()))].join(', ');
      return `${k === 'swap+move' ? 'swap and move' : k === 'move+rotate' ? 'move and rotate' : k} ${n}${id(from)}${to ? ` -> ${id(to)}` : ''} (${cols})`;
    })
    .join('; ');
}

/** "rover: swap 2x 3023 -> 3623 (white)". */
export function swapMessage(slug: string, swaps: Swap[], colorName: (code: number) => string, prefix = ''): string {
  return editMessage(slug, swapEdits(swaps), colorName, prefix);
}

// ---- where to save -----------------------------------------------------------

export interface SaveInfo {
  locked?: boolean;
  /** build.yaml sources: */
  sources?: string[];
}

/**
 * Imported models are never overwritten (DECISIONS J2): a source that is a
 * URL or a model file (Studio .io, .ldr, .mpd, .lxf) marks one. Photos are
 * not imports, and neither is an earlier version (models/<slug>).
 */
export function isImported(info: SaveInfo): boolean {
  return (info.sources ?? []).some((s) => !/^models\//.test(s) && (/^[a-z]+:\/\//i.test(s) || /\.(io|ldr|mpd|lxf|lxfml|dat)$/i.test(s)));
}

/** Save over model.mpd, or as a new draft folder (locked or imported models). */
export function saveMode(info: SaveInfo): { mode: 'in-place' } | { mode: 'new-version'; reason: string } {
  if (info.locked) return { mode: 'new-version', reason: 'This model is locked' };
  if (isImported(info)) return { mode: 'new-version', reason: 'This model was imported, and imported files are never overwritten' };
  return { mode: 'in-place' };
}

/** First free <slug>-v2, -v3, ... ("rover-v2" → "rover-v3"). */
export function nextVersionSlug(slug: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  const m = /^(.*)-v(\d+)$/.exec(slug);
  const base = m ? m[1] : slug;
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) if (!taken.has(`${base}-v${n}`)) return `${base}-v${n}`;
}

/**
 * build.yaml for a new version: draft, unlocked, sources pointing at the
 * original; pool and folder kept (the original's folder: line, else `folder`,
 * the folder folders.yaml lists a locked original in).
 */
export function versionBuildYaml(original: string | null, slug: string, title: string | undefined, summary: string, date: string, folder?: string | null): string {
  const lines = original?.split(/\r?\n/) ?? [];
  const pool = lines.find((l) => /^pool:/.test(l)) ?? 'pool: []';
  const own = lines.find((l) => /^folder:/.test(l));
  const t = `${title ?? slug} (new version)`;
  return [
    `title: ${JSON.stringify(t)}`,
    'status: draft          # draft | ready',
    'locked: false          # true: Claude may not edit',
    ...(own ? [own] : folder ? [setFolder('', folder).replace(/^\n|\n$/g, '')] : []),
    pool,
    `sources: ["models/${slug}"]`,
    'notes: |',
    `  New version of models/${slug}, saved from the app on ${date}.`,
    `  ${summary}`,
    '',
  ].join('\n');
}

// ---- build.yaml alternates --------------------------------------------------

/**
 * `alternates:` in build.yaml: per part, the replacements whoever built the
 * model would try first, best first, each with an optional note:
 *
 *   alternates:
 *     "3023": ["3024 plate 1 x 1", "3004 brick 1 x 2: taller legs"]
 *
 * Keys and entries start with a part number; the rest is the note.
 */
export function readAlternates(yaml: string): Map<string, { part: string; note: string }[]> {
  const out = new Map<string, { part: string; note: string }[]>();
  const lines = yaml.split(/\r?\n/);
  const i = lines.findIndex((l) => /^alternates:\s*(#.*)?$/.test(l));
  if (i < 0) return out;
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j];
    if (!l.trim() || /^\s*#/.test(l)) continue;
    if (!/^\s/.test(l)) break;
    const m = /^\s+["']?([^"':]+?)["']?\s*:\s*\[(.*)\]\s*(#.*)?$/.exec(l);
    if (!m) continue;
    const items = [...m[2].matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,\s][^,]*)/g)].map((x) => (x[1] ?? x[2] ?? x[3]).trim()).filter(Boolean);
    out.set(
      partId(m[1].trim()),
      items.map((s) => {
        const [, part, note] = /^(\S+?)(?:\.dat)?(?:[\s:,-]+(.*))?$/i.exec(s) ?? [, s, ''];
        return { part: partId(part!), note: (note ?? '').trim() };
      }),
    );
  }
  return out;
}

/** build.yaml sources: (a one-line flow list or a block list). */
export function readSources(yaml: string): string[] {
  const lines = yaml.split(/\r?\n/);
  const i = lines.findIndex((l) => /^sources:/.test(l));
  if (i < 0) return [];
  const rest = lines[i].slice(8).replace(/\s+#.*$/, '').trim();
  const unq = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2');
  if (rest.startsWith('['))
    return rest
      .slice(1, rest.lastIndexOf(']'))
      .split(',')
      .map(unq)
      .filter(Boolean);
  const out: string[] = [];
  for (let j = i + 1; j < lines.length && /^\s+-\s/.test(lines[j]); j++) out.push(unq(lines[j].replace(/^\s+-\s/, '')));
  return out;
}
