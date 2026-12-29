/**
 * Text edits for submodels and steps in a shared draft: parts made into a
 * submodel and back, and steps added, joined, reordered and filled. Each keeps
 * track of where every old line went, so the page keeps its parts selected.
 */
import { isSubmodel, mul, parseLDraw, type LDrawDocument, type LDrawFile, type RefLine } from '@alphabrick/core';
import { matrixText, scale, tidy, translation } from './edit.ts';
import { colorCode, SwapError } from './swap.ts';

export interface TextEdit {
  text: string;
  /** Old line numbers to new ones; lines that are gone are absent. */
  lines: Map<number, number>;
  /** The lines to select after it. */
  pick: number[];
  /** The step those are in, or the step to show. */
  step: number;
}

/** A line of the text, and the line number it had before. */
interface Row {
  t: string;
  old?: number;
}
interface Section {
  file: LDrawFile;
  before: Row[];
  /** The file's header, up to its first part or step. */
  head: Row[];
  steps: Row[][];
  /** The line that ends each step but the last. */
  ends: Row[];
  /** Blank lines before the next file. */
  tail: Row[];
  after: Row[];
}

const isStep = (r: Row) => /^\s*0\s+(STEP|ROTSTEP)\b/.test(r.t);
const isPart = (r: Row) => /^\s*1\s/.test(r.t);
const isFile = (r: Row) => /^\s*0\s+FILE\s/.test(r.t);
const isBlank = (r: Row) => /^\s*(0\s+NOFILE\b.*)?$/.test(r.t);
const fileOf = (r: Row) => r.t.trim().replace(/^0\s+FILE\s+/, '').trim().replace(/\\/g, '/').toLowerCase();
const rowsOf = (text: string): Row[] => text.split('\n').map((t, i) => ({ t: t.replace(/\r$/, ''), old: i + 1 }));

function open(rows: Row[], doc: LDrawDocument, name: string): Section {
  const file = doc.files.get(name);
  const from = rows.findIndex((r) => isFile(r) && fileOf(r) === name);
  if (!file || from < 0) throw new SwapError(`The model has no ${name}.`);
  let to = rows.findIndex((r, i) => i > from && isFile(r));
  if (to < 0) to = rows.length;
  let end = to;
  while (end > from + 1 && isBlank(rows[end - 1])) end--;
  let body = from + 1;
  while (body < end && !isPart(rows[body]) && !isStep(rows[body])) body++;
  const steps: Row[][] = [[]];
  const ends: Row[] = [];
  for (const r of rows.slice(body, end)) {
    if (isStep(r)) {
      ends.push(r);
      steps.push([]);
    } else steps.at(-1)!.push(r);
  }
  return { file, before: rows.slice(0, from), head: rows.slice(from, body), steps, ends, tail: rows.slice(end, to), after: rows.slice(to) };
}

const close = (s: Section): Row[] => [...s.before, ...s.head, ...s.steps.flatMap((x, i) => (i < s.ends.length ? [...x, s.ends[i]] : x)), ...s.tail, ...s.after];

function done(before: string, rows: Row[], picked: Row[], step: number): TextEdit {
  const eol = /\r\n/.test(before) ? '\r\n' : '\n';
  const lines = new Map<number, number>();
  rows.forEach((r, i) => r.old && lines.set(r.old, i + 1));
  return { text: rows.map((r) => r.t).join(eol), lines, pick: picked.map((r) => rows.indexOf(r) + 1), step };
}

/** Steps that lost their last part go; ones that were empty already stay. */
function dropEmptied(s: Section, had: boolean[]) {
  for (let i = s.steps.length - 1; i >= 0; i--) {
    if (!had[i] || s.steps[i].some(isPart) || s.steps.length < 2) continue;
    // notes in the step stay, with the step before or after
    const into = i ? s.steps[i - 1] : s.steps[1];
    if (i) into.push(...s.steps[i]);
    else into.unshift(...s.steps[i]);
    s.steps.splice(i, 1);
    s.ends.splice(Math.min(i, s.ends.length - 1), 1);
  }
}

