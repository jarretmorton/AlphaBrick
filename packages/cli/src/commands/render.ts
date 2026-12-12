import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { flattenModel, modelFiles } from '@alphabrick/core';
import { str, type Args } from '../args.ts';
import { loadModel } from '../context.ts';
import { encodePng } from '../png.ts';
import { renderView, VIEWS } from '../raster.ts';

export const help = `brick render <model> [--out dir] [--size 800x600] [--step N]
  Writes 4 PNG views (iso-front, iso-back, front, top) to renders/ next to the
  model. Pure software rendering: works in any shell with Node.`;

export async function run(a: Args): Promise<number> {
  const ctx = loadModel(a._[0] ?? '');
  for (const m of modelFiles(ctx.doc, ctx.resolver)) await ctx.resolver.loadTree(m.name);
  const [w, h] = (str(a, 'size') ?? '800x600').split('x').map(Number);
  const step = str(a, 'step') ? Number(str(a, 'step')) - 1 : undefined;
  const parts = flattenModel(ctx.doc, ctx.resolver, ctx.doc.main, { maxStep: step }).parts.filter((p) => p.origin !== 'missing');
  const out = str(a, 'out') ?? join(ctx.dir, 'renders');
  mkdirSync(out, { recursive: true });
  for (const v of VIEWS) {
    const img = renderView(parts, ctx.resolver, ctx.colours, v, { width: w, height: h });
    writeFileSync(join(out, `${v.name}.png`), encodePng(img.width, img.height, img.rgb));
  }
  console.log(`wrote ${VIEWS.map((v) => join(out, v.name + '.png')).join(', ')} (${parts.length} parts)`);
  return 0;
}
