/**
 * Parts list for a build, and order export (plan D12): BrickLink wanted-list
 * XML and CSV of the checked rows. IDs and colors come from
 * data/part-map.json when present, else from fallbacks that are flagged.
 */
import { partCounts, type PartInstance } from '@alphabrick/core';
import type { ColorTable } from './colors.ts';

/** data/part-map.json, see data/README.md. */
export interface PartMap {
  parts?: Record<string, [string, string | null] | string[]>;
  colors?: Record<string, [number, number | null, string] | (number | string | null)[]>;
}

export interface PartRow {
  /** Stable key: part|color */
  key: string;
  /** LDraw file name, e.g. 3001.dat */
  part: string;
  /** LDraw ID without .dat */
  ldrawId: string;
  name: string;
  color: number;
  colorName: string;
  colorValue: string;
  qty: number;
  rebrickableId: string;
  bricklinkId: string;
  bricklinkColor: number | null;
  /** false where the ID fell back to the LDraw ID (not in the part map). */
  partMapped: boolean;
  /** false where the BrickLink color came from the built-in table or is unknown. */
  colorMapped: boolean;
}

export function ldrawId(part: string): string {
  return part.replace(/\.dat$/i, '');
}

export function buildPartRows(
  parts: PartInstance[],
  opts: { colors: ColorTable; partName: (p: string) => string; partMap?: PartMap | null; canonical?: (p: string) => string },
): PartRow[] {
  const map = opts.partMap ?? {};
  const canon = opts.canonical;
  // "~Moved to" aliases are counted under the part they moved to
  const counted = canon ? parts.map((p) => ({ ...p, part: canon(p.part) })) : parts;
  return partCounts(counted).map(({ part, color, count }) => {
    const id = ldrawId(part);
    const pm = map.parts?.[id];
    const cm = map.colors?.[String(color)];
    const c = opts.colors.get(color);
    const blColor = cm && typeof cm[1] === 'number' ? cm[1] : c.bricklink ?? null;
    return {
      key: `${part}|${color}`,
      part,
      ldrawId: id,
      name: opts.partName(part),
      color: color,
      colorName: (cm && typeof cm[2] === 'string' ? cm[2] : c.name) as string,
      colorValue: c.value,
      qty: count,
      rebrickableId: (pm?.[0] as string | undefined) ?? id,
      bricklinkId: (pm?.[1] as string | null | undefined) ?? id,
      bricklinkColor: blColor,
      partMapped: !!pm,
      colorMapped: !!(cm && typeof cm[1] === 'number'),
    };
  });
}

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * BrickLink wanted-list upload XML (https://www.bricklink.com/v2/wanted/upload.page).
 * Rows without a BrickLink color are exported without <COLOR> (any color) and noted in REMARKS.
 */
export function toBrickLinkXml(rows: PartRow[], opts: { condition?: 'N' | 'U' | 'X' } = {}): string {
  const out = ['<INVENTORY>'];
  for (const r of rows) {
    out.push('  <ITEM>');
    out.push('    <ITEMTYPE>P</ITEMTYPE>');
    out.push(`    <ITEMID>${xmlEscape(r.bricklinkId)}</ITEMID>`);
    if (r.bricklinkColor != null) out.push(`    <COLOR>${r.bricklinkColor}</COLOR>`);
    out.push(`    <MINQTY>${r.qty}</MINQTY>`);
    if (opts.condition && opts.condition !== 'X') out.push(`    <CONDITION>${opts.condition}</CONDITION>`);
    if (r.bricklinkColor == null) out.push(`    <REMARKS>${xmlEscape(`LDraw color ${r.color} ${r.colorName}: no BrickLink color`)}</REMARKS>`);
    out.push('  </ITEM>');
  }
  out.push('</INVENTORY>');
  return out.join('\n') + '\n';
}

const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const CSV_HEADER = [
  'ldraw_id',
  'name',
  'ldraw_color',
  'color_name',
  'quantity',
  'bricklink_id',
  'bricklink_color',
  'rebrickable_id',
  'id_mapped',
  'color_mapped',
];

export function toCsv(rows: PartRow[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const r of rows)
    lines.push(
      [
        r.ldrawId,
        r.name,
        r.color,
        r.colorName,
        r.qty,
        r.bricklinkId,
        r.bricklinkColor,
        r.rebrickableId,
        r.partMapped ? 'yes' : 'no',
        r.colorMapped ? 'yes' : 'no',
      ]
        .map(csvCell)
        .join(','),
    );
  return lines.join('\r\n') + '\r\n';
}
