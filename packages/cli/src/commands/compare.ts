import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { PartInstance } from '@alphabrick/core';
import { str, type Args } from '../args.ts';
import { loadModel, type ModelContext } from '../context.ts';
import { fitSize, resize, type Image } from '../image.ts';
import { modelParts, photoMatch, scoreLines, type PhotoMatch } from '../photo.ts';
import { cameraSpec, comparePhoto, modelSoup } from '../photofit.ts';
import { encodePng } from '../png.ts';
import { cameraView, renderView } from '../raster.ts';

export const help = `brick compare <model> [--out file] [--no-write] [--crop x,y,w,h] [--try a.mpd,b.mpd]
  Scores the model against its photo at refs/camera.txt (brick measure or
  fit-camera writes it): outline overlap, overall and per color, and the mean
  two-way edge distance, then lists the spots that differ most, with the parts
  there. Writes renders/compare.png: photo, render, and the two blended 50/50
  where the model is. Advisory: the exit code is 0 whatever the score.
  --crop: a close-up instead (photo pixels, as the list gives them): photo and
  render side by side, enlarged, shadows lifted. Goes to --out, or a
  temporary file.
  --try: scores other versions of the model against the same photo and camera,
  best first, and writes nothing: for choosing between constructions.`;

/** Long side of each of the three pictures: enough to judge a match, small enough to commit. */
const PANEL = 640;
/** Long side of a close-up's two pictures. */
const CLOSE = 960;
/** Largest render a close-up is cut from. */
const MAX_RENDER = 4000;
const BG: [number, number, number] = [245, 245, 242];

export async function run(a: Args): Promise<number> {
  if (!a._[0]) throw new Error(help);
  const ctx = loadModel(a._[0]);
  const m = await photoMatch(ctx);
  if (str(a, 'crop')) return closeUp(ctx, m, str(a, 'crop')!, str(a, 'out'));
  if (str(a, 'try')) return tryAll(a._[0], m, str(a, 'try')!.split(','));
  console.log(`${m.photoName} against camera ${cameraSpec(m.camera)}`);
  console.log(scoreLines(m.score).join('\n'));
  if (m.worst.length) {
    console.log('  differs most at (--crop to look closer):');
    for (const s of m.worst) console.log(`    ${cropOf(s, m.photo).join(',').padEnd(16)} ${s.parts.map((id) => partLabel(m.parts, id)).join(', ') || 'no part there'}`);
  }
  if (a.flags['no-write']) return 0;
  const [w, h] = fitSize(m.photo.width, m.photo.height, PANEL);
  const render = renderView(m.parts, ctx.resolver, ctx.colors, cameraView(cameraSpec(m.camera)), { width: w, height: h, background: BG });
  save(comparePicture(resize(m.photo, w, h), render), str(a, 'out') ?? join(ctx.dir, 'renders', 'compare.png'));
  return 0;
}

function save(img: Image, out: string): void {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, encodePng(img.width, img.height, img.rgb, true));
  console.log(`wrote ${out}`);
}

const partLabel = (parts: PartInstance[], id: number) => {
  const p = parts.find((q) => q.id === id)!;
  return `${p.part.replace(/\.dat$/i, '')} (${p.file}:${p.line})`;
};

/** A spot with some room around it, in photo pixels. */
function cropOf(s: { x: number; y: number; w: number; h: number }, { width, height }: Image): number[] {
  const x0 = Math.max(0, Math.round((s.x - s.w / 4) * width)), y0 = Math.max(0, Math.round((s.y - s.h / 4) * height));
  return [x0, y0, Math.min(width - x0, Math.round(s.w * 1.5 * width)), Math.min(height - y0, Math.round(s.h * 1.5 * height))];
}

function closeUp(ctx: ModelContext, m: PhotoMatch, crop: string, out = join(tmpdir(), 'brick-crop.png')): number {
  const { width: W, height: H } = m.photo;
  const [x, y, w, h] = crop.split(',').map(Number);
  if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || w < 4 || h < 4 || x + w > W || y + h > H) throw new Error(`--crop wants x,y,w,h in whole pixels inside the ${W} x ${H} photo; got "${crop}"`);
  const k = Math.max(1, Math.min(Math.floor(CLOSE / Math.max(w, h)), Math.floor(MAX_RENDER / Math.max(W, H))));
  const render = renderView(m.parts, ctx.resolver, ctx.colors, cameraView(cameraSpec(m.camera)), { width: W * k, height: H * k, background: BG });
  const gap = 6, cw = w * k, ch = h * k, ow = 2 * cw + gap;
  const rgb = new Uint8Array(ow * ch * 3).fill(255);
  const lift = Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * (v / 255) ** 0.55)); // dark parts hide their joints
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++)
      for (let c = 0; c < 3; c++) {
        // the photo between its pixels, so an enlarged edge stays an edge
        const px = Math.min(W - 1.001, Math.max(0, x + (i + 0.5) / k - 0.5)), py = Math.min(H - 1.001, Math.max(0, y + (j + 0.5) / k - 0.5));
        const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy;
        const at = (u: number, v: number) => m.photo.rgb[((iy + v) * W + ix + u) * 3 + c];
        rgb[(j * ow + i) * 3 + c] = lift[Math.round((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy)];
        rgb[(j * ow + cw + gap + i) * 3 + c] = lift[render.rgb[((y * k + j) * W * k + x * k + i) * 3 + c]];
      }
  save({ width: ow, height: ch, rgb }, out);
  return 0;
}

async function tryAll(name: string, m: PhotoMatch, files: string[]): Promise<number> {
  const rows = [{ name, score: m.score }];
  for (const f of files) {
    const ctx = loadModel(f.trim());
    rows.push({ name: f.trim(), score: comparePhoto(modelSoup(await modelParts(ctx), ctx.resolver, ctx.colors), m.photo, m.camera).score });
  }
  rows.sort((p, q) => p.score.cost - q.score.cost);
  console.log(`${m.photoName} against camera ${cameraSpec(m.camera)}, best first`);
  console.log('  score  outline  colors  edges');
  for (const { name: n, score: s } of rows) console.log(`  ${s.cost.toFixed(2).padStart(5)}  ${s.outline.toFixed(3).padStart(7)}  ${s.colorIou.toFixed(3).padStart(6)}  ${s.edge.toFixed(2).padStart(5)}  ${n}`);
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
