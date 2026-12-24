/** A model with its photo and refs/camera.txt: shared by the photo commands. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { flattenModel, modelFiles, type PartInstance } from '@alphabrick/core';
import type { ModelContext } from './context.ts';
import { readImage, type Image } from './image.ts';
import { cameraSpec, comparePhoto, modelSoup, parseCamera, type Camera, type Mismatch, type PhotoScore } from './photofit.ts';

const PHOTO_RE = /\.(jpe?g|png)$/i;

export const cameraPath = (dir: string) => join(dir, 'refs', 'camera.txt');
export const cameraFile = (ctx: ModelContext) => cameraPath(ctx.dir);

/** The camera spec and the photo it belongs to ("refs/<file>") from camera.txt. */
export function readCameraFile(text: string): { camera: Camera; photo?: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const spec = lines.find((l) => l && !l.startsWith('#'));
  if (!spec) throw new Error('camera.txt has no camera line (yaw,pitch,roll,fov,dist,tx,ty,tz)');
  const photo = lines.filter((l) => l.startsWith('#')).join('\n').match(/refs\/(.+?\.(?:jpe?g|png))/i)?.[1];
  return { camera: parseCamera(spec), photo: photo && `refs/${photo}` };
}

export function writeCameraFile(o: { photo: string; width: number; height: number; model: string; camera: Camera; cost: number; edge: number; outline: number; trust?: string }): string {
  const spec = cameraSpec(o.camera);
  return [
    `# Camera that matches ${o.photo} (${o.width} x ${o.height}), fitted by brick fit-camera${o.trust ? ` (trusted sizes: ${o.trust})` : ''}:`,
    `# score ${o.cost.toFixed(1)}, edges ${o.edge.toFixed(1)} px apart, outline overlap ${o.outline.toFixed(2)}. Render the model from the photo's viewpoint with:`,
    `#   brick render ${o.model} --size ${o.width}x${o.height} --camera ${spec}`,
    spec,
    '',
  ].join('\n');
}

/** The photo to use: the one asked for, else the only one, else a front view, else the first by name. */
export function findPhoto(ctx: { dir: string }, asked?: string): string {
  if (asked) {
    for (const f of [join(ctx.dir, asked), join(ctx.dir, 'refs', asked), asked]) if (existsSync(f)) return f;
    throw new Error(`no photo ${asked} in ${ctx.dir}`);
  }
  const dir = join(ctx.dir, 'refs');
  const names = (existsSync(dir) ? readdirSync(dir) : []).filter((n) => PHOTO_RE.test(n)).sort();
  if (!names.length) throw new Error(`no JPEG or PNG photo in ${dir}`);
  return join(dir, names.find((n) => /(^|[^a-z])front/i.test(n)) ?? names[0]);
}

export async function modelParts(ctx: ModelContext): Promise<PartInstance[]> {
  for (const m of modelFiles(ctx.doc, ctx.resolver)) await ctx.resolver.loadTree(m.name);
  return flattenModel(ctx.doc, ctx.resolver, ctx.doc.main).parts.filter((p) => p.origin !== 'missing');
}

/**
 * Part ids for --trust "<file>:<line>,...": the parts those lines place, named
 * as check.json names them. A line of the main file that places a submodel
 * trusts all of its parts.
 */
export function trustedParts(parts: PartInstance[], main: string, trust: string): Set<number> {
  const ids = new Set<number>();
  // file names may hold commas, so split only after a line number
  for (const t of trust.split(/(?<=:\d+)\s*,\s*/)) {
    const m = t.trim().match(/^(.+):(\d+)$/);
    if (!m) throw new Error(`--trust wants <file>:<line>, as check.json names parts; got "${t}"`);
    const file = m[1].toLowerCase(), line = Number(m[2]);
    const hit = parts.filter((p) => (p.file.toLowerCase() === file && p.line === line) || (main.toLowerCase() === file && p.topLine === line));
    if (!hit.length) throw new Error(`--trust ${t}: no part is placed on that line`);
    for (const p of hit) ids.add(p.id);
  }
  return ids;
}

export interface PhotoMatch {
  camera: Camera;
  /** Path from the model folder, e.g. "refs/front.jpg". */
  photoName: string;
  photo: Image;
  parts: PartInstance[];
  score: PhotoScore;
  /** Where photo and model differ most, worst first. */
  worst: Mismatch[];
}

/** Scores the model against its photo at refs/camera.txt. */
export async function photoMatch(ctx: ModelContext): Promise<PhotoMatch> {
  const file = cameraFile(ctx);
  if (!existsSync(file)) throw new Error(`no ${file}: run brick fit-camera first`);
  const { camera, photo: named } = readCameraFile(readFileSync(file, 'utf8'));
  const path = findPhoto(ctx, named);
  const photo = readImage(path);
  const parts = await modelParts(ctx);
  return { camera, photoName: relative(ctx.dir, path).replace(/\\/g, '/'), photo, parts, ...comparePhoto(modelSoup(parts, ctx.resolver, ctx.colors), photo, camera) };
}

export function scoreLines(s: PhotoScore): string[] {
  const lines = [
    `  outline overlap (IoU)   ${s.outline.toFixed(3)}`,
    `  overlap color by color  ${s.colorIou.toFixed(3)}  ${s.colors.map((c) => `${c.name} ${c.iou.toFixed(2)}`).join(', ')}`,
    `  two-way edge distance   ${s.edge.toFixed(2)} px  (render to photo ${s.renderToPhoto.toFixed(2)}, photo to render ${s.photoToRender.toFixed(2)}; photo scaled to 1000 px)`,
  ];
  if (s.rulerEdge != null) lines.push(`  trusted parts' edges    ${s.rulerEdge.toFixed(2)} px`);
  lines.push(`  score                   ${s.cost.toFixed(2)}  (lower is better)`);
  return lines;
}