const stepWith = (s: Section, r: Row) => s.steps.findIndex((x) => x.includes(r));

function pickRows(s: Section, lines: number[]): Row[] {
  const want = new Set(lines);
  const out = s.steps.flat().filter((r) => isPart(r) && r.old && want.has(r.old));
  if (!out.length) throw new SwapError('Those parts are no longer in the model.');
  return out;
}

const refAt = (s: Section, r: Row): RefLine => s.file.refs.find((x) => x.line === r.old)!;
const partLine = (color: string | number, m: RefLine['matrix'], file: string) => `1 ${color} ${matrixText(tidy(m))} ${file}`;
const oneLine = (title: string) => title.replace(/\s+/g, ' ').trim();

/** Every line in the model that places this file. */
export function usesOf(doc: LDrawDocument, name: string): number {
  return [...doc.files.values()].reduce((n, f) => n + f.refs.filter((r) => r.file === name).length, 0);
}

/** "Submodel 1", or the first number that is free. */
export function freeTitle(doc: LDrawDocument): string {
  const taken = new Set([...doc.files.values()].flatMap((f) => [f.name.replace(/\.ldr$/, ''), f.description.toLowerCase()]));
  let n = 1;
  while (taken.has(`submodel ${n}`)) n++;
  return `Submodel ${n}`;
}

/** Move these part lines of a file into a new submodel, placed once where they were, in the last of their steps. */
export function makeSubmodel(text: string, file: string, lines: number[], title: string): TextEdit {
  const doc = parseLDraw(text);
  const s = open(rowsOf(text), doc, file);
  const rows = pickRows(s, lines);
  const name = oneLine(title) || freeTitle(doc);
  const stem = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/\.(ldr|dat|mpd)$/i, '').trim() || 'Submodel';
  let raw = `${stem}.ldr`;
  for (let n = 2; doc.files.has(raw.toLowerCase()); n++) raw = `${stem} ${n}.ldr`;
  const had = s.steps.map((x) => x.some(isPart));
  // it turns and moves about its first part's middle
  const first = refAt(s, rows.find((r) => r.old === lines[0]) ?? rows[0]).matrix;
  const back = translation(scale([first[0], first[1], first[2]], -1));
  const inside: Row[] = [];
  let at = -1;
  for (const r of rows) {
    const k = stepWith(s, r);
    if (at >= 0 && k !== at) inside.push({ t: '0 STEP' });
    at = k;
    const ref = refAt(s, r);
    inside.push({ t: partLine(colorCode(ref.color), mul(back, ref.matrix), ref.rawFile), old: r.old });
  }
  const placed: Row = { t: partLine(16, translation([first[0], first[1], first[2]]), raw) };
  const gone = new Set(rows);
  const last = rows.at(-1)!;
  s.steps = s.steps.map((x) => x.flatMap((r) => (r === last ? [placed] : gone.has(r) ? [] : [r])));
  dropEmptied(s, had);
  const out = close(s);
  while (out.length && out.at(-1)!.t.trim() === '') out.pop();
  out.push({ t: '' }, { t: `0 FILE ${raw}` }, { t: `0 ${name}` }, { t: `0 Name: ${raw}` }, { t: '0 Author: AlphaBrick' }, ...inside, { t: '' });
  return done(text, out, [placed], stepWith(s, placed));
}

/** Put a placed submodel's parts in its place as loose parts. The submodel itself goes when nothing else uses it. */
export function ungroup(text: string, file: string, line: number): TextEdit {
  const doc = parseLDraw(text);
  const s = open(rowsOf(text), doc, file);
  const [row] = pickRows(s, [line]);
  const ref = refAt(s, row);
  const sub = doc.files.get(ref.file);
  if (!sub) throw new SwapError('That is a part, not a submodel.');
  const loose: Row[] = sub.refs.map((r) => ({ t: partLine(colorCode(r.color === 16 ? ref.color : r.color), mul(ref.matrix, r.matrix), r.rawFile) }));
  const had = s.steps.map((x) => x.some(isPart));
  const step = stepWith(s, row);
  s.steps[step].splice(s.steps[step].indexOf(row), 1, ...loose);
  if (!loose.length) dropEmptied(s, had);
  const rows = dropFiles(close(s), [sub.name]);
  return done(text, rows, loose, step);
}

