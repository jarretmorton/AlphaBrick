/**
 * Data for the Color tool, each piece loaded on first use as its own chunk:
 * the LDraw color list (data/ldraw-colors.json) and one shard of produced
 * colors (data/part-colors/NN.json, built in CI from Rebrickable's dumps;
 * no key in the app). Before the shards are built the tool still works, with
 * no produced marks and no L4 warnings.
 */
import { FALLBACK_COLORS } from './colors.ts';
import { colorKey, colorShard } from './color-shard.ts';
import type { ColorGroup, PickColor, Produced } from './color-edit.ts';

type ListFile = { colors: [number, string, string, ColorGroup, number?][] };
type ShardFile = { parts: Record<string, number[]> };

const listMods = import.meta.glob('../../../data/ldraw-colors.json', { import: 'default' }) as Record<string, () => Promise<ListFile>>;
const shardMods = import.meta.glob('../../../data/part-colors/*.json', { import: 'default' }) as Record<string, () => Promise<ShardFile>>;

let list: Promise<PickColor[]> | null = null;
export function loadColorList(): Promise<PickColor[]> {
  list ??= (async () => {
    const load = Object.values(listMods)[0];
    const f = load ? await load().catch(() => null) : null;
    if (f) return f.colors.map(([code, name, value, group, alpha]) => ({ code, name, value, group, ...(alpha ? { alpha } : {}) }));
    // no list built: the fallback table, grouped by name
    return [...FALLBACK_COLORS.values()].map((c) => ({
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
/** Colors the part was produced in (LDraw codes), per Rebrickable. */
export async function producedColors(part: string): Promise<Produced> {
  const name = colorShard(part);
  const load = Object.entries(shardMods).find(([path]) => path.endsWith(`/${name}.json`))?.[1];
  if (!load) return { available: false, codes: null };
  if (!shards.has(name)) shards.set(name, load().catch(() => null));
  const f = await shards.get(name)!;
  if (!f) return { available: false, codes: null };
  return { available: true, codes: f.parts[colorKey(part)] ?? null };
}
