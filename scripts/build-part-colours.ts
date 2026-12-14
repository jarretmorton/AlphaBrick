/**
 * Build data/part-colours/NN.json: the colours each LDraw part was produced in
 * (LDraw codes), from the Rebrickable dumps L4 uses (fetched by
 * `npm run fetch:rebrickable`, no API key) and data/part-map.json. Split into
 * shards by app/src/lib/colour-shard.ts, so the app's Colour tool loads one
 * small file for the part it edits. Parts: every part-map and part-index id,
 * and every moved file in the LDraw library (3023 → 3023b) under its old name.
 * Rebrickable data is free for any use; credit Rebrickable.
 * Usage: node scripts/build-part-colours.ts [--out data/part-colours]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { partMap } from '../packages/cli/src/context.ts';
import { producedColourTable } from '../packages/cli/src/rebrickable.ts';
import { colourShard, SHARDS } from '../app/src/lib/colour-shard.ts';
import { arg, paths } from './lib.ts';

const out = arg('out') ?? 'data/part-colours';
const index = JSON.parse(readFileSync('data/part-index.json', 'utf8')) as { parts: Record<string, unknown> };
// moved files ("0 ~Moved to 3023b" in 3023.dat): models keep the old name
const movedTo = new Map<string, string>();
const lib = join(paths.ldraw, 'parts');
if (existsSync(lib))
  for (const f of readdirSync(lib)) {
    if (!/\.dat$/i.test(f)) continue;
    const m = /^0\s+~Moved\s+to\s+(\S+)/i.exec(readFileSync(join(lib, f), 'latin1').slice(0, 200));
    if (m) movedTo.set(f.replace(/\.dat$/i, '').toLowerCase(), m[1].replace(/\.dat$/i, '').toLowerCase());
  }
const ids = [...new Set([...Object.keys(partMap().parts), ...Object.keys(index.parts), ...movedTo.keys()])];
const table = producedColourTable(ids, movedTo);
if (!table) {
  console.error('no Rebrickable dumps: run npm run fetch:rebrickable first');
  process.exit(2);
}
const shards = new Map<string, [string, number[]][]>();
for (const [id, codes] of table) {
  const s = colourShard(id);
  shards.set(s, [...(shards.get(s) ?? []), [id, codes]]);
}
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (/^[0-9a-f]{2}\.json$/.test(f)) rmSync(join(out, f));
let bytes = 0;
for (let i = 0; i < SHARDS; i++) {
  const s = i.toString(16).padStart(2, '0');
  const rows = (shards.get(s) ?? []).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  // one part per line, so monthly diffs stay readable
  const text = `{"source":"Rebrickable inventories and elements (free for any use; credit Rebrickable)","format":"parts: { ldrawId: [LDraw colour codes it was produced in] }","parts":{\n${rows.map(([id, c]) => `${JSON.stringify(id)}:${JSON.stringify(c)}`).join(',\n')}\n}}\n`;
  writeFileSync(join(out, `${s}.json`), text);
  bytes += text.length;
}
console.log(`${out}: ${table.size} parts with produced colours, ${SHARDS} shards, ${(bytes / 1024).toFixed(0)} KB`);
