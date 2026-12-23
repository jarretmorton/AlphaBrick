/** L5 for brick check: the photo score at refs/camera.txt, advisory (DECISIONS J11c). */
import type { LevelResult } from '@alphabrick/check';
import type { ModelContext } from './context.ts';
import { photoMatch } from './photo.ts';
import { cameraSpec } from './photofit.ts';

const round = (v: number, digits: number) => +v.toFixed(digits);

/** The L5 section of check.json: the photo score, as information only (DECISIONS J11c). */
export async function photoLevelResult(ctx: ModelContext): Promise<LevelResult> {
  try {
    const { camera, photoName, score } = await photoMatch(ctx);
    const message = `outline overlap ${score.outline.toFixed(2)} (${score.colorIou.toFixed(2)} color by color), edges ${score.edge.toFixed(1)} px apart, against ${photoName}`;
    return {
      status: 'info',
      issues: [{ level: 'L5', severity: 'info', code: 'photo-match', message }],
      stats: {
        photo: photoName,
        camera: cameraSpec(camera),
        outline: round(score.outline, 3),
        colorIou: round(score.colorIou, 3),
        edge: round(score.edge, 2),
        renderToPhoto: round(score.renderToPhoto, 2),
        photoToRender: round(score.photoToRender, 2),
        cost: round(score.cost, 2),
      },
      colors: score.colors.map((c) => ({ name: c.name, codes: c.codes, iou: round(c.iou, 3) })),
      note: message,
    };
  } catch (e) {
    // advisory: a photo that cannot be read never fails the check
    return { status: 'skipped', issues: [], note: e instanceof Error ? e.message : String(e) };
  }
}
