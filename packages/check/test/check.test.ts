import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLDraw, Resolver, ShadowLibrary } from '@alphabrick/core';
import { checkModel, type CheckReport, type PoolData } from '../src/index.ts';

const fixture = readFileSync(new URL('../../../tests/fixtures/two-bricks.mpd', import.meta.url), 'utf8');
/** The fixture's library files (test brick with snaps, box primitive). */
const library = fixture.slice(fixture.indexOf('0 FILE parts/testbrick.dat'));

const I = '1 0 0 0 1 0 0 0 1';
/** A model from "colour x y z [matrix] [step]" lines, with the fixture brick. */
function model(lines: string[]): string {
  const body = lines.map((l) => (l === 'STEP' ? '0 STEP' : `1 ${l.includes('|') ? l.replace('|', '') : `${l} ${I}`} testbrick.dat`));
  return `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body.join('\n')}\n0 NOFILE\n${library}`;
}

async function check(text: string, opts = {}): Promise<CheckReport> {
  const doc = parseLDraw(text);
  return checkModel(doc, new Resolver([], doc), new ShadowLibrary(null), { colours: new Set([1, 4, 14, 16, 24]), ...opts });
}
const codes = (r: CheckReport, level: keyof CheckReport['levels']) => r.levels[level].issues.map((i) => `${i.severity}:${i.code}`);

describe('checkModel', () => {
  it('passes the stacked-bricks fixture', async () => {
    const r = await check(fixture);
    expect(r.summary.pass).toBe(true);
    expect(r.summary.blocking).toBe(0);
    expect(r.summary.parts).toBe(3);
    expect(r.summary.submodels).toBe(1);
    expect(r.levels.L2.status).toBe('pass');
    expect(r.levels.L3.status).toBe('pass');
  });

  it('L1: unknown colour and missing part block', async () => {
    const r = await check(model(['4 0 0 0', '99 0 -24 0']).replace('testbrick.dat\n0 NOFILE', 'nosuchpart.dat\n0 NOFILE'));
    expect(codes(r, 'L1')).toEqual(expect.arrayContaining(['block:colour', 'block:unresolved']));
    expect(r.summary.pass).toBe(false);
  });

  it('L1: rounded rotations warn, skewed ones block', async () => {
    const rounded = await check(model(['4 0 0 0', '4 0 -24 0 0.98 0 0.17 0 1 0 -0.17 0 0.98|']));
    expect(codes(rounded, 'L1')).toContain('warn:rotation-rounded');
    expect(rounded.summary.pass).toBe(true);
    const skewed = await check(model(['4 0 0 0', '4 0 -24 0 1 0.5 0 0 1 0 0 0 1|']));
    expect(codes(skewed, 'L1')).toContain('block:rotation');
  });

  it('L2: overlapping bricks block; touching faces do not', async () => {
    const r = await check(model(['4 0 0 0', '1 10 0 0']));
    expect(codes(r, 'L2')).toContain('block:collision');
    const side = await check(model(['4 0 0 0', '1 20 0 0', '14 10 -24 0']));
    expect(side.levels.L2.status).toBe('pass');
  });

  it('L2: interlocking chain links are exempt, also through a moved-to alias', async () => {
    const alias = '0 FILE parts/oldlink.dat\n0 ~Moved to newlink\n0 Name: oldlink.dat\n0 !LDRAW_ORG Part Alias\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 newlink.dat\n0 NOFILE\n'
      + '0 FILE parts/newlink.dat\n0 Chain Link Test\n0 Name: newlink.dat\n0 !LDRAW_ORG Part\n0 BFC CERTIFY CCW\n1 16 0 0 0 4 0 0 0 4 0 0 0 4 box.dat\n0 NOFILE\n';
    const text = model(['4 0 0 0', '4 0 -24 0']).replace('0 NOFILE\n', `1 0 0 -24 0 ${I} oldlink.dat\n1 0 3 -24 0 ${I} oldlink.dat\n0 NOFILE\n${alias}`);
    const r = await check(text);
    expect(codes(r, 'L2')).toEqual([]);
    expect(String(r.levels.L2.stats?.exempt)).toContain('oldlink.dat');
  });

  it('L2: a collision inside a submodel placed twice names each instance', async () => {
    const sub = `0 FILE sub.ldr\n0 Sub\n0 Name: sub.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n1 1 10 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 16 0 0 0 ${I} sub.ldr\n1 16 0 0 100 ${I} sub.ldr\n0 NOFILE\n${sub}${library}`;
    const msgs = (await check(text)).levels.L2.issues.map((i) => i.message);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toContain('instance at root line 5');
    expect(msgs[1]).toContain('instance at root line 6');
  });

  it('L3: a brick not attached to anything is floating', async () => {
    const r = await check(model(['4 0 0 0', '1 60 0 0']));
    expect(codes(r, 'L3')).toContain('block:floating');
  });

  it('step: a part held only by a later part warns', async () => {
    const r = await check(model(['4 0 0 0', '1 0 -48 0', 'STEP', '14 0 -24 0']));
    expect(r.summary.pass).toBe(true);
    expect(codes(r, 'step')).toContain('warn:floating-at-step');
  });

  it('pool: parts beyond the pool warn', async () => {
    const pool: PoolData = {
      sets: ['1-1'],
      counts: new Map([['testbrick|4', 1]]),
      mapper: { part: (p) => p.replace(/\.dat$/, ''), colour: (c) => c },
    };
    const r = await check(model(['4 0 0 0', '4 0 -24 0']), { pool });
    expect(r.levels.pool.issues.length).toBeGreaterThan(0);
    expect(r.levels.pool.issues.every((i) => i.severity === 'warn')).toBe(true);
  });
});
