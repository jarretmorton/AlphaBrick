/**
 * Build data/ldraw-colours.json: every LDConfig.ldr colour (LDraw, CC BY 4.0)
 * with its group for the app's colour picker: solid, transparent,
 * chrome-metallic (chrome, metallic, pearl, metal names) or other (glitter,
 * speckle, rubber, glow, opal, satin, milky). 16 and 24 are left out: they
 * are not colours a part can be given.
 * Usage: node scripts/build-colour-list.ts [--ldconfig path] [--out data/ldraw-colours.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { arg, paths } from './lib.ts';

export type ColourGroup = 'solid' | 'transparent' | 'chrome-metallic' | 'other';

export function colourGroup(name: string, rest: string): ColourGroup {
  if (/\bMATERIAL\b/.test(rest) || /Rubber|Glow|Opal|Satin|Milky|Glitter|Speckle|Fabric/i.test(name)) return 'other';
  if (/\bALPHA\b/.test(rest)) return 'transparent';
  if (/\b(CHROME|METAL|PEARLESCENT)\b/.test(rest) || /Chrome|Metal|Pearl|Copper|Silver|Gold|Brass/i.test(name)) return 'chrome-metallic';
  return 'solid';
}

/** [code, name, #RRGGBB, group, alpha?] per colour, in LDConfig order. */
export function readLDConfig(text: string): [number, string, string, ColourGroup, number?][] {
  const out: [number, string, string, ColourGroup, number?][] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*0\s+!COLOUR\s+(\S+)\s+CODE\s+(\d+)\s+VALUE\s+(#[0-9A-Fa-f]{6})(.*)$/.exec(line);
    if (!m) continue;
    const code = Number(m[2]);
    if (code === 16 || code === 24) continue;
    const name = m[1].replace(/_/g, ' ');
    const alpha = /\bALPHA\s+(\d+)/.exec(m[4])?.[1];
    const row: [number, string, string, ColourGroup, number?] = [code, name, m[3].toUpperCase(), colourGroup(m[1], m[4])];
    if (alpha) row.push(Number(alpha));
    out.push(row);
  }
  return out;
}

if (import.meta.main) {
  const src = arg('ldconfig') ?? join(paths.ldraw, 'LDConfig.ldr');
  const out = arg('out') ?? 'data/ldraw-colours.json';
  const rows = readLDConfig(readFileSync(src, 'utf8'));
  const body = rows.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
  writeFileSync(
    out,
    `{\n  "source": "LDConfig.ldr, LDraw.org (CC BY 4.0)",\n  "format": "colours: [code, name, value, group (solid | transparent | chrome-metallic | other), alpha if transparent]",\n  "colours": [\n${body}\n  ]\n}\n`,
  );
  console.log(`${out}: ${rows.length} colours`);
}
