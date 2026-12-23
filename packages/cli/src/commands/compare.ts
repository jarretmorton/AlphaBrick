import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { str, type Args } from '../args.ts';
import { loadModel } from '../context.ts';
import { fitSize, resize, type Image } from '../image.ts';
import { photoMatch, scoreLines } from '../photo.ts';
import { cameraSpec } from '../photofit.ts';
import { encodePng } from '../png.ts';
import { cameraView, renderView } from '../raster.ts';

export const help = `brick compare <model> [--out file] [--no-write]
  Scores the model against its photo at refs/camera.txt (brick fit-camera
  writes it): outline overlap, overall and per color, and the mean two-way
  edge distance. Writes renders/compare.png: photo, render, and the two
  blended 50/50 where the model is. Advisory: the exit code is 0 whatever the
  score.`;

/** Long side of each of the three pictures: enough to judge a match, small enough to commit. */
const PANEL = 640;
const BG: [number, number, number] = [245, 245, 242];

export async function run(a: Args): Promise<number> {
  if (!a._[0]) throw new Error(help);
  const ctx = loadModel(a._[0]);
  const m = await photoMatch(ctx);
  console.log(`${m.photoName} against camera ${cameraSpec(m.camera)}`);
  console.log(scoreLines(m.score).join('\n'));
  if (a.flags['no-write']) return 0;
  const [w, h] = fitSize(m.photo.width, m.photo.height, PANEL);
  const render = renderView(m.parts, ctx.resolver, ctx.colors, cameraView(cameraSpec(m.camera)), { width: w, height: h, background: BG });
  const img = comparePicture(resize(m.photo, w, h), render);
  const out = str(a, 'out') ?? join(ctx.dir, 'renders', 'compare.png');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, encodePng(img.width, img.height, img.rgb, true));
  console.log(`wrote ${out}`);
  return 0;
}

/** photo | render | blend, side by side. */
export function comparePicture(photo: Image, render: Image): Image {
  const { width: w, height: h } = photo;
  const gap = 4;
  const W = 3 * w + 2 * gap;
  const rgb = new Uint8Array(W * h * 3).fill(255);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 3;
      const drawn = BG.some((v, k) => render.rgb[s + k] !== v);
      for (let k = 0; k < 3; k++) {
        const p = photo.rgb[s + k], r = render.rgb[s + k];
        const at = (panel: number) => (y * W + panel * (w + gap) + x) * 3 + k;
        rgb[at(0)] = p;
        rgb[at(1)] = r;
        rgb[at(2)] = drawn ? (p + r) >> 1 : p;
      }
    }
  return { width: W, height: h, rgb };
}
