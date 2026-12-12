/**
 * Build data/part-map.json: LDraw part IDs and colour codes mapped to
 * Rebrickable and BrickLink IDs, from the Rebrickable API v3.
 * Needs REBRICKABLE_API_KEY (an Actions secret in jarretmorton/AlphaBrick).
 * Usage: REBRICKABLE_API_KEY=... node scripts/build-part-map.ts [--out data/part-map.json]
 */
import { writeFileSync } from 'node:fs';
import { arg } from './lib.ts';

const KEY = process.env.REBRICKABLE_API_KEY;
if (!KEY) {
  console.error('REBRICKABLE_API_KEY is not set; the part map is built by the part-map workflow.');
  process.exit(2);
}
const out = arg('out') ?? 'data/part-map.json';
const API = 'https://rebrickable.com/api/v3/lego';

// In GitHub Actions, ::notice:: lines become annotations readable through the checks API.
const notice = (msg: string) => console.log(process.env.GITHUB_ACTIONS ? `::notice::${msg}` : msg);

async function get(url: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Authorization: `key ${KEY}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      if (attempt < 4) {
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
        continue;
      }
      throw new Error(`request failed after retries: ${e} (${url.split('?')[0]})`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 8) {
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split('?')[0]}`);
    return res.json();
  }
}

async function all(first: string): Promise<any[]> {
  const rows: any[] = [];
  let url: string | null = first;
  while (url) {
    const page = await get(url);
    rows.push(...page.results);
    if (rows.length === page.results.length || !page.next) notice(`${first.split('?')[0].split('/').slice(-2).join('/')}: ${rows.length}/${page.count}`);
    url = page.next;
    await new Promise((r) => setTimeout(r, 1100)); // API limit: ~1 request/second
  }
  return rows;
}

const parts: Record<string, [string, string]> = {};
for (const p of await all(`${API}/parts/?page_size=1000&inc_part_details=1`)) {
  const ldraw: string[] = p.external_ids?.LDraw ?? [];
  const bl: string = p.external_ids?.BrickLink?.[0] ?? p.part_num;
  for (const id of ldraw) {
    const k = String(id).toLowerCase().replace(/\.dat$/, '');
    if (!parts[k]) parts[k] = [p.part_num, String(bl)];
  }
}

const colors: Record<string, [number, number | null, string]> = {};
for (const c of await all(`${API}/colors/?page_size=1000`)) {
  const ld: number[] = c.external_ids?.LDraw?.ext_ids ?? [];
  const bl: number | null = c.external_ids?.BrickLink?.ext_ids?.[0] ?? null;
  for (const code of ld) if (!(code in colors)) colors[String(code)] = [c.id, bl, c.name];
}

const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
const doc = {
  generated: new Date().toISOString(),
  source: 'Rebrickable API v3, https://rebrickable.com (data free for any use; credit Rebrickable)',
  format: 'parts: { ldrawId: [rebrickablePartNum, bricklinkItemNo] }, colors: { ldrawCode: [rebrickableColorId, bricklinkColorId, name] }',
  parts: sorted(parts),
  colors: sorted(colors),
};
// one entry per line keeps git diffs readable
const lines = [
  '{',
  `  "generated": ${JSON.stringify(doc.generated)},`,
  `  "source": ${JSON.stringify(doc.source)},`,
  `  "format": ${JSON.stringify(doc.format)},`,
  '  "colors": {',
  Object.entries(doc.colors).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n'),
  '  },',
  '  "parts": {',
  Object.entries(doc.parts).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n'),
  '  }',
  '}',
];
writeFileSync(out, lines.join('\n') + '\n');
notice(`wrote ${out}: ${Object.keys(parts).length} parts, ${Object.keys(colors).length} colours`);
