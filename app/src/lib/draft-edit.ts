/** Text edits a shared draft needs beyond swap.ts: a new model, an added part, and what changed in part terms. */
import { mapLines, modelFiles, parseLDraw, type LDrawDocument, type LDrawFile, type Mat, type RefLine } from '@alphabrick/core';
import { matrixText } from './edit.ts';
import { colorCode, SwapError } from './swap.ts';

/** A model with no parts yet. */
export function emptyModel(slug: string, title: string): string {
  return [`0 FILE ${slug}.ldr`, `0 ${title.replace(/\s+/g, ' ').trim() || slug}`, `0 Name: ${slug}.ldr`, '0 Author: AlphaBrick', ''].join('\n');
}

/** The text with one part added at the end of a model file (its last step) or of its step `step`, and the new line's number. */
export function addPartLine(text: string, file: string, part: string, color: number, matrix: Mat, step?: number): { text: string; line: number } {
  const { text: out, lines } = addPartLines(text, file, [{ part, color, matrix }], step);
  return { text: out, line: lines[0] };
}

/** The same for several parts, in order. */
export function addPartLines(text: string, file: string, parts: { part: string; color: number; matrix: Mat }[], step?: number): { text: string; lines: number[] } {
  const doc = parseLDraw(text);
  const f = doc.files.get(file);
  if (!f) throw new SwapError(`The model has no ${file}.`);
  const lines = text.split('\n');
  const starts = lines.flatMap((l, i) => (/^\s*0\s+FILE\s/.test(l) ? [{ i, name: l.trim().replace(/^0\s+FILE\s+/, '').trim().replace(/\\/g, '/').toLowerCase() }] : []));
  const k = starts.findIndex((s) => s.name === file);
  let end = k >= 0 && starts[k + 1] ? starts[k + 1].i : lines.length;
  while (end > 0 && /^\s*(0\s+NOFILE\b.*)?$/.test(lines[end - 1])) end--;
  if (step != null) {
    // the line that ends that step; the last step has none
    let at = Math.max(0, starts[k]?.i ?? 0);
    for (let n = 0; at < end && !(/^\s*0\s+(STEP|ROTSTEP)\b/.test(lines[at]) && n++ === step); ) at++;
    end = at;
  }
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
  /** Submodels that are new, gone or have another name. */
  made: Submodel[];
  gone: Submodel[];
  renamed: { from: string; to: string }[];
  /** The steps differ. */
  steps: boolean;
}
interface Submodel {
  name: string;
  title: string;
  refs: RefLine[];
}

/** Which parts are in which step, by number of parts. */
const stepShape = (f: LDrawFile) => f.lines.map((l) => (l.kind === 1 ? l.file : l.kind === 0 && /^(STEP|ROTSTEP)\b/.test(l.text) ? '|' : '')).join(' ');
const allRefs = (d: LDrawDocument) => [...d.files.values()].flatMap((f) => f.refs);
const sameRef = (a: RefLine, b: RefLine) => a.file === b.file && a.color === b.color && a.matrix.every((v, i) => Math.abs(v - b.matrix[i]) < 1e-6);

/** Which part lines differ between two versions of a model. */
export function partChanges(before: string, after: string): PartChanges {
  const map = mapLines(before, after);
  const [was, now] = [parseLDraw(before), parseLDraw(after)];
  const b = new Map(allRefs(now).map((r) => [r.line, r]));
  const only = (x: LDrawDocument, y: LDrawDocument) => modelFiles(x).filter((f) => f.name !== x.main && !y.files.has(f.name)).map((f) => ({ name: f.name, title: f.description || f.rawName, refs: f.refs }));
  const out: PartChanges = { added: [], removed: [], changed: [], made: only(now, was), gone: only(was, now), renamed: [], steps: false };
  for (const f of modelFiles(was)) {
    const g = now.files.get(f.name);
    if (g && f.description !== g.description) out.renamed.push({ from: f.description || f.rawName, to: g.description || g.rawName });
    if (g) out.steps ||= stepShape(f) !== stepShape(g);
  }
  for (const r of allRefs(was)) {
    const to = b.get(map.get(r.line) ?? -1);
    if (!to) out.removed.push(r);
    else {
      b.delete(to.line);
      if (r.file !== to.file && [...out.made, ...out.gone].some((m) => m.name === to.file || m.name === r.file)) {
        // a submodel where a part was, or the other way round: not the same thing changed
        out.removed.push(r);
        out.added.push(to);
      } else if (!sameRef(r, to)) out.changed.push({ before: r, after: to });
    }
  }
  out.added.push(...b.values());
  return out;
}

/** "add 2x 3001 (red); move 3020 (white); remove 3024 (black)", or '' when no part changed. Parts by number, or by `partName`. */
export function changeSummary(c: PartChanges, colorName: (code: number) => string, limit = 8, partName?: (part: string) => string): string {
  const groups = new Map<string, number>();
  let { added, removed } = c;
  // parts that only went into or out of a submodel are not added or removed, nor is the line that places it
  const settle = (sub: Submodel, inside: RefLine[], outside: RefLine[]): [RefLine[], RefLine[]] => {
    const [ins, outs] = [new Set(inside), new Set(outside)];
    for (const r of sub.refs) {
      const q = ins.has(r) ? [...outs].find((o) => o.file === r.file && (o.color === r.color || r.color === 16)) : undefined;
      if (q) {
        ins.delete(r);
        outs.delete(q);
      }
    }
    for (const r of ins) if (r.file === sub.name) ins.delete(r);
    for (const r of outs) if (r.file === sub.name) outs.delete(r);
    return [[...ins], [...outs]];
  };
  for (const s of c.made) [added, removed] = settle(s, added, removed);
  for (const s of c.gone) [removed, added] = settle(s, removed, added);
  const id = (r: RefLine) => partName?.(r.file) ?? r.file.replace(/\.(dat|ldr)$/, '');
  const color = (n: number) => colorName(n).replace(/_/g, ' ').toLowerCase();
  const add = (verb: string, what: string) => groups.set(`${verb}|${what}`, (groups.get(`${verb}|${what}`) ?? 0) + 1);
  for (const s of c.made) add('make submodel', `${s.title} (${s.refs.length} part${s.refs.length === 1 ? '' : 's'})`);
  for (const s of c.gone) add('take out submodel', s.title);
  for (const r of c.renamed) add('rename', `${r.from} -> ${r.to}`);
  for (const r of added) add('add', `${id(r)} (${color(r.color)})`);
  for (const { before: x, after: y } of c.changed) {
    if (x.file !== y.file) add('swap', `${id(x)} -> ${id(y)}`);
    else if (x.color !== y.color) add('color', `${id(x)} ${color(x.color)} -> ${color(y.color)}`);
    else add('move', `${id(x)} (${color(x.color)})`);
  }
  for (const r of removed) add('remove', `${id(r)} (${color(r.color)})`);
  if (!groups.size && c.steps) add('change', 'the steps');
  const all = [...groups].map(([k, n]) => {
    const [verb, what] = k.split('|');
    return `${verb} ${n > 1 ? `${n}x ` : ''}${what}`;
  });
  return all.length > limit ? `${all.slice(0, limit).join('; ')}; and ${all.length - limit} more` : all.join('; ');
}
