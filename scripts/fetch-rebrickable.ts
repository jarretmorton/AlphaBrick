/**
 * Fetch Rebrickable's monthly CSV dumps (free for any use; credit Rebrickable)
 * into <cache>/rebrickable as .csv.gz. No API key needed.
 * Usage: node scripts/fetch-rebrickable.ts [--force]
 */
import { join } from 'node:path';
import { download, paths, writeManifest } from './lib.ts';

const TABLES = [
  'colors',
  'parts',
  'part_categories',
  'part_relationships',
  'elements',
  'sets',
  'themes',
  'inventories',
  'inventory_parts',
  'inventory_sets',
  'inventory_minifigs',
  'minifigs',
];
const out: Record<string, unknown> = {};
for (const t of TABLES) {
  out[t] = await download(`https://cdn.rebrickable.com/media/downloads/${t}.csv.gz`, join(paths.rebrickable, `${t}.csv.gz`), 30);
}
writeManifest(paths.rebrickable, { source: 'https://rebrickable.com/downloads/', tables: out });
