/**
 * Build data/part-index.json: every official LDraw part's number, name and
 * category, for the app's part search and alternates picker (the app has no
 * parts library of its own). Patterned or stickered parts and moved or alias
 * files are left out to keep it small; the app still takes any part number
 * typed in full.
 * Reads the library fetched by `npm run fetch:ldraw` (CC BY 4.0, LDraw.org).
 * Usage: node scripts/build-part-index.ts [--out data/part-index.json]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arg, paths } from './lib.ts';

const out = arg('out') ?? 'data/part-index.json';
const dir = join(paths.ldraw, 'parts');
if (!existsSync(dir)) {
  console.error(`no LDraw library at ${paths.ldraw}: run npm run fetch:ldraw first`);
  process.exit(2);
}

const rows: [string, string, string][] = [];
let skipped = 0;
for (const f of readdirSync(dir)) {
  if (!/\.dat$/i.test(f)) continue;
  const head = readFileSync(join(dir, f), 'latin1').slice(0, 3000).split(/\r?\n/);
  const name = head[0].replace(/^0\s*/, '').replace(/\s+/g, ' ').trim();
  const cat = head.find((l) => /^0\s+!CATEGORY/.test(l))?.replace(/^0\s+!CATEGORY\s+/, '').trim() ?? name.replace(/^[~_=|]+/, '').split(' ')[0];
  // ~ moved/obsolete/subpart, _ physical colour, = alias, | alias
  if (!name || /^[~_=|]/.test(name) || /^Moved to/i.test(name) || cat === 'Sticker' || / Pattern\b|Sticker/i.test(name)) {
    skipped++;
    continue;
  }
  rows.push([f.replace(/\.dat$/i, '').toLowerCase(), name, cat]);
}
rows.sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));

// one part per line, so diffs stay readable
const body = rows.map(([id, name, cat]) => `    ${JSON.stringify(id)}: ${JSON.stringify(cat === name.split(' ')[0] ? [name] : [name, cat])}`).join(',\n');
const text = `{
  "generated": ${JSON.stringify(new Date().toISOString())},
  "source": "LDraw.org parts library (CC BY 4.0), official parts without patterns or stickers",
  "format": "parts: { ldrawId: [name, category if not the name's first word] }",
  "parts": {
${body}
  }
}
`;
writeFileSync(out, text);
console.log(`wrote ${out}: ${rows.length} parts (${skipped} moved, alias, sticker or pattern files left out), ${(text.length / 1024).toFixed(0)} KB`);
