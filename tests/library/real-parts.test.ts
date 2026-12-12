/**
 * Checker regressions on real LDraw and Shadow-library parts. Runs only
 * where the libraries are available (the calibrate Action fetches them;
 * locally set ALPHABRICK_LIBRARY_URL/ALPHABRICK_SHADOW_URL or fetch them).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseLDraw, Resolver, ShadowLibrary } from '@alphabrick/core';
import { cachePaths, defaultLibrarySources, defaultShadowSource } from '@alphabrick/core/node';
import { checkModel, type CheckReport } from '@alphabrick/check';

const haveLibrary = existsSync(join(cachePaths().ldraw, 'parts')) || !!process.env.ALPHABRICK_LIBRARY_URL;
const haveShadow = existsSync(join(cachePaths().shadow, 'parts')) || !!process.env.ALPHABRICK_SHADOW_URL;

const I = '1 0 0 0 1 0 0 0 1';
const Z = '0 0 -1 0 1 0 1 0 0'; // local x -> world z
async function check(lines: string[]): Promise<CheckReport> {
  const doc = parseLDraw(`0 Test\n0 Name: test.ldr\n0 !LDRAW_ORG Model\n${lines.map((l) => `1 ${l}`).join('\n')}\n`, 'test.ldr');
  const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: true });
  return checkModel(doc, resolver, new ShadowLibrary(defaultShadowSource()));
}
const blocking = (r: CheckReport) =>
  Object.values(r.levels)
    .flatMap((l) => l.issues)
    .filter((i) => i.severity === 'block')
    .map((i) => `${i.level}:${i.code}`);

describe.skipIf(!haveLibrary || !haveShadow)('real parts', () => {
  it('stacked 2x4 bricks and a plate connect by studs', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `1 0 -24 0 ${I} 3001.dat`, `14 0 -32 0 ${I} 3020.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a brick offset by half a stud is floating or colliding', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `1 10 -24 5 ${I} 3001.dat`]);
    expect(r.summary.pass).toBe(false);
  });
  it('a Technic pin joins two Technic bricks through their holes', async () => {
    const r = await check([`4 0 0 0 ${I} 3700.dat`, `1 0 0 20 ${I} 3700.dat`, `0 0 10 10 ${Z} 2780.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('an axle runs through three Technic bricks', async () => {
    const r = await check([`4 0 0 0 ${I} 3700.dat`, `1 0 0 20 ${I} 3700.dat`, `1 0 0 40 ${I} 3700.dat`, `0 0 10 10 ${Z} 3705.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a pin 3 LDU off its hole collides', async () => {
    const r = await check([`4 0 0 0 ${I} 3700.dat`, `1 0 0 20 ${I} 3700.dat`, `0 3 10 10 ${Z} 2780.dat`]);
    expect(blocking(r)).toContain('L2:collision');
  });
  it('two Technic bricks without the pin are not connected', async () => {
    const r = await check([`4 0 0 0 ${I} 3700.dat`, `1 0 0 20 ${I} 3700.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
});
