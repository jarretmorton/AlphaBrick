import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { str, type Args } from '../args.ts';
import { loadModel } from '../context.ts';
import { fitSize, readImage } from '../image.ts';
import { cameraFile, findPhoto, modelParts, readCameraFile, scoreLines, trustedParts, writeCameraFile } from '../photo.ts';
import { cameraSpec, fitCamera, modelSoup, parseCamera, POOR_COST, scoreCamera } from '../photofit.ts';

export const help = `brick fit-camera <model> [--photo refs/<file>] [--trust <file:line>,...]
                        [--start <camera>] [--out file] [--no-write]
  Finds the camera a photo was taken from, by lining the model's render up
  with it, and writes refs/camera.txt (for brick compare, brick render
  --camera). --photo: which photo, when refs/ has several (default: the front
  view, else the first). --trust names parts whose real size you are sure of (a
  minifig, a 1 x 1 round), as check.json names them; they count 3x.
  --start is a hint (yaw,pitch,roll,fov,dist,tx,ty,tz): it is searched closely
  as well as every other direction. Any refs/camera.txt already there is not used as a
  hint, and is replaced. --no-write only prints.
  Prints the score, and warns when no camera fits well.`;

export async function run(a: Args): Promise<number> {
  if (!a._[0]) throw new Error(help);
  const ctx = loadModel(a._[0]);
  const out = a.flags['no-write'] ? undefined : (str(a, 'out') ?? cameraFile(ctx));
  if (out && !str(a, 'out') && ctx.build.locked) throw new Error(`${ctx.dir} is locked, so its refs/camera.txt is not written; use --no-write or --out`);
  const photoPath = findPhoto(ctx, str(a, 'photo'));
  const photoName = relative(ctx.dir, photoPath).replace(/\\/g, '/');
  if (out && !photoName.startsWith('refs/')) throw new Error(`${photoPath} is not in ${ctx.dir}/refs/, so camera.txt cannot name it; copy it there or use --no-write`);
  const photo = readImage(photoPath);
  const parts = await modelParts(ctx);
  const trust = str(a, 'trust');
  const soup = modelSoup(parts, ctx.resolver, ctx.colors, trust ? trustedParts(parts, ctx.doc.main, trust) : undefined);
  console.log(`fitting ${parts.length} parts to ${photoName} (${photo.width} x ${photo.height})`);
  const start = str(a, 'start');
  const r = fitCamera(soup, photo, { start: start ? parseCamera(start) : undefined, log: (l) => console.log(`  ${l}`) });
  console.log(`camera ${cameraSpec(r.camera)}  (${(r.ms / 1000).toFixed(1)} s)`);
  console.log(scoreLines(r.score).join('\n'));

  const s = r.score;
  if (s.cost > POOR_COST) {
    const rulers = s.rulerEdge == null ? '' : s.rulerEdge < s.renderToPhoto * 0.6 ? " The trusted parts do line up, so it is the rest of the model that is off." : '';
    console.log(
      `warning: a poor fit (score over ${POOR_COST}). That usually means the model's proportions are wrong, not the camera: compare lengths and heights with the photo.${rulers}` +
        ' Colors close to the background, or things in the photo that are not in the model, also raise it.',
    );
  }
  if (out) {
    if (existsSync(out)) {
      try {
        const old = readCameraFile(readFileSync(out, 'utf8'));
        if (!old.photo || old.photo === photoName) console.log(`replacing camera ${cameraSpec(old.camera)}, which scores ${scoreCamera(soup, photo, old.camera).cost.toFixed(2)}`);
      } catch {
        /* unreadable: replaced */
      }
    }
    const [width, height] = fitSize(photo.width, photo.height, 1600); // as the builds-repo Action shrinks it
    writeFileSync(out, writeCameraFile({ photo: photoName, width, height, model: relative(ctx.buildsRoot ?? process.cwd(), ctx.dir).replace(/\\/g, '/') || '.', camera: r.camera, cost: s.cost, edge: s.edge, outline: s.outline, trust }));
    console.log(`wrote ${out}`);
  }
  return 0;
}
