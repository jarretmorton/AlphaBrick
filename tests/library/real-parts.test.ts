/**
 * Checker regressions on real LDraw and Shadow-library parts. Runs only
 * where the libraries are available (the calibrate Action fetches them;
 * locally set ALPHABRICK_LIBRARY_URL/ALPHABRICK_SHADOW_URL or fetch them).
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectionModel, parseLDraw, Resolver, type Snap } from '@alphabrick/core';
import { cachePaths, defaultLibrarySources, defaultShadowLibrary } from '@alphabrick/core/node';
import { checkModel, DEFAULT_L3, drivePair, figurePair, FLEXIBLE_DESCRIPTION, snapsConnect, type CheckReport } from '@alphabrick/check';

const haveLibrary = existsSync(join(cachePaths().ldraw, 'parts')) || !!process.env.ALPHABRICK_LIBRARY_URL;
const haveShadow = existsSync(join(cachePaths().shadow, 'parts')) || !!process.env.ALPHABRICK_SHADOW_URL;

const I = '1 0 0 0 1 0 0 0 1';
const Z = '0 0 -1 0 1 0 1 0 0'; // local x -> world z
async function check(lines: string[]): Promise<CheckReport> {
  const doc = parseLDraw(`0 Test\n0 Name: test.ldr\n0 !LDRAW_ORG Model\n${lines.map((l) => `1 ${l}`).join('\n')}\n`, 'test.ldr');
  const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: true });
  return checkModel(doc, resolver, defaultShadowLibrary());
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

describe.skipIf(!haveLibrary || !haveShadow)('minifig hand clip 3820 (J4 #6)', () => {
  // a bar (R4) along the clip axis, through a point given in hand coordinates
  async function heldAt(point: [number, number, number]) {
    const resolver = new Resolver(defaultLibrarySources(), undefined, { libraryFirst: true });
    await resolver.loadTree('3820.dat');
    const cm = new ConnectionModel(resolver, defaultShadowLibrary());
    await cm.preload('3820.dat');
    const clips = cm.snaps('3820.dat').filter((s) => s.kind === 'clp');
    const axis = clips[0].axis;
    const bar: Snap = { kind: 'cyl', gender: 'M', origin: [point[0] - axis[0] * 10, point[1] - axis[1] * 10, point[2] - axis[2] * 10], axis, t0: 0, secs: [{ shape: 'R', radius: 4, length: 20 }], caps: 'one', source: 'test' };
    const world = (s: Snap, part: number) => ({ part, snap: s, total: s.secs.reduce((t, x) => t + x.length, 0), start: [s.origin[0] + s.axis[0] * s.t0, s.origin[1] + s.axis[1] * s.t0, s.origin[2] + s.axis[2] * s.t0] as [number, number, number] });
    return { clips: clips.length, held: clips.some((c) => snapsConnect(world(c, 0), world(bar, 1), DEFAULT_L3)) };
  }
  it('holds a tool on the current grip axis', async () => {
    expect(await heldAt([0, -0.823, -9.895])).toEqual({ clips: 2, held: true });
  });
  it('holds a tool where OMR models put it (0.669 LDU off, pre-2018 hand)', async () => {
    expect((await heldAt([0, -0.991, -9.247])).held).toBe(true);
  });
  it('does not hold a bar 1.5 LDU off both', async () => {
    expect((await heldAt([0, -0.823 + 1.5 * 0.2504, -9.895 - 1.5 * 0.9681])).held).toBe(false);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('connection data supplements (J4 #9)', () => {
  it('a stud in the centre tube of a 2 x 8 plate connects (tubes)', async () => {
    // 1 x 1 plate under 3034, its stud in the tube at x = 20 (half a stud off the anti-studs)
    const r = await check([`4 0 0 0 ${I} 3034.dat`, `1 20 8 0 ${I} 3024.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a 1 x 1 plate half a stud off the tube line still floats', async () => {
    const r = await check([`4 0 0 0 ${I} 3034.dat`, `1 20 8 5 ${I} 3024.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
  it('a round 1 x 1 plate between four studs connects (gaps)', async () => {
    const r = await check([`4 0 0 0 ${I} 3032.dat`, `1 0 -8 0 ${I} 6141.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a round 1 x 1 brick between four studs connects (gaps)', async () => {
    const r = await check([`4 0 0 0 ${I} 3032.dat`, `1 0 -24 0 ${I} 3062b.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('as in OMR 7641-1: a round 1 x 1 brick between the four studs of a 2 x 2 round brick connects (gaps)', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 6143.dat`, `14 0 -24 0 ${I} 3062b.dat`]))).toEqual([]);
    expect(blocking(await check([`4 0 0 0 ${I} 3001.dat`, `14 20 -24 0 ${I} 3062b.dat`]))).toEqual([]);
  });
  it('a round 1 x 1 brick 5 LDU off the gap of a brick still blocks', async () => {
    expect((await check([`4 0 0 0 ${I} 3001.dat`, `14 5 -24 0 ${I} 3062b.dat`])).summary.pass).toBe(false);
  });
  it('a round 1 x 1 plate 5 LDU off the gap still floats', async () => {
    const r = await check([`4 0 0 0 ${I} 3032.dat`, `1 5 -8 0 ${I} 6141.dat`]);
    expect(r.summary.pass).toBe(false);
  });
  it('a pin through a wall hole of 61904 connects (three-axis Shadow grid)', async () => {
    const r = await check([`4 0 0 0 ${I} 61904.dat`, `1 25 0 -30 ${I} 2780.dat`]);
    expect(blocking(r).filter((c) => c.startsWith('L3'))).toEqual([]);
  });
});

// causes of held-out 7's false alarms, each with a wrong placement that must still block
describe.skipIf(!haveLibrary || !haveShadow)('held-out 7 fixes', () => {
  it('a round part between four studs connects on special and printed parts too', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 2450.dat`, `1 -10 -24 10 ${I} 3062b.dat`]))).toEqual([]);
    expect(blocking(await check([`4 0 0 0 ${I} 3001p01.dat`, `1 0 -24 0 ${I} 3062b.dat`]))).toEqual([]);
    expect((await check([`4 0 0 0 ${I} 2450.dat`, `1 -5 -24 10 ${I} 3062b.dat`])).summary.pass).toBe(false);
  });
  it('a plant base between the four studs of a round brick connects; 5 LDU off does not', async () => {
    expect(blocking(await check([`70 0 0 0 ${I} 3941.dat`, `2 0 -16 0 ${I} 6255.dat`]))).toEqual([]);
    expect((await check([`70 0 0 0 ${I} 3941.dat`, `2 5 -16 0 ${I} 6255.dat`])).summary.pass).toBe(false);
  });
  it('a rack takes studs from below, on its holes only', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3034.dat`, `7 0 -14 10 ${I} 2428.dat`]))).toEqual([]);
    expect((await check([`4 0 0 0 ${I} 3034.dat`, `7 0 -20 10 ${I} 2428.dat`])).summary.pass).toBe(false);
  });
  it('a stretched, mirrored piece of cable is fine; the same matrix on a plate blocks', async () => {
    const m = '1 0 0 0 1 0 0 0 -4';
    expect(blocking(await check([`0 0 0 0 ${m} 993.dat`])).filter((c) => c.startsWith('L1'))).toEqual([]);
    expect(blocking(await check([`0 0 0 0 ${m} 3023.dat`])).filter((c) => c.startsWith('L1'))).not.toEqual([]);
  });
});

describe('part names (held-out 7)', () => {
  it('bare cable is flexible; plugs, motors with a cable and bricks with a cable cutout are not', () => {
    for (const d of ['~Electric Cable 3LDU Twin', '~Electric Cable 3LDU Twin End for Plug Twin', '~Electric Mindstorms NXT Cable Segment', '~Electric Power Functions 4-Wire Ribbon Cable Segment', 'Cable Flexible 22L with 2 Bar Connectors', 'Cable 8L Curved Flexible with Bars', '=Tyre 6.4/ 75 x 8 Shallow Offset Tread'])
      expect(FLEXIBLE_DESCRIPTION.test(d), d).toBe(true);
    for (const d of ['Electric Cable Converter with NXT and RCX Connectors', 'Electric Cable White with Plugs (Type 1) Twin Hollow Pin', 'Electric Plug (Type 1) Twin with Hollow Pin with Cable End', 'Electric Control+ L Motor with Coiled Cable', 'Brick 1 x 2 with Cable Cutout', '~Electric Mindstorms EV3 Cable Connector Socket'])
      expect(FLEXIBLE_DESCRIPTION.test(d), d).toBe(false);
  });
  it('racks, winders and monorail gears mesh; two pieces of track do not', () => {
    expect(drivePair('Rack Winder 2 x 4 x 2 Axle', 'Rack 1 x 20')).toBe(true);
    expect(drivePair('~Monorail Motor - Brass Metal Twelve Tooth Gear', 'Monorail Track Ramp Upper Section')).toBe(true);
    expect(drivePair('Technic Gear 8 Tooth', '=Technic Gear 24 Tooth with Single Axle Hole')).toBe(true);
    expect(drivePair('Monorail Track Straight 4 x 8', 'Monorail Track Ramp Upper Section')).toBe(false);
    expect(drivePair('Rack 1 x 20', 'Plate 2 x 4')).toBe(false);
    expect(drivePair('Technic Gear 8 Tooth', 'Technic Gearbox 4 x 4 x 2')).toBe(false);
  });
  it('a figure\'s own parts may overlap; its accessories and doubled parts may not', () => {
    expect(figurePair('Figure Friends Female Head with Blue Eyes Pattern', 'Figure Friends Hair Long Wavy')).toBe(true);
    expect(figurePair('Figure Friends Girl Torso', 'Figure Friends Hips and Legs')).toBe(true);
    expect(figurePair('Figure Friends Head', 'Figure Friends Head')).toBe(false);
    expect(figurePair('Figure Friends Cutlery Knife', 'Figure Friends Cutlery Fork')).toBe(false);
    expect(figurePair('Figure Friends Head', 'Figure Friends Hair Dryer')).toBe(false);
    expect(figurePair('Figure Friends Legs', 'Plate 2 x 2')).toBe(false);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('nominal fits (J4 #3)', () => {
  // placements from OMR 10174-1, which collide at the 0.5 LDU inset
  it('an axle in a round brick axle hole is a fit, not a collision', async () => {
    const r = await check([`71 0 0 0 ${I} 3941.dat`, `0 0 78 0 0 0.866 0.5 1 0 0 0 0.5 -0.866 3707.dat`]);
    expect(blocking(r)).toEqual([]);
    expect(r.levels.L2.stats?.fitPairs).toBe(1);
  });
  it('a bar through a cone is a fit', async () => {
    const r = await check([`71 0 0 0 0 0 -1 -1 0 0 0 1 0 4095.dat`, `72 0 0 16 0 0 1 -1 0 0 0 -1 0 4589.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('an axle through a liftarm hole is a fit', async () => {
    const r = await check([`72 -20 0 -20 0 -1 0 -1 0 0 0 0 -1 32271.dat`, `71 0 -32 -164 1 0 0 0 0.111 0.994 0 -0.994 0.111 32073.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('the same axle 2 LDU off the hole axis still collides', async () => {
    const r = await check([`71 0 0 0 ${I} 3941.dat`, `0 2 78 0 0 0.866 0.5 1 0 0 0 0.5 -0.866 3707.dat`]);
    expect(blocking(r)).toContain('L2:collision');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('ball joints (J8b)', () => {
  // 2739a's socket is at its origin; 6628's ball centre at its x -10
  const link = `0 0 0 0 ${I} 2739a.dat`;
  const towball = (x: number, y: number, z: number) => `0 ${10 + x} ${y} ${z} ${I} 6628.dat`;
  it('a ball seated within the 1 LDU join tolerance is a fit, compared at 2 LDU', async () => {
    const r = await check([link, towball(0.8, 0, 0)]);
    expect(blocking(r)).toEqual([]);
    expect(r.levels.L2.stats?.fitPairs).toBe(1);
    expect(blocking(await check([link, towball(0, 0, 1)]))).toEqual([]);
  });
  it('a misplaced ball (3 LDU off the socket centre) gets no edge and still blocks', async () => {
    const r = await check([link, towball(3, 0, 0)]);
    expect(blocking(r)).toContain('L2:collision');
    expect(blocking(r)).toContain('L3:floating');
    expect(blocking(await check([link, towball(0, 3, 0)]))).toContain('L3:floating');
  });
  it('as in OMR 8110-1: towballs 4.3 and 5.3 LDU off the steering link sockets block', async () => {
    // relative placements of 8110 - axlefront.ldr 10989 / submodel-8.ldr 14684 (world snaps: ball 60 -20 340, socket 55.8 -19.316 339.838)
    expect(blocking(await check([link, towball(4.2, -0.684, 0.162)]))).toContain('L3:floating');
  });
  it('a Technic ball in a ball socket connects in any pose', async () => {
    for (const m of [I, '0.866 0.5 0 -0.5 0.866 0 0 0 1', '0.5 0 0.866 0 1 0 -0.866 0 0.5'])
      expect(blocking(await check([`0 0 0 0 ${I} 32172.dat`, `4 0 0 0 ${m} 32474.dat`]))).toEqual([]);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('hub pinned into a rim (J8b: 44772 pegholes)', () => {
  // OMR 8110-1 (8110 - axlefront.ldr 10893 in rim 526), relative to the hub, without its 5 deg turn
  const hub = `72 0 0 0 0 0 1 0 1 0 -1 0 0 92909.dat`;
  const rim = (x: number, m = '0 0 1 0 -1 0 1 0 0') => `71 ${x} 0 0 ${m} 44772.dat`;
  it("the hub's three pins in the rim's pegholes are pin fits: connected, compared at 2 LDU", async () => {
    const r = await check([hub, rim(-15)]);
    expect(blocking(r)).toEqual([]);
    expect(r.levels.L2.stats?.fitPairs).toBe(1);
  });
  it('a rim turned 30 deg off the pins floats; one pushed 10 LDU onto the hub collides', async () => {
    expect(blocking(await check([hub, rim(-15, '0 0 1 0.5 -0.866 0 0.866 0.5 0')]))).toContain('L3:floating');
    expect(blocking(await check([hub, rim(-5)]))).toContain('L2:collision');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('meshing drive parts (J4 #2)', () => {
  const rz = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180).toFixed(4);
    const s = Math.sin((deg * Math.PI) / 180).toFixed(4);
    return `${c} ${-s} 0 ${s} ${c} 0 0 0 1`;
  };
  it('two 16-tooth gears 2 studs apart mesh, in any tooth phase', async () => {
    for (const d of [0, 5.625]) {
      const r = await check([`7 0 0 0 ${I} 4019.dat`, `7 40 0 0 ${rz(d)} 4019.dat`]);
      expect(blocking(r)).not.toContain('L2:collision');
      expect(r.levels.L2.stats?.meshingPairs).toBe(1);
    }
  });
  it('an 8-tooth gear on a 16-tooth gear 1.5 studs apart meshes', async () => {
    const r = await check([`7 0 0 0 ${I} 4019.dat`, `7 30 0 0 ${I} 3647.dat`]);
    expect(blocking(r)).not.toContain('L2:collision');
  });
  it('a gear sunk into a Technic brick still collides (only drive pairs are relaxed)', async () => {
    const r = await check([`4 0 0 0 ${I} 3700.dat`, `7 0 10 6 ${I} 4019.dat`]);
    expect(blocking(r)).toContain('L2:collision');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('flexible segment runs (J4 #1)', () => {
  // a pneumatic tube drawn as 1-LDU segments stretched 4x along x, lying on two bricks 20 LDU apart
  const X4 = '0 4 0 -1 0 0 0 0 1'; // local y (segment length) -> world x, scaled 4
  const hose = (skip = -1) =>
    Array.from({ length: 25 }, (_, k) => k)
      .filter((k) => k !== skip)
      .map((k) => `0 ${k * 4} -5 0 ${X4} 71533k03.dat`);
  it('a hose run joins two bricks: one warning, nothing blocks', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `4 100 0 0 ${I} 3001.dat`, ...hose()]);
    expect(blocking(r)).toEqual([]);
    const runs = r.levels.L3.issues.filter((i) => i.code === 'flexible-run');
    expect(runs).toHaveLength(1);
    expect(runs[0].severity).toBe('warn');
    expect(runs[0].message).toContain('25 segments');
  });
  it('a hose with a segment missing leaves the bricks apart', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `4 100 0 0 ${I} 3001.dat`, ...hose(14)]);
    expect(blocking(r)).toContain('L3:floating');
    expect(r.levels.L3.issues.filter((i) => i.code === 'flexible-run')).toHaveLength(2);
  });
  it('a stretched part that is not a segment still blocks', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `4 0 -24 0 1 0 0 0 1.2 0 0 0 1 3001.dat`]);
    expect(blocking(r)).toContain('L1:rotation');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('control stick pivot (J4 #9)', () => {
  it('a stick on the drawn pivot of 4592 connects', async () => {
    const r = await check([`0 0 0 0 ${I} 4592.dat`, `14 0 -2 0 ${I} 4593.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a stick at the legacy (Shadow) position, the base origin, connects', async () => {
    const r = await check([`0 0 0 0 ${I} 4592.dat`, `14 0 0 0 ${I} 4593.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a stick 1 LDU above the drawn pivot floats', async () => {
    const r = await check([`0 0 0 0 ${I} 4592.dat`, `14 0 -3 0 ${I} 4593.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('wing 2 x 3 undersides (J4 #9)', () => {
  it('a 1 x 2 brick under the studded side of 43722 connects', async () => {
    const r = await check([`4 10 8 -10 ${Z} 3004.dat`, `14 0 0 0 ${I} 43722.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a 1 x 1 brick under the wide end of 43723 connects', async () => {
    const r = await check([`4 10 8 20 ${I} 3005.dat`, `14 0 0 0 ${I} 43723.dat`]);
    expect(blocking(r)).toEqual([]);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('embedded copies of official parts (held-out 2 cluster 2)', () => {
  const run = async (copy: string) => {
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} 3001.dat\n1 1 0 -24 0 ${I} main - 3001.dat\n0 NOFILE\n`
      + `0 FILE main - 3001.dat\n0 3001\n0 Name: main - 3001.dat\n0 !LDRAW_ORG Unofficial_Part\n${copy}\n0 NOFILE\n`;
    const doc = parseLDraw(text);
    return checkModel(doc, new Resolver(defaultLibrarySources(), doc), defaultShadowLibrary());
  };
  const l3 = (r: CheckReport, code: string) => r.levels.L3.issues.filter((i) => i.code === code);
  it('a copy with the official bounding box takes its data and description, listed as info', async () => {
    // the official geometry without its studs and tubes: same box, no connection data of its own
    const r = await run(`4 16 -40 0 -20 40 0 -20 40 0 20 -40 0 20\n4 16 -40 24 -20 40 24 -20 40 24 20 -40 24 20\n3 16 -40 -4 0 -40 -4 0.01 -40 -4 0.02`);
    expect(l3(r, 'embedded-official').map((i) => i.subject)).toEqual(['main - 3001.dat']);
    expect(blocking(r)).toEqual([]);
  });
  it('a copy whose box differs by more than 0.5 LDU warns and keeps no connection data', async () => {
    const r = await run(`4 16 -40 0 -20 40 0 -20 40 0 20 -40 0 20\n4 16 -40 26 -20 40 26 -20 40 26 20 -40 26 20\n3 16 -40 -4 0 -40 -4 0.01 -40 -4 0.02`);
    expect(l3(r, 'embedded-official')).toEqual([]);
    expect(l3(r, 'embedded-no-connection-data')[0].message).toContain('differs from official 3001.dat by 2');
    expect(l3(r, 'no-connection-data')[0].message).toContain('main - 3001.dat');
  });
  // the official box with its underside sockets as snap lines (J17b)
  const box = (h: number) => `4 16 -40 0 -20 40 0 -20 40 0 20 -40 0 20\n4 16 -40 ${h} -20 40 ${h} -20 40 ${h} 20 -40 ${h} 20\n3 16 -40 -4 0 -40 -4 0.01 -40 -4 0.02`;
  const sockets = (pos: string) => `0 !LDCAD SNAP_CYL [gender=F] [caps=one] [secs=S 6 4] ${pos}[grid=C 4 C 2 20 20]`;
  it('a copy whose own snap lines have no position takes the official data', async () => {
    const r = await run(`${box(24)}\n${sockets('')}`);
    expect(l3(r, 'embedded-official').map((i) => i.subject)).toEqual(['main - 3001.dat']);
    expect(blocking(r)).toEqual([]);
  });
  it('a copy with a position on any snap line keeps its own data', async () => {
    const r = await run(`${box(24)}\n${sockets('[pos=0 24 0] ')}\n${sockets('')}`);
    expect(r.levels.L3.issues.filter((i) => i.code.startsWith('embedded-'))).toEqual([]);
    expect(blocking(r)).toEqual([]);
  });
  it('a copy without positions whose box differs by more than 0.5 LDU keeps its own data and warns', async () => {
    const r = await run(`${box(26)}\n${sockets('')}`);
    expect(l3(r, 'embedded-official')).toEqual([]);
    expect(l3(r, 'embedded-no-connection-data')[0].message).toContain('have no positions: main - 3001.dat (bounding box differs from official 3001.dat by 2');
    expect(l3(r, 'no-connection-data')).toEqual([]);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('soft parts at the compliant inset (held-out 2 cluster 4)', () => {
  const collisions = (r: CheckReport) => r.levels.L2.issues.filter((i) => i.code === 'collision').length;
  it('a pneumatic tube end pressed 1.5 LDU into a brick does not collide', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `0 44.5 0 0 ${I} 165.dat`]);
    expect(collisions(r)).toBe(0);
  });
  it('a cone pressed 1.5 LDU into a brick still collides', async () => {
    const r = await check([`4 0 0 0 ${I} 3001.dat`, `0 48.5 0 0 ${I} 4589.dat`]);
    expect(collisions(r)).toBe(1);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('generated hose paths (held-out 2 cluster 4)', () => {
  const run = async (meta: string) => {
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 16 0 0 0 ${I} hose.ldr\n0 NOFILE\n`
      + `0 FILE hose.ldr\n0 hose\n0 Name: hose.ldr\n${meta}\n1 16 0 0 0 ${I} 165.dat\n1 16 0 0 80 ${I} 165.dat\n0 NOFILE\n`;
    const doc = parseLDraw(text);
    return checkModel(doc, new Resolver(defaultLibrarySources(), doc), defaultShadowLibrary());
  };
  it('the tube ends of an LDCad path whose segments are not parts are one body', async () => {
    const r = await run('0 !LDCAD PATH_CAP [group=start] [color=16] [part=165.dat]');
    expect(blocking(r)).toEqual([]);
    expect(r.levels.L3.stats?.components).toBe(1);
  });
  it('the same file without path metas: the tube ends are two bodies', async () => {
    const r = await run('0 // not a path');
    expect(r.levels.L3.stats?.components).toBe(2);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('stickers on the face they lie on (held-out 2 cluster 10)', () => {
  // 4622303c spans y -0.25..0; the 2 x 2 tile's top face is at y 0
  it('a sticker 1.5 LDU above a tile counts as attached', async () => {
    const r = await check([`4 0 0 0 ${I} 3068b.dat`, `15 0 -1.5 0 ${I} 4622303c.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a sticker 3 LDU above a tile floats', async () => {
    const r = await check([`4 0 0 0 ${I} 3068b.dat`, `15 0 -3 0 ${I} 4622303c.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
  it('a brick 1.5 LDU above a tile still floats', async () => {
    const r = await check([`4 0 0 0 ${I} 3068b.dat`, `15 0 -25.5 0 ${I} 3003.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('train bogie pin in a train base (held-out 2 cluster 9)', () => {
  it('4092a with its collar in a 4093c hole connects', async () => {
    const r = await check([`0 0 0 0 ${I} 4093c.dat`, `0 -180 8 0 ${I} 4092a.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('4092a 6 LDU beside the hole floats', async () => {
    const r = await check([`0 0 0 0 ${I} 4093c.dat`, `0 -174 8 0 ${I} 4092a.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('round 1 x 1 between the studs of 4032a (held-out 2 cluster 6)', () => {
  it('6141 on the centre of 4032a connects', async () => {
    const r = await check([`0 0 0 0 ${I} 4032a.dat`, `0 0 -8 0 ${I} 6141.dat`]);
    expect(blocking(r)).toEqual([]);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('gaps between submodel instances', () => {
  // base.ldr: 3031 with 87580 on it; plume.ldr: 4728 at y -24, placed at y -16, so 8 LDU above the jumper
  const run = async (plumeY: number) => {
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 16 0 0 0 ${I} base.ldr\n1 16 0 ${plumeY} 0 ${I} plume.ldr\n0 NOFILE\n`
      + `0 FILE base.ldr\n0 base\n0 Name: base.ldr\n1 4 0 0 0 ${I} 3031.dat\n1 4 0 -8 0 ${I} 87580.dat\n0 NOFILE\n`
      + `0 FILE plume.ldr\n0 plume\n0 Name: plume.ldr\n1 2 0 -24 0 ${I} 4728.dat\n0 NOFILE\n`;
    const doc = parseLDraw(text);
    return checkModel(doc, new Resolver(defaultLibrarySources(), doc), defaultShadowLibrary());
  };
  it('a plume instance 8 LDU above the base instance floats, as the same parts in one file do', async () => {
    const r = await run(-16);
    expect(blocking(r)).toContain('L3:floating');
    expect(r.levels.L3.issues.find((i) => i.code === 'floating')?.parts?.map((p) => p.part)).toEqual(['4728.dat']);
  });
  it('the plume on the jumper stud connects', async () => {
    const r = await run(-8);
    expect(blocking(r)).toEqual([]);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('87580 jumper has only its centre stud', () => {
  it('a 1 x 1 brick on the centre stud connects', async () => {
    const r = await check([`4 0 0 0 ${I} 87580.dat`, `1 0 -24 0 ${I} 3005.dat`]);
    expect(blocking(r)).toEqual([]);
  });
  it('a 1 x 1 brick on a corner floats: the jumper has no corner studs', async () => {
    const r = await check([`4 0 0 0 ${I} 87580.dat`, `1 10 -24 10 ${I} 3005.dat`]);
    expect(blocking(r)).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('6254 ice cream scoops: the ball on top', () => {
  // a scoop on a round plate's stud, a second scoop pressed onto the first one's ball, a cone pressed onto the second
  const run = async (press: number) => {
    const s2 = -8 - 19.562 - 8 + press;
    const cone = s2 - 19.562 - 24 + press;
    const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 15 0 0 0 ${I} 6141.dat\n1 15 0 -8 0 ${I} 6254.dat\n1 15 0 ${s2} 0 ${I} 6254.dat\n1 4 0 ${cone} 0 ${I} 4589.dat\n0 NOFILE\n`;
    const doc = parseLDraw(text);
    return checkModel(doc, new Resolver(defaultLibrarySources(), doc), defaultShadowLibrary());
  };
  it('a scoop and a cone pressed onto scoop balls connect, with no collision', async () => {
    const r = await run(0);
    expect(blocking(r)).toEqual([]);
  });
  it('resting on the ball without pressing it in (4.64 LDU higher) floats', async () => {
    const r = await run(-4.64);
    expect(blocking(r)).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('monorail track joints (held-out 3 cluster 1: data right, no override)', () => {
  // from OMR 6399-1 main.ldr lines 20-23, relative to the 2670: joiners on the end studs
  // drawn by s/2670s01.dat (x 50 and 70 from the centre, 32 LDU out), the curve on the end
  const plates = (x: number) => [`7 ${x} 10 40 1 0 0 0 0 1 0 -1 0 3710.dat`, `7 ${x} 10 -40 1 0 0 0 0 -1 0 1 0 3710.dat`];
  it('two straights butted end to end and joined by 3710 plates on both sides connect', async () => {
    const r = await check([`7 0 0 0 ${I} 2670.dat`, `7 160 0 0 ${I} 2670.dat`, ...plates(80)]);
    expect(blocking(r)).toEqual([]);
  });
  it('a straight joined to a quarter curve connects', async () => {
    const r = await check([`7 0 0 0 ${I} 2670.dat`, `7 -480 0 -160 0 0 -1 0 1 0 1 0 0 2672.dat`, ...plates(-80)]);
    expect(blocking(r)).toEqual([]);
  });
  it('joiners 2 LDU along the track from the joint (as 6399-1 lines 46-47) still block', async () => {
    const r = await check([`7 0 0 0 ${I} 2670.dat`, `7 160 0 0 ${I} 2670.dat`, ...plates(82)]);
    expect(r.summary.pass).toBe(false);
  });
  it('a straight 2 LDU beside the next one (as 6399-1 lines 37 and 50) still blocks', async () => {
    const r = await check([`7 0 0 0 ${I} 2670.dat`, `7 160 0 2 ${I} 2670.dat`, ...plates(80)]);
    expect(r.summary.pass).toBe(false);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('monorail motor box on the motor (held-out 3 cluster 3)', () => {
  // the 2619 box seats its collar (y 12) on the 2683 case top (y -2): box origin 14 above the motor's
  const motor = `0 0 0 0 ${I} 2684c01.dat`;
  const box = (y: number) => `16 0 ${y} 0 ${I} 2619.dat`;
  it('a box seated on the case top connects', async () => {
    const r = await check([motor, box(-14)]);
    expect(blocking(r)).toEqual([]);
  });
  it('a box 2 LDU low (as 6399-1 train B) collides with the case', async () => {
    const r = await check([motor, box(-12)]);
    expect(blocking(r)).toContain('L2:collision');
  });
  it('a box 4 LDU low floats: no stud layer below the case top (2683 override)', async () => {
    const r = await check([motor, box(-10)]);
    expect(blocking(r)).toContain('L3:floating');
  });
  it('a tile on the box side studs connects; 2 LDU low (as 6399-1) it blocks', async () => {
    const tile = (y: number) => `15 20 ${y} -40 -1 0 0 0 0 1 0 1 0 2412b.dat`;
    expect(blocking(await check([motor, box(-14), tile(16)]))).toEqual([]);
    expect(blocking(await check([motor, box(-14), tile(14)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('obsolete flower stem 3741 base (held-out 3 cluster 5)', () => {
  // 3741c01 places the 16 LDU base with its bottom at y 0
  const stem = (x: number, y: number, z: number) => `2 ${x} ${y} ${z} ${I} 3741c01.dat`;
  it('a stem on a stud connects (socket under the base)', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3032.dat`, stem(10, 0, 10)]))).toEqual([]);
  });
  it('a stem between four studs connects (R8 base ring in the gap)', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3032.dat`, stem(0, 0, 0)]))).toEqual([]);
  });
  it('a stem half a stud off, or 4 LDU above its stud, still blocks', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3032.dat`, stem(20, 0, 10)]))).toContain('L3:floating');
    expect(blocking(await check([`4 0 0 0 ${I} 3032.dat`, stem(10, -4, 10)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('gaps on the 309p04 road baseplate (held-out 3 cluster 5)', () => {
  // 6399-1 station 2 line 545, relative to its baseplate: a 3741a stem between four studs
  it('a flower stem between four refuge studs connects', async () => {
    expect(blocking(await check([`2 0 0 0 ${I} 309p04.dat`, `4 -310 -13 210 ${I} 3741ac01.dat`]))).toEqual([]);
  });
  it('the stem 5 LDU off the gap still blocks', async () => {
    expect((await check([`2 0 0 0 ${I} 309p04.dat`, `4 -305 -13 210 ${I} 3741ac01.dat`])).summary.pass).toBe(false);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('seats on the 2687 monorail base (held-out 3 cluster 5: data right, no override)', () => {
  const seat = (y: number) => `14 40 ${y} 0 0 0 -1 0 1 0 1 0 0 4079.dat`;
  it('a seat on the middle-row studs connects', async () => {
    expect(blocking(await check([`0 0 0 0 ${I} 2687.dat`, seat(-8)]))).toEqual([]);
  });
  it('a seat one plate up with nothing under it (as 6399-1 train C) floats', async () => {
    expect(blocking(await check([`0 0 0 0 ${I} 2687.dat`, seat(-16)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('3644 door in the 3581 shutter holder (held-out 3 cluster 5: data right, no override)', () => {
  // the lug spans z -10 to -16, its hole at -13 (Shadow); the door's drawn hinge edge is at its x 0, z 0
  const door = (z: number) => `0 0 -48 ${z} 0 0 1 0 1 0 -1 0 0 3644.dat`;
  it('a door on the lug axis (z -13) connects', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3581.dat`, door(-13)]))).toEqual([]);
  });
  it('a door 1 LDU toward the brick (as 6080-1) or away (as 374-1) floats', async () => {
    expect(blocking(await check([`4 0 0 0 ${I} 3581.dat`, door(-12)]))).toContain('L3:floating');
    expect(blocking(await check([`4 0 0 0 ${I} 3581.dat`, door(-14)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('window glass pivots in train window frames (J8a)', () => {
  // the pane's origin is its pivot axis; 4033's side holes are at y 34, z -3.5 (6556: z -4)
  it('3855b and 3855a in 4033 connect (frame holes drawn r 2.5, data R2.5)', async () => {
    expect(blocking(await check([`15 0 0 0 ${I} 4033.dat`, `47 0 34 -3.5 ${I} 3855b.dat`]))).toEqual([]);
    expect(blocking(await check([`15 0 0 0 ${I} 4033.dat`, `47 0 34 -3.5 ${I} 3855a.dat`]))).toEqual([]);
  });
  it('3855b in 6556 still connects (R2 both)', async () => {
    expect(blocking(await check([`15 0 0 0 ${I} 6556.dat`, `47 0 34 -4 ${I} 3855b.dat`]))).toEqual([]);
  });
  it('a pane 2 LDU below the pivot axis blocks', async () => {
    expect((await check([`15 0 0 0 ${I} 4033.dat`, `47 0 36 -3.5 ${I} 3855b.dat`])).summary.pass).toBe(false);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('minifig arms at the LeoCAD position (J8c, legacy socket on s/973s01)', () => {
  // arms tilted 9.79 deg to the torso slope, then swung by `deg` about their own x axis
  const arm = (part: string, x: number, y: number, deg = 0) => {
    const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    const [tc, ts] = [0.98543, x > 0 ? 0.17007 : -0.17007];
    return `1 ${x} ${y} 0 ${tc} ${ts * c} ${-ts * s} ${-ts} ${tc * c} ${-tc * s} 0 ${s} ${c} ${part}`;
  };
  const torso = `1 0 -72 0 ${I} 973p82.dat`;
  it('arms at the Shadow sockets (+-15.552, 9) connect', async () => {
    expect(blocking(await check([torso, arm('3819.dat', 15.552, -63), arm('3818.dat', -15.552, -63)]))).toEqual([]);
  });
  it('arms at the LeoCAD wizard position (+-15.5, 8, as 6399-1 and 10020-1) connect, lowered or raised', async () => {
    expect(blocking(await check([torso, `1 15.5 -64 0 0.99 0.17 0 -0.17 0.99 0 0 0 1 3819.dat`, `1 -15.5 -64 0 0.99 -0.17 0 0.17 0.99 0 0 0 1 3818.dat`]))).toEqual([]);
    expect(blocking(await check([torso, arm('3819.dat', 15.5, -64, -60), arm('3818.dat', -15.5, -64, 30)]))).toEqual([]);
  });
  it('an arm 2 LDU below the shoulder, or 2 LDU in front of it, still floats', async () => {
    expect(blocking(await check([torso, arm('3819.dat', 15.5, -62)]))).toContain('L3:floating');
    expect(blocking(await check([torso, arm('3819.dat', 15.5, -64).replace(' -64 0 ', ' -64 2 ')]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('92910 ball joint frame: the centre pin hole (J10c)', () => {
  // the hole is drawn on the ball's axis, z -30 to -50 (peghole, 4-4cyli r6, peghole5)
  const frame = `71 0 0 0 ${I} 92910.dat`;
  it('an axle through the centre hole connects to the frame (8110-1 rear axle pose)', async () => {
    expect(blocking(await check([frame, `0 0 0 -40 ${Z} 4519.dat`]))).toEqual([]);
  });
  it('an axle tilted 5 deg through the ball centre still blocks (8110-1 front axle pose)', async () => {
    const tilted = `0 0 -3.481 -39.857 0 0 1 -0.087 0.996 0 -0.996 -0.087 0 4519.dat`;
    expect(blocking(await check([frame, tilted])).length).toBeGreaterThan(0);
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('flowers on the obsolete 3741 stem pins (held-out 4 cluster 2)', () => {
  // each pin seated as 6397-1 seats its second flower: on the pin axis, 4.66 LDU below the tip
  const pins: [number[], string][] = [
    [[0, -19.832, 19.916], '-1 0 0 0 0.89443 -0.44721 0 -0.44721 -0.89443'],
    [[-18.98, -23.832, -10.958], '0.91767 0.38729 -0.08885 -0.39735 0.89443 -0.2052 0 0.22361 0.97468'],
    [[20.712, -27.832, -11.958], '0.91767 -0.38729 0.08885 0.39735 0.89443 -0.2052 0 0.22361 0.97468'],
  ];
  const stem = `2 0 0 0 ${I} 3741.dat`;
  const flower = ([x, y, z]: number[], m: string, dx = 0) => `14 ${x + dx} ${y} ${z} ${m} 3742.dat`;
  it('a flower on each of the three pins connects', async () => {
    expect(blocking(await check([stem, ...pins.map(([o, m]) => flower(o, m))]))).toEqual([]);
    expect(blocking(await check([...pins.map(([o, m]) => flower(o, m)), stem]))).toEqual([]);
  });
  it('the 6397-1 flower 0.44 LDU off its pin by one axis and 0.69 by the other connects in both file orders (J17b)', async () => {
    const placed = '2 190 -16 -250 0 0 1 0 1 0 -1 0 0 3741.dat';
    const tilted = '14 210.911 -36.522 -250 -0.426 -0.415 0.804 -0.194 0.91 0.366 -0.884 0 -0.468 3742.dat';
    expect(blocking(await check([placed, tilted]))).toEqual([]);
    expect(blocking(await check([tilted, placed]))).toEqual([]);
  });
  it('a flower 1 LDU off its pin still floats', async () => {
    expect(blocking(await check([stem, flower(pins[1][0], pins[1][1], 1)]))).toContain('L3:floating');
    expect(blocking(await check([flower(pins[1][0], pins[1][1], 1), stem]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('2475 car wash brush holder: axle cradles and pivot holes (held-out 4 cluster 2)', () => {
  const holder = `0 0 0 0 ${I} 2475.dat`;
  it('a 2497 brush axle in the cradles (y 48) connects, with its brush', async () => {
    expect(blocking(await check([holder, `7 0 48 0 ${I} 2497.dat`, `1 23 48 0 0 -1 0 1 0 0 0 0 1 2498.dat`]))).toEqual([]);
  });
  it('an axle through an end pivot hole (y 0) connects', async () => {
    expect(blocking(await check([holder, `0 100 0 0 ${I} 4519.dat`]))).toEqual([]);
  });
  it('a brush axle 1 LDU off the cradles still floats', async () => {
    expect(blocking(await check([holder, `7 0 49 0 ${I} 2497.dat`]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('2400 door in the 3581 shutter holder (held-out 4 cluster 2)', () => {
  // the door's hinge edge is at its x 0, z 0 (unchanged since 2008); one finger y 4 to 44 between its notches
  const door = (z: number) => `0 0 0 ${z} 0 0 1 0 1 0 -1 0 0 2400.dat`;
  it('a door on the lug axis (z -13) connects', async () => {
    expect(blocking(await check([`6 0 0 0 ${I} 3581.dat`, door(-13)]))).toEqual([]);
  });
  it('a door 1 LDU away from the brick (z -14, as 6769-1 hangs all four) floats', async () => {
    expect(blocking(await check([`6 0 0 0 ${I} 3581.dat`, door(-14)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('3828 steering wheel on the 3829a stand (held-out 4 cluster 2)', () => {
  // the stand's post: r 4, 6 long, from 0 -22.72 -5.04 toward 0 -26.32 -0.24; the wheel's hub is an r 4 hole, its y 0 to 6
  const stand = `15 0 0 0 ${I} 3829a.dat`;
  it('a wheel pushed onto the post connects (seated exactly, and as 6397-1 places it)', async () => {
    expect(blocking(await check([stand, `0 0 -26.32 -0.24 1 0 0 0 0.6 0.8 0 -0.8 0.6 3828.dat`]))).toEqual([]);
    expect(blocking(await check([`0 0 -26 0 1 0 0 0 0.595 0.804 0 -0.804 0.595 3828.dat`, stand]))).toEqual([]);
  });
  it('a wheel 2 LDU off the post still floats', async () => {
    expect(blocking(await check([stand, `0 2 -26.32 -0.24 1 0 0 0 0.6 0.8 0 -0.8 0.6 3828.dat`]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('3856 shutters in the 3853 window frame (held-out 4 cluster 3: data right, no override)', () => {
  // the frame's outer lugs are drawn on x +-40, z -12 (y 0-4 and 64-68, unchanged since 2008); the shutter's hinge on its x 0, z 0
  const frame = `6 0 0 0 ${I} 3853.dat`;
  const shutter = (x: number, z: number) => `7 ${x} 0 ${z} 0.695 0 -0.719 0 1 0 0.719 0 0.695 3856.dat`;
  it('a shutter on the lug axis, opened 46 deg, connects', async () => {
    expect(blocking(await check([frame, shutter(40, -12), shutter(-40, -12)]))).toEqual([]);
  });
  it('a shutter at x +-41, z -14 (where 6769-1 hangs both) floats', async () => {
    expect(blocking(await check([frame, shutter(41, -14)]))).toContain('L3:floating');
  });
});

// Poses from OMR 10185-1 and 6195-1, in the first part's axes (Dec 24)
describe.skipIf(!haveLibrary || !haveShadow)('held-out 5 data fixes: parts that join now', () => {
  const cases: [string, string, (off: number) => string][] = [
    ['60608 pane at z 4 in the 60594 frame', `15 0 0 0 ${I} 60594.dat`, (o) => `15 -32 4 ${4 - o} 0 0 -1 0 1 0 1 0 0 60608.dat`],
    ['86210 glass at z 4 in the 60594 frame', `15 0 0 0 ${I} 60594.dat`, (o) => `47 0 8 ${4 - o} ${I} 86210.dat`],
    ['6090 visor on the 6088 helmet', `15 0 0 0 ${I} 6088.dat`, (o) => `33 0 ${8 + o} 0 ${I} 6090.dat`],
    ['6141 between the studs of a 3022', `4 0 0 0 ${I} 3022.dat`, (o) => `14 ${o} -8 0 ${I} 6141.dat`],
    ['6141 between the studs of a 3020', `4 0 0 0 ${I} 3020.dat`, (o) => `14 ${20 + o} -8 0 ${I} 6141.dat`],
    ['30154 sextant end in a 6141', `72 0 0 0 ${I} 6141.dat`, (o) => `72 ${o} 24 0 0 0 1 -1 0 0 0 -1 0 30154.dat`],
    ['4221 jaw on the 4220 holder', `14 0 0 0 ${I} 4220.dat`, (o) => `0 0 0 ${-o} ${I} 4221.dat`],
    ['2607bc01 magnet holder on a 6217a pin', `14 0 0 0 ${I} 6217a.dat`, (o) => `0 ${o} 10 -12 -1 0 0 0 -1 0 0 0 1 2607bc01.dat`],
    ['4210a nozzle through a 4590 hollow stud', `7 0 0 0 ${I} 4590.dat`, (o) => `0 ${-30 + o} -10 10 1 0 0 0 0 1 0 -1 0 4210a.dat`],
  ];
  it.each(cases)('%s, and not 1.5 LDU off', async (_name, base, part) => {
    expect(blocking(await check([base, part(0)]))).not.toContain('L3:floating');
    expect(blocking(await check([base, part(1.5)]))).toContain('L3:floating');
  });
});

describe.skipIf(!haveLibrary || !haveShadow)('small items left loose warn instead of blocking (J26)', () => {
  const l3 = async (lines: string[]) => (await check(lines)).levels.L3.issues.map((i) => `${i.severity}:${i.code}`);
  const brick = `4 0 0 0 ${I} 3001.dat`;
  const stud = `4 0 0 0 ${I} 3024.dat`;
  it('a banana beside a brick warns', async () => {
    expect(await l3([brick, `14 0 0 60 ${I} 33085.dat`])).toEqual(['warn:loose-item']);
  });
  it('a brick beside a brick still blocks', async () => {
    expect(await l3([brick, `14 0 0 60 ${I} 3005.dat`])).toEqual(['block:floating']);
  });
  it('a pizza tile lying on a smooth tile warns, and 3 LDU off the studs of a plate it blocks (J35)', async () => {
    expect(await l3([`4 0 0 0 ${I} 87079.dat`, `14 0 -8 0 ${I} 4150p02.dat`])).toEqual(['warn:loose-item']);
    expect(await l3([`4 0 0 0 ${I} 3020.dat`, `14 3 -8 0 ${I} 4150p02.dat`])).toEqual(['block:floating']);
  });
  it('a goblet 2 LDU off the stud it could stand on still blocks, on the stud it joins, and well away it warns', async () => {
    expect(await l3([stud, `14 2 -40 0 ${I} 2343.dat`])).toEqual(['block:floating']);
    expect(await l3([stud, `14 0 -40 0 ${I} 2343.dat`])).toEqual([]);
    expect(await l3([stud, `14 60 -40 0 ${I} 2343.dat`])).toEqual(['warn:loose-item']);
  });
  it('a banana through a minifig hand, across its grip, still blocks', async () => {
    expect(await l3([`14 0 0 0 ${I} 3820.dat`, `14 0 0 0 ${Z} 33085.dat`])).toEqual(['block:floating']);
  });
});

// Shadow files under an old part number, a hip drawn as a hole, and the open stud's hole (Dec 25)
describe.skipIf(!haveLibrary || !haveShadow)('data checked before held-out 6: parts that join now', () => {
  const cases: [string, string, (off: number) => string][] = [
    ['2532 wooden leg on the 3815b hip', `7 0 0 0 ${I} 3815b.dat`, (o) => `0 0 ${12 + o} 0 ${I} 2532.dat`],
    ['2447b visor on the 2446 helmet', `4 0 0 0 ${I} 2446.dat`, (o) => `33 0 ${6.5 + o} 0 ${I} 2447b.dat`],
    ['30170b goggles on the 30171b cap', `4 0 0 0 ${I} 30171b.dat`, (o) => `33 0 8 ${-1 + o} ${I} 30170b.dat`],
    ['4485b cap on a head', `14 0 0 0 ${I} 3626b.dat`, (o) => `4 ${o} 0 0 ${I} 4485b.dat`],
    ['4207b ladder on a stud', `4 -110 0 10 ${I} 3005.dat`, (o) => `1 ${o} 0 0 ${I} 4207b.dat`],
    ['2374b plate on a stud', `4 10 80 10 ${I} 3005.dat`, (o) => `1 ${o} 0 0 ${I} 2374b.dat`],
    ['28974a stud hole on a stud', `4 0 0 0 ${I} 3005.dat`, (o) => `1 ${o} 0 0 ${I} 28974a.dat`],
    ['a bar in the open stud of 4460a (stud2a)', `4 0 0 0 ${I} 4460a.dat`, (o) => `0 ${o} -80 0 ${I} 30374.dat`],
  ];
  it.each(cases)('%s, and not 1.5 LDU off', async (_name, base, part) => {
    expect(blocking(await check([base, part(0)]))).not.toContain('L3:floating');
    expect(blocking(await check([base, part(1.5)]))).toContain('L3:floating');
  });
  it('the 25893a bar is where it is drawn, y 8', async () => {
    const res = new Resolver(defaultLibrarySources(), parseLDraw('0 x', 'x.ldr'), { libraryFirst: true });
    await res.loadTree('25893a.dat');
    const cm = new ConnectionModel(res, defaultShadowLibrary());
    await cm.preload('25893a.dat');
    const bar = cm.snaps('25893a.dat').find((s) => s.gender === 'M' && s.secs[0].radius === 4)!;
    expect(bar.origin[1]).toBe(8);
    expect(Math.abs(bar.axis[0])).toBe(1);
  });
});

// Connection data held-out 8 found missing (Dec 29)
describe.skipIf(!haveLibrary || !haveShadow)('data fixed after held-out 8: parts that join now', () => {
  const left = '0 0 -1 0 1 0 1 0 0';
  const cases: [string, string[], (off: number) => string][] = [
    ['a flame in the open stud of a 2654a dish', [`57 0 0 0 ${I} 2654a.dat`], (o) => `57 ${-10 + o} -6 -10 1 0 0 0 0 -1 0 1 0 6126b.dat`],
    ['a 4218a door slat in the slot of a 4216 brick', [`4 -90 0 0 ${left} 4216.dat`], (o) => `15 0 12 ${o} ${I} 4218a.dat`],
    ['the lower pins of a 4219a slat in a 4217 brick', [`4 -90 0 -120 ${left} 4217.dat`], (o) => `15 0 -11 ${o} ${I} 4219a.dat`],
    ['a 4254 shock absorber rod in its 4255 cylinder', [`4 0 0 0 ${I} 4255.dat`], (o) => `0 ${o} 110 0 ${I} 4254.dat`],
    ['a 19467c01 piston rod in its 19466c01 cylinder', [`14 0 0 0 ${I} 19466c01.dat`], (o) => `0 ${o} -263 0 ${I} 19467c01.dat`],
    ['an EV3 motor hub in its case', [`15 0 0 0 ${I} 99550c01.dat`], (o) => `4 0 ${o} 0 ${I} 99617c01.dat`],
    ['a stud in a tube of a 3032 plate', [`4 0 0 0 ${I} 3024.dat`], (o) => `1 ${o} -8 0 ${I} 3032.dat`],
  ];
  it.each(cases)('%s, and not 1.5 LDU off', async (_name, base, part) => {
    expect(blocking(await check([...base, part(0)]))).not.toContain('L3:floating');
    expect(blocking(await check([...base, part(1.5)]))).toContain('L3:floating');
  });
});
