import type { Args } from '../args.ts';
import { libraryColours } from '../context.ts';
import { hasRebrickable, normaliseSet, reverseMapper, setInventory } from '../rebrickable.ts';

export const help = `brick pool <set> [<set>...] [--json] [--no-spares]
  A set's inventory as a parts pool, spares included (Rebrickable set
  numbers; "-1" is added if missing). Shows the LDraw ID next to each part.`;

export async function run(a: Args): Promise<number> {
  if (!a._.length) {
    console.error(help);
    return 2;
  }
  if (!hasRebrickable()) {
    console.error('no Rebrickable dumps: run npm run fetch:rebrickable first');
    return 1;
  }
  const rev = reverseMapper();
  const colours = libraryColours();
  const rows = [];
  for (const s of a._) {
    const inv = setInventory(s);
    if (!inv?.length) {
      console.error(`set ${normaliseSet(s)} not found in the Rebrickable dumps`);
      return 1;
    }
    rows.push(...inv.filter((r) => !(a.flags['no-spares'] && r.spare)));
  }
  const merged = new Map<string, { part: string; color: number; quantity: number; spare: number }>();
  for (const r of rows) {
    const k = `${r.part}|${r.color}`;
    const m = merged.get(k) ?? merged.set(k, { part: r.part, color: r.color, quantity: 0, spare: 0 }).get(k)!;
    m.quantity += r.quantity;
    if (r.spare) m.spare += r.quantity;
  }
  const out = [...merged.values()].map((m) => {
    const ld = rev.colour(m.color);
    return { ...m, ldraw: `${rev.part(m.part)}.dat`, ldrawColour: ld, colourName: ld != null ? (colours.get(ld)?.name ?? '') : '' };
  });
  out.sort((x, y) => x.part.localeCompare(y.part, undefined, { numeric: true }) || x.color - y.color);
  if (a.flags.json) console.log(JSON.stringify(out, null, 2));
  else {
    for (const r of out) console.log(`${String(r.quantity).padStart(4)} × ${r.part.padEnd(12)} ${r.ldraw.padEnd(16)} ${(r.colourName || `rb colour ${r.color}`).padEnd(20)}${r.spare ? ` (${r.spare} spare)` : ''}`);
    console.log(`${out.reduce((n, r) => n + r.quantity, 0)} parts, ${out.length} lots from ${a._.map(normaliseSet).join(', ')}`);
  }
  return 0;
}
