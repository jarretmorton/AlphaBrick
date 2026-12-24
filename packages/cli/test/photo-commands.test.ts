/** brick fit-camera, compare and check's L5 end to end on a photo of the fixture (DECISIONS J11b, J11c). */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flattenModel, parseLDraw, Resolver } from '@alphabrick/core';
import { decodePng } from '../src/image.ts';
import { readCameraFile } from '../src/photo.ts';
import { parseCamera } from '../src/photofit.ts';
import { projectPoint } from '../src/photopoints.ts';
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

  it('compare lists where a moved part is off, cuts a close-up, and ranks other versions without writing', () => {
    const camera = `# Camera that matches refs/blocks-front.png\n${truth}\n`;
    writeFileSync(join(model, 'refs', 'camera.txt'), camera);
    // the same photo, but one part sits 24 LDU higher in this version
    const moved = fixture.split('\n').map((l, i) => (i === 15 ? l.replace(/^(1 \S+ \S+ )(\S+)/, (_, a, y) => a + (Number(y) - 24)) : l)).join('\n');
    expect(moved).not.toBe(fixture);
    writeFileSync(join(model, 'model.mpd'), moved);
    writeFileSync(join(dir, 'right.mpd'), fixture);
    try {
      const out = run('compare', 'blocks', '--no-write');
      const [, first] = out.split('differs most at')[1].split('\n');
      expect(out.split('differs most at')[1]).toContain('main.ldr:16');
      const crop = first.trim().split(/\s+/)[0];
      run('compare', 'blocks', '--crop', crop, '--out', 'close.png');
      const png = decodePng(readFileSync(join(dir, 'close.png')));
      const [, , w, h] = crop.split(',').map(Number);
      expect((png.width - 6) / 2 / w).toBe(png.height / h);
      expect(png.height / h).toBeGreaterThan(1);
      expect(() => run('compare', 'blocks', '--crop', '700,0,200,50')).toThrow(/inside the 800 x 600 photo/);

      const table = run('compare', 'blocks', '--try', 'right.mpd').trim().split('\n').slice(-2);
      expect(table.map((l) => l.trim().split(/\s+/).pop())).toEqual(['right.mpd', 'blocks']);
      expect(readFileSync(join(model, 'refs', 'camera.txt'), 'utf8')).toBe(camera);
    } finally {
      writeFileSync(join(model, 'model.mpd'), fixture);
    }
  });

  it('measure works from picked corners before there is a model, then places pixels on a plane', () => {
    const fresh = join(dir, 'models', 'fresh');
    mkdirSync(join(fresh, 'refs'), { recursive: true });
    writeFileSync(join(fresh, 'build.yaml'), 'title: Fresh\nstatus: draft\nlocked: false\n');
    writeFileSync(join(fresh, 'refs', 'front.png'), encodePng(800, 600, im.rgb));
    const cam = parseCamera(truth);
    const px = (p: number[]) => projectPoint(cam, [800, 600], p).map((v) => v.toFixed(1));
    const box = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? 40 : -40, i & 2 ? -48 : 0, i & 4 ? 30 : -30]);
    writeFileSync(join(fresh, 'refs', 'points.txt'), `h = 40\n${box.map((p) => `${px(p).join(' ')}  ${p[0]} ${p[1] ? '-h' : '0'} ${p[2]}  corner`).join('\n')}\n`);
    expect(run('measure', 'fresh')).toMatch(/h +48\.\d|h +47\.[89]/);
    expect(readCameraFile(readFileSync(join(fresh, 'refs', 'camera.txt'), 'utf8')).photo).toBe('refs/front.png');
    const at = run('measure', 'fresh', '--at', px([40, -20, 10]).join(','), '--on', 'x=40').trim().split(/\s+/).slice(-3).map(Number);
    [40, -20, 10].forEach((v, i) => expect(Math.abs(at[i] - v)).toBeLessThan(0.5));

    writeFileSync(join(fresh, 'build.yaml'), 'locked: true\n');
    expect(() => run('measure', 'fresh')).toThrow(/is locked/);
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
