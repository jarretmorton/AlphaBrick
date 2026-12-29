import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLDraw, Resolver, type Mat } from '@alphabrick/core';
import { makeCollider } from '../src/lib/collide.ts';

const fixture = readFileSync(new URL('../../tests/fixtures/two-bricks.mpd', import.meta.url), 'utf8');
const hose = '0 FILE parts/testhose.dat\n0 Hose Flexible Test\n0 Name: testhose.dat\n0 !LDRAW_ORG Part\n0 BFC CERTIFY CCW\n1 16 0 0 0 4 0 0 0 4 0 0 0 4 box.dat\n0 NOFILE\n';
const at = (part: string, x: number, y = 0) => ({ part, matrix: Float64Array.from([x, y, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]) as Mat });

describe('makeCollider', () => {
  it('finds overlapping bricks, not stacked ones, and leaves flexible parts out', async () => {
    const doc = parseLDraw(`${fixture}\n${hose}`);
    const resolver = new Resolver([], doc);
    await resolver.loadTree('testbrick.dat');
    await resolver.loadTree('testhose.dat');
    const collides = makeCollider(resolver);
    expect(collides(at('testbrick.dat', 10), [at('testbrick.dat', 0)])).toBe(true);
    expect(collides(at('testbrick.dat', 0, -24), [at('testbrick.dat', 0)])).toBe(false);
    expect(collides(at('testhose.dat', 0, 10), [at('testbrick.dat', 0)])).toBe(false);
  });
});
