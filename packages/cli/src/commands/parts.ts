import { flattenModel, partCounts, type ColourDef } from '@alphabrick/core';
import type { Args } from '../args.ts';
import { loadModel, mapKey, partMap } from '../context.ts';

export const help = `brick parts <model> [--csv | --bricklink | --json]
  Parts list by part and colour. --csv for any spreadsheet, --bricklink for a
  BrickLink wanted-list XML (paste at bricklink.com/v2/wanted/upload.page).`;

export interface PartRow {
  ldraw: string;
  description: string;
  colour: number;
  colourName: string;
  count: number;
  rebrickable: string;
  bricklink: string;
  bricklinkColour: number | null;
  mapped: boolean;
}

export async function run(a: Args): Promise<number> {
  const ctx = loadModel(a._[0] ?? '');
  for (const m of [ctx.doc.main]) await ctx.resolver.loadTree(m);
  const rows = partRows(flattenModel(ctx.doc, ctx.resolver).parts, (p) => ctx.resolver.get(p)?.file.description ?? '', ctx.colours);
  if (a.flags.csv) console.log(toCsv(rows));
  else if (a.flags.bricklink) console.log(toBrickLinkXml(rows));
  else if (a.flags.json) console.log(JSON.stringify(rows, null, 2));
  else {
    for (const r of rows) console.log(`${String(r.count).padStart(4)} × ${r.ldraw.padEnd(14)} ${r.colourName.padEnd(18)} ${r.description}`);
    const unmapped = rows.filter((r) => !r.mapped).length;
    console.log(`${rows.reduce((n, r) => n + r.count, 0)} parts, ${rows.length} lots${unmapped ? `; ${unmapped} lots not in data/part-map.json (IDs assumed equal)` : ''}`);
  }
  return 0;
}

export function partRows(parts: { part: string; color: number }[], describe: (p: string) => string, colours: Map<number, ColourDef>): PartRow[] {
  const map = partMap();
  return partCounts(parts as never).map(({ part, color, count }) => {
    const k = mapKey(part);
    const m = map.parts[k];
    const c = map.colors[String(color)];
    return {
      ldraw: k,
      description: describe(part).replace(/^~/, ''),
      colour: color,
      colourName: colours.get(color)?.name ?? c?.[2] ?? String(color),
      count,
      rebrickable: m?.[0] ?? k,
      bricklink: m?.[1] ?? k,
      bricklinkColour: c?.[1] ?? null,
      mapped: !!m,
    };
  });
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: PartRow[]): string {
  const head = ['quantity', 'ldraw_id', 'description', 'ldraw_colour', 'colour_name', 'rebrickable_id', 'bricklink_id', 'bricklink_colour'];
  return [head.join(','), ...rows.map((r) => [r.count, r.ldraw, r.description, r.colour, r.colourName, r.rebrickable, r.bricklink, r.bricklinkColour ?? ''].map(csvCell).join(','))].join('\n');
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** BrickLink wanted-list upload XML. Lots without a BrickLink colour are left colourless (any colour). */
export function toBrickLinkXml(rows: PartRow[]): string {
  const items = rows.map(
    (r) =>
      `  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>${xml(r.bricklink)}</ITEMID>\n` +
      (r.bricklinkColour != null ? `    <COLOR>${r.bricklinkColour}</COLOR>\n` : '') +
      `    <MINQTY>${r.count}</MINQTY>\n  </ITEM>`,
  );
  return `<INVENTORY>\n${items.join('\n')}\n</INVENTORY>`;
}
