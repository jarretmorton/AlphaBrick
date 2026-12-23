/** brick fit-camera, compare and check's L5 end to end on a photo of the fixture (DECISIONS J11b, J11c). */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenModel, parseLDraw, Resolver } from '@alphabrick/core';
import { decodePng } from '../src/image.ts';
import { readCameraFile } from '../src/photo.ts';
import { encodePng } from '../src/png.ts';
import { cameraView, renderView } from '../src/raster.ts';

const fixture = readFileSync(new URL('../../../tests/fixtures/photo-steps.mpd', import.meta.url), 'utf8');

describe('commands', () => {
  const brick = new URL('../src/brick.ts', import.meta.url).pathname;
  const dir = mkdtempSync(join(tmpdir(), 'brick-photo-'));
  const env = { ...process.env, ALPHABRICK_CACHE: join(dir, 'cache'), ALPHABRICK_LIBRARY_URL: '', ALPHABRICK_SHADOW_URL: '' };
  const run = (...args: string[]) => execFileSync(process.execPath, [brick, ...args], { env, cwd: dir, encoding: 'utf8' });
  /** check.json; the fixture's side-by-side blocks fail L3, so the exit code is 1. */
  const check = () => JSON.parse(spawnSync(process.execPath, [brick, 'check', 'blocks', '--json', '--no-write'], { env, cwd: dir, encoding: 'utf8' }).stdout);
  const model = join(dir, 'models', 'blocks');
  mkdirSync(join(model, 'refs'), { recursive: true });
  writeFileSync(join(model, 'model.mpd'), fixture);
  writeFileSync(join(model, 'build.yaml'), 'title: Blocks\nstatus: draft\nlocked: false\n');
  const truth = '32,24,5,30,330,28,-22,10';
  const doc = parseLDraw(fixture);
  const resolver = new Resolver([], doc);
  const im = renderView(flattenModel(doc, resolver).parts, resolver, doc.colors, cameraView(truth), { width: 800, height: 600 });
  writeFileSync(join(model, 'refs', 'blocks-front.png'), encodePng(800, 600, im.rgb));

  it('fit-camera writes refs/camera.txt; compare writes compare.png; check gains an L5 that never fails it', () => {
    expect(check().levels.L5).toBeUndefined();
    expect(run('fit-camera', 'blocks', '--start', '38,20,2,33,320,24,-25,12', '--trust', 'main.ldr:16')).toContain('wrote ');
    const { camera, photo } = readCameraFile(readFileSync(join(model, 'refs', 'camera.txt'), 'utf8'));
    expect(photo).toBe('refs/blocks-front.png');
    truth.split(',').slice(0, 3).forEach((v, i) => expect(Math.abs(camera[i] - Number(v))).toBeLessThan(2));

    expect(run('compare', 'blocks')).toMatch(/outline overlap \(IoU\) +0\.9[\s\S]*two-way edge distance/);
    const png = decodePng(readFileSync(join(model, 'renders', 'compare.png')));
    expect([png.width, png.height]).toEqual([3 * 640 + 8, 480]);

    const r = check();
    expect(r.levels.L5.status).toBe('info');
    expect(r.levels.L5.issues.map((i: { severity: string }) => i.severity)).toEqual(['info']);
    expect(r.levels.L5.stats.outline).toBeGreaterThan(0.9);
    expect(r.levels.L5.colors.map((c: { name: string }) => c.name)).toContain('Red');

    // a photo that is gone: noted, not failed
    writeFileSync(join(model, 'refs', 'camera.txt'), `# Camera that matches refs/gone.jpg\n${truth}\n`);
    const gone = check();
    expect(gone.levels.L5).toMatchObject({ status: 'skipped', issues: [] });
    expect(gone.levels.L5.note).toMatch(/gone\.jpg/);
    expect(gone.summary).toMatchObject({ pass: r.summary.pass, blocking: r.summary.blocking, warnings: r.summary.warnings });
  });

  it('a locked model gets no camera.txt', () => {
    const locked = join(dir, 'models', 'locked');
    mkdirSync(join(locked, 'refs'), { recursive: true });
    writeFileSync(join(locked, 'model.mpd'), fixture);
    writeFileSync(join(locked, 'build.yaml'), 'locked: true\n');
    writeFileSync(join(locked, 'refs', 'a.png'), encodePng(800, 600, im.rgb));
    expect(() => run('fit-camera', 'locked')).toThrow(/is locked/);
    expect(existsSync(join(locked, 'refs', 'camera.txt'))).toBe(false);
  });
});
