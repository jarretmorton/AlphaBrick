/**
 * Color edits for the part card's Color tool: which lines a change reaches,
 * what to warn about before and after, and the color list grouped for the
 * picker. The data (LDraw color list, produced colors per part) loads
 * lazily on first use: see color-data.ts.
 */
import { canonicalName, type PartInstance, type RefLine } from '@alphabrick/core';
import { EDGE_COLOR, MAIN_COLOR } from './colors.ts';

export type ColorGroup = 'solid' | 'transparent' | 'chrome-metallic' | 'other';
export const GROUPS: { id: ColorGroup; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'transparent', label: 'Transparent' },
  { id: 'chrome-metallic', label: 'Chrome and metallic' },
  { id: 'other', label: 'Other (glitter, speckle, rubber, glow, opal)' },
];

export interface PickColor {
  code: number;
  name: string;
  /** #RRGGBB */
  value: string;
  group: ColorGroup;
  alpha?: number;
}

/** Colors a line keeps as written: edge color 24 and direct colors (0x2RRGGBB). */
export const readOnlyColor = (code: number) => code === EDGE_COLOR || code >= 0x2000000;

/** Every model line placing the same part in the same written color (hidden lines left out): the "All N" scope. */
export function sameColorRefs(refs: RefLine[], ref0: RefLine, hidden?: { has(r: RefLine): boolean }): RefLine[] {
  const part = canonicalName(ref0.file);
  return refs.filter((r) => canonicalName(r.file) === part && r.color === ref0.color && !hidden?.has(r));
}

/** How many times a line is placed in the whole build (more than 1 when its submodel is used more than once). */
export function lineUses(parts: PartInstance[], file: string, line: number): number {
  return parts.filter((p) => p.file === file && p.line === line).length;
}

/** Submodels whose lines are placed more than once, with the count: "changes all N uses of x.ldr". */
export function sharedSubmodels(parts: PartInstance[], lines: { file: string; line: number }[], main: string): { file: string; uses: number }[] {
  const out = new Map<string, number>();
  for (const l of lines) {
    if (l.file === main) continue;
    const n = lineUses(parts, l.file, l.line);
    if (n > 1) out.set(l.file, Math.max(out.get(l.file) ?? 0, n));
  }
  return [...out].map(([file, uses]) => ({ file, uses }));
}

/** Produced colors for a part: available false when the data is not built yet; codes null when Rebrickable has no record of the part. */
export interface Produced {
  available: boolean;
  codes: number[] | null;
}

/** The L4 warning a color will raise, or null if it was produced (or nothing is known). */
export function l4Warning(part: string, code: number, produced: Produced, name: (c: number) => string): string | null {
  if (!produced.available || !produced.codes || produced.codes.includes(code)) return null;
  const id = canonicalName(part).replace(/\.dat$/, '');
  const n = produced.codes.length;
  return `L4 will warn: ${id} was never produced in ${name(code)} (Rebrickable lists it in ${n} color${n === 1 ? '' : 's'}).`;
}

/** Warnings to show before a change is applied. */
export function colorWarnings(o: { from: number; to: number; uses: { file: string; uses: number }[] }): string[] {
  const out: string[] = [];
  for (const u of o.uses) out.push(`This changes all ${u.uses} uses of ${u.file}.`);
  if (o.from === MAIN_COLOR && o.to !== MAIN_COLOR)
    out.push('This line has color 16 (takes its color from the submodel that places it). A fixed color breaks that: it keeps this color wherever the submodel is placed, in any color.');
  return out;
}

/**
 * The picker's list: per group, colors the part was produced in first
 * (marked), then the rest; filtered by name or number. Empty groups dropped.
 */
export function groupColors(list: PickColor[], produced: Produced, query = ''): { group: ColorGroup; label: string; rows: (PickColor & { produced: boolean })[] }[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const match = (c: PickColor) => !q || String(c.code) === q || words.every((w) => c.name.toLowerCase().includes(w));
  const made = new Set(produced.codes ?? []);
  return GROUPS.map(({ id, label }) => {
    const rows = list.filter((c) => c.group === id && match(c)).map((c) => ({ ...c, produced: made.has(c.code) }));
    rows.sort((a, b) => Number(b.produced) - Number(a.produced));
    return { group: id, label, rows };
  }).filter((g) => g.rows.length);
}
