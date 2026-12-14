/**
 * Data for the Colour tool, each piece loaded on first use as its own chunk:
 * the LDraw colour list (data/ldraw-colours.json) and one shard of produced
 * colours (data/part-colours/NN.json, built in CI from Rebrickable's dumps;
 * no key in the app). Before the shards are built the tool still works, with
 * no produced marks and no L4 warnings.
 */
import { FALLBACK_COLOURS } from './colours.ts';
import { colourKey, colourShard } from './colour-shard.ts';
import type { ColourGroup, PickColour, Produced } from './colour-edit.ts';

type ListFile = { colours: [number, string, string, ColourGroup, number?][] };
type ShardFile = { parts: Record<string, number[]> };

const listMods = import.meta.glob('../../../data/ldraw-colours.json', { import: 'default' }) as Record<string, () => Promise<ListFile>>;
const shardMods = import.meta.glob('../../../data/part-colours/*.json', { import: 'default' }) as Record<string, () => Promise<ShardFile>>;

let list: Promise<PickColour[]> | null = null;
export function loadColourList(): Promise<PickColour[]> {
  list ??= (async () => {
    const load = Object.values(listMods)[0];
    const f = load ? await load().catch(() => null) : null;
    if (f) return f.colours.map(([code, name, value, group, alpha]) => ({ code, name, value, group, ...(alpha ? { alpha } : {}) }));
    // no list built: the fallback table, grouped by name
    return [...FALLBACK_COLOURS.values()].map((c) => ({
      code: c.code,
      name: c.name,
      value: c.value,
      group: c.alpha ? 'transparent' : /Chrome|Metal|Pearl|Silver|Gold/.test(c.name) ? 'chrome-metallic' : 'solid',
      ...(c.alpha ? { alpha: c.alpha } : {}),
    }));
  })();
  return list;
}

const shards = new Map<string, Promise<ShardFile | null>>();
/** Colours the part was produced in (LDraw codes), per Rebrickable. */
export async function producedColours(part: string): Promise<Produced> {
  const name = colourShard(part);
  const load = Object.entries(shardMods).find(([path]) => path.endsWith(`/${name}.json`))?.[1];
  if (!load) return { available: false, codes: null };
  if (!shards.has(name)) shards.set(name, load().catch(() => null));
  const f = await shards.get(name)!;
  if (!f) return { available: false, codes: null };
  return { available: true, codes: f.parts[colourKey(part)] ?? null };
}
