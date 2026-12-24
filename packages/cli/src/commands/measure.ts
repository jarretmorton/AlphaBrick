import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { str, type Args } from '../args.ts';
import { photoFolder } from '../context.ts';
import { readImage } from '../image.ts';
import { cameraPath, findPhoto, readCameraFile } from '../photo.ts';
import { cameraSpec, parseCamera, type Camera } from '../photofit.ts';
import { fitPoints, parsePoints, pointOnPlane } from '../photopoints.ts';

export const help = `brick measure <model> [--points refs/points.txt] [--no-write]
brick measure <model> --at <px,py>[;<px,py>...] --on <x|y|z>=<LDU>
  Measures a photo before (or after) the model is built; model.mpd is not needed.
  First form: solves the camera, and any sizes you are not sure of, from
  corners picked in the photo, and writes refs/camera.txt. The points file:
    # corners in refs/front.jpg
    w = 28                      # an unknown and a first guess
    312.7 451.7  -w-8 -4 60     near wall, back bottom
  that is: pixel x y, model x y z (LDU, -Y up), label. Coordinates may be sums
  with unknowns. Prints each unknown with its give, and points that do not fit.
  Second form: where those pixels are in the model, if they lie on that plane,
  seen from refs/camera.txt (or --camera).
  --photo: which photo, when refs/ has several.`;

export async function run(a: Args): Promise<number> {
  if (!a._[0]) throw new Error(help);
  const ctx = photoFolder(a._[0]);
  const rel = (p: string) => relative(ctx.dir, p).replace(/\\/g, '/');
  const camFile = cameraPath(ctx.dir);
  const at = str(a, 'at');
  if (at) {
    const on = str(a, 'on')?.match(/^([xyz])=(-?[\d.]+)$/i);
    if (!on) throw new Error('--at needs a plane, e.g. --on x=-20');
    let camera: Camera, named: string | undefined;
    if (str(a, 'camera')) camera = parseCamera(str(a, 'camera')!);
    else if (existsSync(camFile)) ({ camera, photo: named } = readCameraFile(readFileSync(camFile, 'utf8')));
    else throw new Error(`no ${camFile}: give the points file first, or --camera`);
    const im = readImage(findPhoto(ctx, str(a, 'photo') ?? named));
    for (const s of at.split(';')) {
      const px = s.split(',').map(Number);
      if (px.length !== 2 || px.some((v) => !Number.isFinite(v))) throw new Error(`--at wants px,py; got "${s}"`);
      const p = pointOnPlane(camera, [im.width, im.height], px as [number, number], 'xyz'.indexOf(on[1].toLowerCase()) as 0 | 1 | 2, Number(on[2]));
      console.log(`  pixel ${px.join(',')} on ${on[1]} = ${on[2]}:  ${p.map((v) => v.toFixed(1)).join(' ')}`);
    }
    return 0;
  }
  const asked = str(a, 'points') ?? 'refs/points.txt';
  const file = [join(ctx.dir, asked), asked].find((f) => existsSync(f));
  if (!file) throw new Error(`no ${asked} in ${ctx.dir}\n\n${help}`);
  const pts = parsePoints(readFileSync(file, 'utf8'));
  const photoPath = findPhoto(ctx, str(a, 'photo') ?? pts.photo);
  const im = readImage(photoPath);
  const write = !a.flags['no-write'];
  if (write && ctx.locked) throw new Error(`${ctx.dir} is locked, so its refs/camera.txt is not written; use --no-write`);
  const r = fitPoints(pts, [im.width, im.height]);
  const spec = cameraSpec(r.camera);
  console.log(`${pts.points.length} points in ${rel(photoPath)} (${im.width} x ${im.height})`);
  console.log(`camera ${spec}`);
  console.log(`  points are ${r.rms.toFixed(1)} px off on average`);
  for (const u of r.unknowns) console.log(`  ${u.name.padEnd(12)} ${u.value.toFixed(1)}  give or take ${u.give.toFixed(1)} LDU`);
  const limit = Math.max(4, 2 * r.rms);
  const bad = pts.points.map((p, i) => ({ p, miss: r.misses[i] })).filter((q) => q.miss > limit).sort((x, y) => y.miss - x.miss);
  if (bad.length) {
    console.log('  do not fit (a wrong pixel, or the model is not built that way):');
    for (const { p, miss } of bad) console.log(`    ${miss.toFixed(1).padStart(5)} px  ${p.px.join(',')}  ${p.label}`);
  }
  if (write) {
    if (!rel(photoPath).startsWith('refs/')) throw new Error(`${photoPath} is not in refs/, so camera.txt cannot name it; use --no-write`);
    const model = relative(ctx.buildsRoot ?? process.cwd(), ctx.dir).replace(/\\/g, '/') || '.';
    writeFileSync(
      camFile,
      `# Camera that matches ${rel(photoPath)} (${im.width} x ${im.height}), solved by brick measure from ${pts.points.length} corners,\n# ${r.rms.toFixed(1)} px off on average. Render the model from the photo's viewpoint with:\n#   brick render ${model} --size ${im.width}x${im.height} --camera ${spec}\n${spec}\n`,
    );
    console.log(`wrote ${camFile}`);
  }
  return 0;
}
