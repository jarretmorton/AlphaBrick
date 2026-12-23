/**
 * The camera fit on real LDraw parts (DECISIONS J11b): a 50-part model must
 * fit in under 60 s on the Actions runner. Runs where the library is fetched
 * (the calibrate Action).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenModel, parseLDraw, Resolver } from '@alphabrick/core';
import { cachePaths, defaultLibrarySources } from '@alphabrick/core/node';
import { libraryColors } from '../../packages/cli/src/context.ts';
import { cameraSpec, fitCamera, modelSoup, parseCamera } from '../../packages/cli/src/photofit.ts';
import { cameraView, renderView } from '../../packages/cli/src/raster.ts';

/** A small house of 50 parts: a plate, walls with studs and slopes, a door, round bricks. */
function house(): string[] {
  const I = '1 0 0 0 1 0 0 0 1';
  const out = [`2 0 0 0 ${I} 3036.dat`];
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 3; i++) out.push(`${row % 2 ? 4 : 15} ${-40 + i * 40} ${-24 - row * 24} 50 ${I} 3004.dat`, `${row % 2 ? 4 : 15} -50 ${-24 - row * 24} ${-50 + i * 40} 0 0 1 0 1 0 -1 0 0 3004.dat`);
  for (let i = 0; i < 6; i++) out.push(`1 ${-50 + i * 20} -120 40 ${I} 3040b.dat`);
  for (let i = 0; i < 10; i++) out.push(`14 ${50 - (i % 2) * 20} ${-24 - ((i / 2) | 0) * 24} -50 ${I} 3062b.dat`);
  for (let i = 0; i < 9; i++) out.push(`${i % 2 ? 0 : 1} ${-30 + (i % 3) * 20} -8 ${-30 + ((i / 3) | 0) * 20} ${I} 6141.dat`);
  return out;
}

describe.skipIf(!existsSync(join(cachePaths().ldraw, 'parts')))('fit-camera on real parts', () => {
  it('fits 50 parts with no start in under 60 s', async () => {
    const doc = parseLDraw(`0 House\n0 Name: house.ldr\n0 !LDRAW_ORG Model\n${house().map((l) => `1 ${l}`).join('\n')}\n`, 'house.ldr');
    const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: true });
    for (const f of new Set([...doc.files.values()].flatMap((x) => x.refs.map((r) => r.file)))) await resolver.loadTree(f);
    const parts = flattenModel(doc, resolver).parts;
    expect(parts).toHaveLength(50);
    expect(parts.filter((p) => p.origin === 'missing')).toEqual([]);
    const colors = libraryColors();
    const truth = parseCamera('-28,27,4,32,480,0,-50,0');
    const photo = renderView(parts, resolver, colors, cameraView(cameraSpec(truth)), { width: 1200, height: 900 });
    const r = fitCamera(modelSoup(parts, resolver, colors), photo);
    process.stdout.write(`::notice title=fit-camera::50 parts: ${(r.ms / 1000).toFixed(1)} s, camera ${cameraSpec(r.camera)}, score ${r.score.cost.toFixed(2)}\n`);
    for (const i of [0, 1, 2]) expect(Math.abs(r.camera[i] - truth[i])).toBeLessThan(2);
    expect(r.ms).toBeLessThan(60_000);
  });
});
