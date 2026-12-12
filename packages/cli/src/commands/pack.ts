import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalName, modelFiles, type ColourDef, type LDrawDocument, type Resolver } from '@alphabrick/core';
import { str, type Args } from '../args.ts';
import { loadModel } from '../context.ts';

export const help = `brick pack <model> [--out file]
  Writes packed.mpd: the model, its submodels and every part, subpart and
  primitive it uses as 0 FILE entries, plus !COLOUR lines for the colours used,
  so a viewer needs no parts library.`;

export async function run(a: Args): Promise<number> {
  const ctx = loadModel(a._[0] ?? '');
  const { text, missing, files } = await pack(ctx.doc, ctx.resolver, ctx.colours);
  const out = str(a, 'out') ?? join(ctx.dir, 'packed.mpd');
  writeFileSync(out, text);
  console.log(`wrote ${out}: ${files} files, ${(text.length / 1024).toFixed(0)} KB${missing.length ? `; unresolved: ${missing.join(', ')}` : ''}`);
  return missing.length ? 1 : 0;
}

/** Pack a model into one MPD (three.js LDrawLoader and the AlphaBrick resolver both read it). */
export async function pack(doc: LDrawDocument, resolver: Resolver, colours: Map<number, ColourDef>) {
  resolver.addDocument(doc);
  const models = modelFiles(doc, resolver);
  const missing = new Set<string>();
  for (const m of models) for (const name of (await resolver.loadTree(m.name)).missing.keys()) missing.add(name);
  const modelNames = new Set(models.map((m) => m.name));

  // library files in dependency order (each file after the ones that use it is fine for MPD)
  const seen = new Set<string>();
  const libs: { name: string; source: string }[] = [];
  const usedColours = new Set<number>();
  const visit = (name: string) => {
    const n = canonicalName(name);
    if (seen.has(n) || modelNames.has(n)) return;
    seen.add(n);
    const r = resolver.get(n);
    if (!r) return;
    libs.push({ name: n, source: r.file.source || '' });
    for (const ref of r.file.refs) {
      usedColours.add(ref.color);
      visit(ref.file);
    }
    for (const l of r.file.lines) if (l.kind !== 0) usedColours.add(l.color);
  };
  for (const m of models) for (const ref of m.refs) {
    usedColours.add(ref.color);
    if (!modelNames.has(ref.file)) visit(ref.file);
  }

  const colourLines = [...usedColours]
    .filter((c) => colours.has(c))
    .sort((x, y) => x - y)
    .map((c) => colourLine(colours.get(c)!));
  const parts: string[] = [];
  models.forEach((m, i) => {
    const body = m.source.replace(/^0 FILE .*\n/, '').trimEnd();
    parts.push(`0 FILE ${m.rawName}`);
    if (i === 0 && colourLines.length) {
      // colour definitions go after the main model's header lines
      const lines = body.split('\n');
      let h = 0;
      while (h < lines.length && /^\s*0\s/.test(lines[h]) && !/^\s*0\s+(STEP|ROTSTEP|BFC)/.test(lines[h])) h++;
      parts.push(...lines.slice(0, h), '0 // colours used (from LDConfig.ldr, CC BY 4.0 LDraw.org)', ...colourLines, ...lines.slice(h));
    } else parts.push(body);
    parts.push('0 NOFILE', '');
  });
  for (const l of libs) {
    const body = l.source.replace(/^0 FILE .*\n/, '').replace(/\n0 NOFILE\s*$/, '').trimEnd();
    parts.push(`0 FILE ${l.name}`, body, '0 NOFILE', '');
  }
  return { text: parts.join('\n'), missing: [...missing], files: models.length + libs.length };
}

function colourLine(c: ColourDef): string {
  return `0 !COLOUR ${c.name} CODE ${c.code} VALUE ${c.value} EDGE ${c.edge}${c.alpha != null ? ` ALPHA ${c.alpha}` : ''}${c.material ? ` ${c.material}` : ''}`;
}
