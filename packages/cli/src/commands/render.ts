import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { flattenModel, modelFiles } from '@alphabrick/core';
import { str, type Args } from '../args.ts';
import { loadModel } from '../context.ts';
import { encodePng } from '../png.ts';
import { cameraView, renderView, VIEWS } from '../raster.ts';

export const help = `brick render <model> [--out dir] [--size 800x600] [--step N]
                    [--camera yaw,pitch,roll,fov,dist,tx,ty,tz]
  Writes 4 PNG views (iso-front, iso-back, front, top) to renders/ next to the
  model. Pure software rendering: works in any shell with Node.
  --camera writes one perspective view, camera.png, instead: for matching a
  photo. yaw and pitch in degrees as for the standard views (iso-front is
  -45,30), roll turns the image clockwise, fov is the vertical field of view
  in degrees, dist the camera's distance in LDU from the target point
  tx,ty,tz. Framing is fixed (not fitted to the model), so the same camera
  gives the same framing for every model.`;

export async function run(a: Args): Promise<number> {
  const ctx = loadModel(a._[0] ?? '');
  for (const m of modelFiles(ctx.doc, ctx.resolver)) await ctx.resolver.loadTree(m.name);
  const [w, h] = (str(a, 'size') ?? '800x600').split('x').map(Number);
  const step = str(a, 'step') ? Number(str(a, 'step')) - 1 : undefined;
  const parts = flattenModel(ctx.doc, ctx.resolver, ctx.doc.main, { maxStep: step }).parts.filter((p) => p.origin !== 'missing');
  const out = str(a, 'out') ?? join(ctx.dir, 'renders');
  mkdirSync(out, { recursive: true });
  const cam = str(a, 'camera');
  const views = cam ? [cameraView(cam)] : VIEWS;
  for (const v of views) {
    const img = renderView(parts, ctx.resolver, ctx.colors, v, { width: w, height: h });
    writeFileSync(join(out, `${v.name}.png`), encodePng(img.width, img.height, img.rgb));
  }
  console.log(`wrote ${views.map((v) => join(out, v.name + '.png')).join(', ')} (${parts.length} parts)`);
  return 0;
}
