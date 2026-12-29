/** Text edits a shared draft needs beyond swap.ts: a new model, an added part, and what changed in part terms. */
import { mapLines, parseLDraw, type LDrawDocument, type Mat, type RefLine } from '@alphabrick/core';
import { matrixText } from './edit.ts';
import { colorCode, SwapError } from './swap.ts';

/** A model with no parts yet. */
export function emptyModel(slug: string, title: string): string {
  return [`0 FILE ${slug}.ldr`, `0 ${title.replace(/\s+/g, ' ').trim() || slug}`, `0 Name: ${slug}.ldr`, '0 Author: AlphaBrick', ''].join('\n');
}

/** The text with one part added at the end of a model file (its last step), and the new line's number. */
export function addPartLine(text: string, file: string, part: string, color: number, matrix: Mat): { text: string; line: number } {
  const { text: out, lines } = addPartLines(text, file, [{ part, color, matrix }]);
  return { text: out, line: lines[0] };
}

/** The same for several parts, in order. */
export function addPartLines(text: string, file: string, parts: { part: string; color: number; matrix: Mat }[]): { text: string; lines: number[] } {
  const doc = parseLDraw(text);
  const f = doc.files.get(file);
  if (!f) throw new SwapError(`The model has no ${file}.`);
  const lines = text.split('\n');
  const starts = lines.flatMap((l, i) => (/^\s*0\s+FILE\s/.test(l) ? [{ i, name: l.trim().replace(/^0\s+FILE\s+/, '').trim().replace(/\\/g, '/').toLowerCase() }] : []));
  const k = starts.findIndex((s) => s.name === file);
  let end = k >= 0 && starts[k + 1] ? starts[k + 1].i : lines.length;
  while (end > 0 && /^\s*(0\s+NOFILE\b.*)?$/.test(lines[end - 1])) end--;
  const eol = lines.length > 1 && lines[0].endsWith('\r') ? '\r' : '';
  lines.splice(end, 0, ...parts.map((p) => `1 ${colorCode(p.color)} ${matrixText(p.matrix)} ${p.part}${eol}`));
  if (end + parts.length === lines.length) lines.push('');
  return { text: lines.join('\n'), lines: parts.map((_, i) => end + 1 + i) };
}

export interface PartChanges {
  added: RefLine[];
  removed: RefLine[];
  /** The same line before and after, when its part, color or place differs. */
  changed: { before: RefLine; after: RefLine }[];
}

const allRefs = (d: LDrawDocument) => [...d.files.values()].flatMap((f) => f.refs);
const sameRef = (a: RefLine, b: RefLine) => a.file === b.file && a.color === b.color && a.matrix.every((v, i) => Math.abs(v - b.matrix[i]) < 1e-6);

/** Which part lines differ between two versions of a model. */
export function partChanges(before: string, after: string): PartChanges {
  const map = mapLines(before, after);
  const b = new Map(allRefs(parseLDraw(after)).map((r) => [r.line, r]));
  const out: PartChanges = { added: [], removed: [], changed: [] };
  for (const r of allRefs(parseLDraw(before))) {
    const to = b.get(map.get(r.line) ?? -1);
    if (!to) out.removed.push(r);
    else {
      b.delete(to.line);
      if (!sameRef(r, to)) out.changed.push({ before: r, after: to });
    }
  }
  out.added = [...b.values()];
  return out;
}

/** "add 2x 3001 (red); move 3020 (white); remove 3024 (black)", or '' when no part changed. Parts by number, or by `partName`. */
export function changeSummary(c: PartChanges, colorName: (code: number) => string, limit = 8, partName?: (part: string) => string): string {
  const groups = new Map<string, number>();
  const id = (r: RefLine) => partName?.(r.file) ?? r.file.replace(/\.(dat|ldr)$/, '');
  const color = (n: number) => colorName(n).replace(/_/g, ' ').toLowerCase();
  const add = (verb: string, what: string) => groups.set(`${verb}|${what}`, (groups.get(`${verb}|${what}`) ?? 0) + 1);
  for (const r of c.added) add('add', `${id(r)} (${color(r.color)})`);
  for (const { before: x, after: y } of c.changed) {
    if (x.file !== y.file) add('swap', `${id(x)} -> ${id(y)}`);
    else if (x.color !== y.color) add('color', `${id(x)} ${color(x.color)} -> ${color(y.color)}`);
    else add('move', `${id(x)} (${color(x.color)})`);
  }
  for (const r of c.removed) add('remove', `${id(r)} (${color(r.color)})`);
  const all = [...groups].map(([k, n]) => {
    const [verb, what] = k.split('|');
    return `${verb} ${n > 1 ? `${n}x ` : ''}${what}`;
  });
  return all.length > limit ? `${all.slice(0, limit).join('; ')}; and ${all.length - limit} more` : all.join('; ');
}