function dropFiles(rows: Row[], names: string[]): Row[] {
  let out = rows;
  const left = [...names];
  while (left.length) {
    const doc = parseLDraw(out.map((r) => r.t).join('\n'));
    const name = left.pop()!;
    const f = doc.files.get(name);
    if (!f || name === doc.main || usesOf(doc, name)) continue;
    const s = open(out, doc, name);
    out = [...s.before, ...s.after];
    left.push(...new Set(f.refs.map((r) => r.file).filter((n) => isSubmodel(doc, n))));
  }
  return out;
}

/** Take out these submodels, and any inside them, where nothing places them any more. */
export function dropUnused(text: string, names: string[]): TextEdit {
  return done(text, dropFiles(rowsOf(text), names), [], 0);
}

/** Change the name a submodel shows. Its file name stays, so nothing that places it changes. */
export function renameSubmodel(text: string, name: string, title: string): TextEdit {
  const doc = parseLDraw(text);
  const s = open(rowsOf(text), doc, name);
  const to = oneLine(title);
  if (!to) throw new SwapError('Give it a name.');
  const row: Row = { t: `0 ${to}` };
  const first = s.head[1];
  if (first && s.file.description && first.t.trim() === `0 ${s.file.description}`) s.head[1] = { ...row, old: first.old };
  else s.head.splice(1, 0, row);
  return done(text, close(s), [], 0);
}

/** Steps written in a file, with any empty ones at its end, which the parser leaves out. */
export const writtenSteps = (f: LDrawFile): number => 1 + f.lines.filter((l) => l.kind === 0 && /^(STEP|ROTSTEP)\b/.test(l.text)).length;

/** An empty step after step k. */
export function addStep(text: string, file: string, k: number): TextEdit {
  const s = open(rowsOf(text), parseLDraw(text), file);
  const at = Math.min(k, s.steps.length - 1);
  s.steps.splice(at + 1, 0, []);
  s.ends.splice(at, 0, { t: '0 STEP' });
  return done(text, close(s), [], at + 1);
}

/** Step k becomes part of the one before it. */
export function joinStep(text: string, file: string, k: number): TextEdit {
  const s = open(rowsOf(text), parseLDraw(text), file);
  if (k > 0 && k < s.steps.length) {
    s.steps[k - 1].push(...s.steps[k]);
    s.steps.splice(k, 1);
    s.ends.splice(k - 1, 1);
  }
  return done(text, close(s), [], Math.max(0, k - 1));
}

/** Step k trades places with the one before (-1) or after (1). */
export function moveStep(text: string, file: string, k: number, by: 1 | -1): TextEdit {
  const s = open(rowsOf(text), parseLDraw(text), file);
  const to = k + by;
  if (!s.steps[k] || !s.steps[to]) return done(text, close(s), [], k);
  [s.steps[k], s.steps[to]] = [s.steps[to], s.steps[k]];
  return done(text, close(s), [], to);
}

/** Move part lines to the end of another step, or to a new one after theirs. A step they leave empty goes. */
export function moveToStep(text: string, file: string, lines: number[], to: number | 'new'): TextEdit {
  const s = open(rowsOf(text), parseLDraw(text), file);
  const rows = pickRows(s, lines);
  const had = s.steps.map((x) => x.some(isPart));
  let k: number;
  if (to === 'new') {
    k = Math.max(...rows.map((r) => stepWith(s, r))) + 1;
    s.steps.splice(k, 0, []);
    s.ends.splice(k - 1, 0, { t: '0 STEP' });
    had.splice(k, 0, true);
  } else k = Math.min(Math.max(0, to), s.steps.length - 1);
  const go = new Set(rows);
  s.steps = s.steps.map((x) => x.filter((r) => !go.has(r)));
  s.steps[k].push(...rows);
  dropEmptied(s, had);
  return done(text, close(s), rows, stepWith(s, rows[0]));
}
