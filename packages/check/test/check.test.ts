import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLDraw, parseSnapMeta, Resolver, ShadowLibrary, snapsFromMeta, type Snap } from '@alphabrick/core';
import { checkModel, DEFAULT_L3, fixedColors, isBallJoint, isFit, snapsConnect, studioPartCandidates, trianglesCross, type CheckReport, type PoolData } from '../src/index.ts';

const fixture = readFileSync(new URL('../../../tests/fixtures/two-bricks.mpd', import.meta.url), 'utf8');
/** The fixture's library files (test brick with snaps, box primitive). */
const library = fixture.slice(fixture.indexOf('0 FILE parts/testbrick.dat'));

const I = '1 0 0 0 1 0 0 0 1';
/** A model from "color x y z [matrix] [step]" lines, with the fixture brick. */
function model(lines: string[]): string {
  const body = lines.map((l) => (l === 'STEP' ? '0 STEP' : `1 ${l.includes('|') ? l.replace('|', '') : `${l} ${I}`} testbrick.dat`));
  return `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body.join('\n')}\n0 NOFILE\n${library}`;
}

async function check(text: string, opts = {}): Promise<CheckReport> {
  const doc = parseLDraw(text);
  return checkModel(doc, new Resolver([], doc), new ShadowLibrary(null), { colors: new Set([1, 4, 14, 16, 24]), ...opts });
}
const codes = (r: CheckReport, level: Exclude<keyof CheckReport['levels'], 'L5'>) => r.levels[level].issues.map((i) => `${i.severity}:${i.code}`);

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

  it('L1: unknown color and missing part block', async () => {
    const r = await check(model(['4 0 0 0', '99 0 -24 0']).replace('testbrick.dat\n0 NOFILE', 'nosuchpart.dat\n0 NOFILE'));
    expect(codes(r, 'L1')).toEqual(expect.arrayContaining(['block:color', 'block:unresolved']));
    expect(r.summary.pass).toBe(false);
  });

  it('L1: rounded rotations warn, skewed ones block', async () => {
    const rounded = await check(model(['4 0 0 0', '4 0 -24 0 0.98 0 0.17 0 1 0 -0.17 0 0.98|']));
    expect(codes(rounded, 'L1')).toContain('warn:rotation-rounded');
    expect(rounded.summary.pass).toBe(true);
    const skewed = await check(model(['4 0 0 0', '4 0 -24 0 1 0.5 0 0 1 0 0 0 1|']));
    expect(codes(skewed, 'L1')).toContain('block:rotation');
  });

  it('L1: a piece stretched along an LDCad path passes, the same part stretched anywhere else blocks (held-out 8)', async () => {
    const piece = (name: string, description: string) => `0 FILE parts/${name}\n0 ${description}\n0 Name: ${name}\n0 !LDRAW_ORG Part\n0 BFC CERTIFY CCW\n1 16 0 0 0 4 0 0 0 4 0 0 0 4 box.dat\n0 NOFILE\n`;
    const parts = piece('piece.dat', 'Band Piece') + piece('link.dat', 'Technic Link Tread Test');
    const band = (donPart: string, part = donPart) =>
      `0 FILE band.ldr\n0 Band\n0 Name: band.ldr\n0 !LDCAD PATH_SKIN [donCol=16] [donPart=${donPart}] [donYSize=100%]\n` +
      `1 4 0 -4 14 1 0.4 0 0 2.5 0 0 0 1 ${part}\n1 4 0 -20 14 1 0.3 0 0 2.2 0 0 0 1 ${part}\n0 NOFILE\n`;
    const text = (extra: string, files: string) => model(['4 0 0 0']).replace('0 NOFILE\n', `${extra}\n0 NOFILE\n${files}${parts}`);
    const placed = `1 16 0 0 0 ${I} band.ldr`;
    expect(codes(await check(text(placed, band('piece.dat'))), 'L1')).not.toContain('block:rotation');
    expect(codes(await check(text(placed, band('Piece.DAT', 'piece.dat'))), 'L1')).not.toContain('block:rotation');
    // stretched outside its path file; another part in the path file; a rigid tread link on a path
    expect(codes(await check(text(`${placed}\n1 4 0 -40 0 1 0 0 0 2 0 0 0 1 piece.dat`, band('piece.dat'))), 'L1')).toContain('block:rotation');
    expect(codes(await check(text(placed, band('piece.dat', 'link.dat'))), 'L1')).toContain('block:rotation');
    expect(codes(await check(text(placed, band('link.dat'))), 'L1')).toContain('block:rotation');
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

  it('L2: minifig parts are exempt unless asked for (J12)', async () => {
    const text = model(['4 0 0 0', '1 10 0 0']).replaceAll('testbrick.dat', 'minifigtest.dat').replace(/0 FILE parts\/minifigtest\.dat\n0 [^\n]*/, '0 FILE parts/minifigtest.dat\n0 Minifig Sack');
    expect(codes(await check(text), 'L2')).toEqual([]);
    expect(codes(await check(text, { l2Minifigs: true }), 'L2')).toEqual(['block:collision']);
  });

  it('L2: a collision inside a submodel placed twice names each instance', async () => {
    const sub = `0 FILE sub.ldr\n0 Sub\n0 Name: sub.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n1 1 10 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 16 0 0 0 ${I} sub.ldr\n1 16 0 0 100 ${I} sub.ldr\n0 NOFILE\n${sub}${library}`;
    const msgs = (await check(text)).levels.L2.issues.map((i) => i.message);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toContain('instance at root line 5');
    expect(msgs[1]).toContain('instance at root line 6');
  });

  it('L3: a separate model standing on the floor is info, and a loose part in it is reported once', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n${[0, -24, -48].map((y) => `1 4 0 ${y} 0 ${I} testbrick.dat`).join('\n')}\n1 1 60 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 200 0 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    const l3 = r.levels.L3.issues;
    expect(l3.map((i) => `${i.severity}:${i.code}:${i.model}`)).toEqual(['info:separate-model:main.ldr', 'block:floating:main.ldr']);
    expect(l3[0].message).toContain('1 of its parts are reported on their own');
    expect(l3[1].parts).toHaveLength(1);
    expect(r.levels.L3.stats?.repeatsDropped).toBe(1);
    expect(r.summary.blocking).toBe(1);
  });

  it('L3: a separate model hovering above the floor, touching nothing, floats', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n${[0, -24, -48].map((y) => `1 4 0 ${y} 0 ${I} testbrick.dat`).join('\n')}\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 200 -8 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    const l3 = r.levels.L3.issues;
    expect(l3.map((i) => `${i.severity}:${i.code}`)).toEqual(['block:floating']);
    expect(l3[0].parts).toHaveLength(3);
    expect(l3[0].message).toContain('8 LDU above the floor');
  });

  it('L3: a separate model touching the main body from the side, off the floor, floats (J20)', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    // a brick against the body's side face, 30 LDU up (a touch does not hold it up)
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 20 -30 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    expect(r.levels.L3.issues.map((i) => `${i.severity}:${i.code}`)).toEqual(['block:floating']);
    expect(r.levels.L3.issues[0].message).toContain('which does not hold it up');
  });

  it('L3: a separate model a baseplate thickness (4 LDU) above the floor is info', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 200 -4 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    expect(r.levels.L3.issues.map((i) => `${i.severity}:${i.code}`)).toEqual(['info:separate-model']);
  });

  it('L3: a separate model resting on top of the main body is info', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n${[0, -24].map((y) => `1 4 0 ${y} 0 ${I} testbrick.dat`).join('\n')}\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    // the cart stands on the body's top face, shifted half a brick so no studs mate
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 10 -96 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    expect(r.levels.L3.issues.map((i) => `${i.severity}:${i.code}`)).toEqual(['info:separate-model']);
  });

  it('L3: a separate model whose weight is past the edge of what it sits on floats (J20)', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const at = async (x: number) => {
      const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 ${x} -96 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
      return (await check(text)).levels.L3.issues.map((i) => `${i.severity}:${i.code}`);
    };
    // testbrick is 20 LDU wide: at 9 its centre is over the body, at 11 it is not
    expect(await at(9)).toEqual(['info:separate-model']);
    expect(await at(11)).toEqual(['block:floating']);
  });

  it('L3: a separate model clashing with the main body, with nothing under it, floats (J20)', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 15 -30 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    expect(r.levels.L3.issues.map((i) => `${i.severity}:${i.code}`)).toEqual(['block:floating']);
  });

  it('L3: a separate model level with the main body is on the ground, though another part pokes lower (J20)', async () => {
    const cart = `0 FILE cart.ldr\n0 Cart\n0 Name: cart.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n0 NOFILE\n`;
    const body = [0, -24, -48, -72].map((y) => `1 14 0 ${y} 0 ${I} testbrick.dat`).join('\n');
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n${body}\n1 16 200 0 0 ${I} cart.ldr\n1 16 400 7 0 ${I} cart.ldr\n0 NOFILE\n${cart}${library}`;
    const r = await check(text);
    expect(r.levels.L3.issues.map((i) => `${i.severity}:${i.code}`)).toEqual(['info:separate-model', 'info:separate-model']);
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
      mapper: { part: (p) => p.replace(/\.dat$/, ''), color: (c) => c },
    };
    const r = await check(model(['4 0 0 0', '4 0 -24 0']), { pool });
    expect(r.levels.pool.issues.length).toBeGreaterThan(0);
    expect(r.levels.pool.issues.every((i) => i.severity === 'warn')).toBe(true);
  });
});

describe('trianglesCross', () => {
  const v = (x: number, y: number, z: number) => ({ x, y, z });
  const flat = [v(0, 0, 0), v(10, 0, 0), v(0, 0, 10)] as const;
  it('detects a triangle piercing another', () => {
    expect(trianglesCross(...flat, v(2, -1, 2), v(2, 1, 2), v(3, 1, 5))).toBe(true);
  });
  it('coplanar: overlap facing the same way is a collision; facing away or apart is not', () => {
    expect(trianglesCross(...flat, v(1, 0, 1), v(5, 0, 1), v(1, 0, 5))).toBe(true); // same winding = same facing
    expect(trianglesCross(...flat, v(1, 0, 1), v(1, 0, 5), v(5, 0, 1))).toBe(false); // facing each other: contact
    expect(trianglesCross(...flat, v(20, 0, 0), v(30, 0, 0), v(20, 0, 10))).toBe(false); // apart
  });
  it('treats touching at a vertex or edge as no penetration', () => {
    expect(trianglesCross(...flat, v(2, 0, 2), v(2, 5, 2), v(3, 5, 3))).toBe(false);
    expect(trianglesCross(...flat, v(0, 0, 0), v(10, 0, 0), v(5, 5, 0))).toBe(false);
  });
  it('misses separated triangles', () => {
    expect(trianglesCross(...flat, v(0, 1, 0), v(10, 2, 0), v(0, 3, 10))).toBe(false);
  });
});

describe('L3 square sockets (J4 #5)', () => {
  it('a square female takes a smaller round male', async () => {
    const square = model(['4 0 0 0', '1 0 -24 0']).replace('[secs=R 6 20] [pos=0 24 0]', '[secs=S 16 4] [pos=0 24 0]');
    expect(square).toContain('S 16 4');
    const r = await check(square);
    expect(r.levels.L3.issues).toEqual([]);
    expect(r.summary.blocking).toBe(0);
  });
  it('but not a larger one', async () => {
    const r = await check(model(['4 0 0 0', '1 0 -24 0']).replace('[secs=R 6 4]', '[secs=R 20 4]').replace('[secs=R 6 20] [pos=0 24 0]', '[secs=S 16 4] [pos=0 24 0]'));
    expect(codes(r, 'L3')).toContain('block:floating');
  });
});

describe('lateral offset from either axis (J17b)', () => {
  // a pin along -Y at the origin, and a hole on an axis tilted 2 degrees towards +X that starts 15 LDU up it
  const tilt = (2 * Math.PI) / 180;
  const at = (part: number, gender: 'M' | 'F', start: [number, number, number], axis: [number, number, number]) => {
    const snap: Snap = { kind: 'cyl', gender, origin: start, axis, t0: 0, secs: [{ shape: 'R', radius: 4, length: 20 }], caps: 'none', source: 'test' };
    return { part, snap, start, total: 20 };
  };
  const pin = at(0, 'M', [0, 0, 0], [0, -1, 0]);
  const hole = (x: number) => at(1, 'F', [x, -15, 0], [Math.sin(tilt), -Math.cos(tilt), 0]);
  const both = (x: number) => [snapsConnect(pin, hole(x), DEFAULT_L3), snapsConnect(hole(x), pin, DEFAULT_L3)];
  it('over the limit from one axis and under it from the other connects, in both orders', () => {
    expect(both(0.7)).toEqual([true, true]); // 0.70 from the pin's axis, 0.18 from the hole's
    expect(both(-0.3)).toEqual([true, true]); // 0.30 and 0.82
  });
  it('over the limit from both axes does not connect, in either order', () => {
    expect(both(1.3)).toEqual([false, false]); // 1.30 and 0.78
  });
});

describe('ball joints are nominal fits (J8b)', () => {
  const gen = (gender: 'M' | 'F', ball?: number): Snap => ({ kind: 'gen', gender, origin: [0, 0, 0], axis: [0, 1, 0], t0: 0, secs: [], caps: 'none', source: 't', ...(ball ? { ball } : {}) });
  it('a sphere-bounded ball and socket pair is a fit', () => {
    expect(isBallJoint(gen('M', 8), gen('F', 8))).toBe(true);
    expect(isFit(gen('F', 12.7), gen('M', 12.7))).toBe(true);
  });
  it('other generic snaps, and two balls, are not', () => {
    expect(isFit(gen('M'), gen('F'))).toBe(false);
    expect(isFit(gen('M', 8), gen('F'))).toBe(false);
    expect(isFit(gen('M', 8), gen('M', 8))).toBe(false);
  });
  it('the parser keeps the sphere radius of SNAP_GEN only', () => {
    const parseSnaps = (text: string) => text.split('\n').flatMap((l) => snapsFromMeta(parseSnapMeta(l.slice(2))!, 't'));
    const snaps = parseSnaps('0 !LDCAD SNAP_GEN [gender=M] [bounding=sph 12.7]\n0 !LDCAD SNAP_GEN [gender=F] [bounding=box 14 6 8]');
    expect(snaps.map((x) => x.ball)).toEqual([12.7, undefined]);
  });
});

describe('Studio names and colors (J2, J4 #10)', () => {
  it('lists LDraw candidates for Studio and BrickLink names', () => {
    expect(studioPartCandidates('bl_2431pb848.dat')).toEqual(['2431pb848.dat', '2431.dat']);
    expect(studioPartCandidates('3626cpb2145.dat')).toEqual(['3626c.dat']);
    expect(studioPartCandidates('4790b.dat')).toEqual(['52395.dat']);
    expect(studioPartCandidates('3001.dat')).toEqual([]);
  });
  it('checks a Studio-only part and color as the plain LDraw ones, with warnings', async () => {
    const text = model(['4 0 0 0', '100005 0 -24 0']).replace(/(1 100005 .*)testbrick\.dat/, '$1bl_testbrickpb12.dat');
    const r = await check(text, { brickLinkColor: (bl: number) => (bl === 5 ? 4 : null) });
    expect(codes(r, 'L1')).toEqual(['warn:studio-part', 'warn:studio-color']);
    expect(r.levels.L1.issues[0].message).toContain('bl_testbrickpb12.dat is not an LDraw part');
    expect(r.levels.L1.issues[0].message).toContain('checked as testbrick.dat');
    expect(r.levels.L1.issues[1].message).toContain('checked as LDraw color 4');
    expect(r.summary.blocking).toBe(0);
  });
  it('an unknown Studio color without a BrickLink match still blocks', async () => {
    const r = await check(model(['4 0 0 0', '100099 0 -24 0']), { brickLinkColor: () => null });
    expect(codes(r, 'L1')).toEqual(['block:color']);
  });
});

describe('Studio submodels (J4 #7)', () => {
  // sub.ldr holds two bricks a brick apart; main.ldr puts the brick between them
  const text = (header: string) => {
    const sub = `0 FILE sub.ldr\n0 Area\n0 Name: sub.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n1 4 0 -48 0 ${I} testbrick.dat\n0 NOFILE\n`;
    return `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n${header}0 !LDRAW_ORG Model\n1 16 0 0 0 ${I} sub.ldr\n1 14 0 -24 0 ${I} testbrick.dat\n0 NOFILE\n${sub}${library}`;
  };
  it('a group floating only in its submodel blocks in an LDraw file', async () => {
    const r = await check(text(''));
    expect(codes(r, 'L3')).toContain('block:floating');
    expect(r.summary.pass).toBe(false);
  });
  it('warns in a Studio file, where submodels are areas', async () => {
    const r = await check(text('0 NumOfBricks 3\n'));
    expect(codes(r, 'L3')).toEqual(['warn:submodel-floating']);
    expect(r.summary.pass).toBe(true);
    expect(r.levels.L3.stats?.studioSubmodelWarnings).toBe(1);
  });
  it('a part floating in the full model still blocks in a Studio file', async () => {
    const r = await check(text('0 NumOfBricks 3\n').replace(`1 14 0 -24 0 ${I} testbrick.dat\n`, `1 14 0 -24 0 ${I} testbrick.dat\n1 1 200 0 0 ${I} testbrick.dat\n`));
    expect(codes(r, 'L3')).toContain('block:floating');
  });
});

describe('fixedColors', () => {
  it('lists colors a part hard-codes, through its subparts, without 16 and 24', () => {
    const doc = parseLDraw(
      [
        '0 FILE hub.dat', '0 Hub', '0 !LDRAW_ORG Part', '1 16 0 0 0 1 0 0 0 1 0 0 0 1 body.dat', '1 14 0 10 0 1 0 0 0 1 0 0 0 1 bottom.dat', '2 24 0 0 0 1 1 1',
        '0 FILE body.dat', '0 ~Body', '0 !LDRAW_ORG Subpart', '3 16 0 0 0 1 0 0 0 0 1', '3 71 0 0 0 1 0 0 0 0 1',
        '0 FILE bottom.dat', '0 ~Bottom', '0 !LDRAW_ORG Subpart', '3 16 0 0 0 1 0 0 0 0 1',
      ].join('\n'),
    );
    const resolver = new Resolver([], doc);
    expect(fixedColors(resolver)('hub.dat')).toEqual([71, 14]);
    expect(fixedColors(resolver)('body.dat')).toEqual([71]);
  });
});
