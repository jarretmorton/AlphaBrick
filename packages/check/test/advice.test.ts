import { describe, expect, it } from 'vitest';
import { parseLDraw, Resolver, ShadowLibrary } from '@alphabrick/core';
import { areLooseItems, checkModel, groupId, legacyGroupId, recommendLoose, suggestReplacements, type PartRef } from '../src/index.ts';

describe('replacement suggestions (J2)', () => {
  const lib: Record<string, string> = {
    '2431.dat': 'Tile 1 x 4',
    '2431p01.dat': 'Tile 1 x 4 with Black Stripe Pattern',
    '2431pt0.dat': 'Tile 1 x 4 with Train Pattern',
    '24310.dat': 'Technic Something Else',
    '973.dat': 'Minifig Torso',
    '973c01.dat': 'Minifig Torso with Arms',
    '3626ap01.dat': 'Minifig Head (old mould) with print',
    '3626c.dat': 'Minifig Head',
    '3626cp01.dat': 'Minifig Head with print',
    '52395.dat': 'Boat Ship Wheel with Pin',
    '4790.dat': 'Boat Ship Wheel with Unslotted Pin',
  };
  const known = (p: string) => lib[p.toLowerCase()] ?? null;
  const catalog = Object.entries(lib).map(([part, name]) => ({ part, name }));

  it('puts the stand-in first, then printed versions; never another number', () => {
    const r = suggestReplacements('bl_2431pb848.dat', '2431.dat', known, catalog);
    expect(r.map((x) => x.part)).toEqual(['2431.dat', '2431p01.dat', '2431pt0.dat']);
    expect(r[0].reason).toContain('without the print');
    expect(r[1]).toEqual({ part: '2431p01.dat', name: 'Tile 1 x 4 with Black Stripe Pattern', reason: 'a printed version in LDraw' });
  });
  it('suggests for a part with no stand-in from its family', () => {
    const r = suggestReplacements('973pb9999.dat', null, known, catalog);
    expect(r[0].part).toBe('973.dat');
    expect(r.length).toBeGreaterThanOrEqual(2);
    expect(r.length).toBeLessThanOrEqual(3);
  });
  it('prefers the same mould, and searches the original number too', () => {
    expect(suggestReplacements('bl_3626cpb1004.dat', '3626c.dat', known, catalog).map((x) => x.part)).toEqual(['3626c.dat', '3626cp01.dat', '3626ap01.dat']);
    expect(suggestReplacements('4790b.dat', '52395.dat', known, catalog).map((x) => x.part)).toEqual(['52395.dat', '4790.dat']);
  });
  it('returns nothing it cannot find', () => {
    expect(suggestReplacements('zz9999.dat', null, known, catalog)).toEqual([]);
  });
});

describe('floating groups (J3)', () => {
  const refs = (line: number): PartRef[] => [
    { id: 1, part: '3005.dat', color: 4, file: 'hut.ldr', line },
    { id: 2, part: '3023.dat', color: 1, file: 'hut.ldr', line: line + 1 },
  ];
  it('group id survives moved lines, changes with the parts', () => {
    expect(groupId(refs(10))).toBe(groupId(refs(40)));
    expect(groupId(refs(10))).toMatch(/^hut\.ldr: 2 parts #[0-9a-f]{8}$/);
    expect(groupId(refs(10))).not.toBe(groupId([...refs(10), { id: 3, part: '3024.dat', color: 1, file: 'hut.ldr', line: 50 }]));
    expect(legacyGroupId(refs(10))).toBe('hut.ldr:10 +1');
  });
  it('recommends loose for coins and figures, a mistake for bricks', () => {
    expect(recommendLoose(['Minifig Coin with 10 Mark', 'Minifig Coin with 10 Mark'], 12).verdict).toBe('loose');
    expect(recommendLoose(['Minifig Torso with Arms', 'Minifig Hips and Legs', 'Minifig Head'], 3).verdict).toBe('loose');
    expect(recommendLoose(['Minifig Head', 'Minifig Helmet Viking'], 0).verdict).toBe('mistake');
    expect(recommendLoose(['Minifig Tool Spanner'], 0).verdict).toBe('loose');
    const brick = recommendLoose(['Brick 1 x 2'], 0);
    expect(brick.verdict).toBe('mistake');
    expect(brick.reason).toContain('touches the model');
    expect(recommendLoose(['Brick 1 x 2'], 30).verdict).toBe('mistake');
  });
});

describe('small items left loose (J26)', () => {
  it('takes one to three parts, all of a loose kind', () => {
    expect(areLooseItems(['Minifig Food Banana'])).toBe(true);
    expect(areLooseItems(['Minifig Tool Pushbroom', 'Minifig Coin with 10 Mark', 'Animal Fish'])).toBe(true);
    expect(areLooseItems(Array(4).fill('Minifig Food Banana'))).toBe(false);
    expect(areLooseItems(['Minifig Food Banana', 'Plate  1 x  1'])).toBe(false);
    expect(areLooseItems([])).toBe(false);
  });
  it('takes small tiles printed as food, paper or a phone, and whole bikes and carts (J35)', () => {
    for (const d of ['Tile  2 x  2 Round with Pizza Pattern', 'Tile  1 x  2 with Letter and Seal Pattern', 'Tile  1 x  2 with Smartphone Screen and App Icons Pattern', 'Minifig Bicycle (Complete)', 'Minifig Skateboard with Black Wheels (Complete)', 'Wheelbarrow with 1 Wheel (Complete)']) expect(areLooseItems([d]), d).toBe(true);
  });
  it('leaves out signs, plain tiles, letters of the alphabet and bikes without wheels (J35)', () => {
    for (const d of ['Tile  2 x  3 with $1 Pizza and $1 Fries Advertising Pattern', 'Tile  2 x  6 with World Map and "The Earth" Pattern', 'Tile  1 x  1 with Letter A Pattern', 'Tile  2 x  2 with Groove', 'Tile  2 x  2 with Red and Green Pizza Takeaway Box Pattern', 'Minifig Bicycle Frame', 'Minifig Skateboard with Four Wheel Clips']) expect(areLooseItems([d]), d).toBe(false);
  });
  it('leaves out structural parts, also ones with a loose word in the name', () => {
    expect(areLooseItems(['Bracket  2 x  2 -  2 x  2 Up'])).toBe(false);
    for (const d of ['Minifig Torso with Camera Pattern', 'Animal Horse Head', 'Technic Axle Joiner with Ball', 'Plant Flower  2 x  2']) expect(areLooseItems([d])).toBe(false);
  });
});

describe('check.json advice', () => {
  const I = '1 0 0 0 1 0 0 0 1';
  const box = '0 FILE parts/testbrick.dat\n0 Brick Test\n0 Name: testbrick.dat\n0 !LDRAW_ORG Part\n0 BFC CERTIFY CCW\n1 16 0 12 0 20 0 0 0 12 0 0 0 10 box.dat\n0 NOFILE\n'
    + '0 FILE p/box.dat\n0 Box\n0 Name: box.dat\n0 !LDRAW_ORG Primitive\n0 BFC CERTIFY CCW\n'
    + '4 16 1 1 1 -1 1 1 -1 1 -1 1 1 -1\n4 16 1 -1 -1 -1 -1 -1 -1 -1 1 1 -1 1\n4 16 1 1 1 1 -1 1 -1 -1 1 -1 1 1\n'
    + '4 16 1 1 -1 -1 1 -1 -1 -1 -1 1 -1 -1\n4 16 1 1 1 1 1 -1 1 -1 -1 1 -1 1\n4 16 -1 1 1 -1 -1 1 -1 -1 -1 -1 1 -1\n0 NOFILE\n';
  const text = `0 FILE main.ldr\n0 Test\n0 Name: main.ldr\n0 !LDRAW_ORG Model\n1 4 0 0 0 ${I} testbrick.dat\n1 1 200 0 0 ${I} testbrick.dat\n0 NOFILE\n${box}`;
  const run = (looseOk?: { group: string | string[]; reason?: string }[]) => {
    const doc = parseLDraw(text);
    return checkModel(doc, new Resolver([], doc), new ShadowLibrary(null), { colors: new Set([1, 4, 16]), looseOk });
  };
  it('a floating group carries a group id and a recommendation', async () => {
    const r = await run();
    const f = r.levels.L3.issues.find((i) => i.code === 'floating')!;
    expect(f.severity).toBe('block');
    expect(f.group).toMatch(/^main\.ldr: 1 part #/);
    expect(f.recommendation?.verdict).toBe('mistake');
    expect(f.recommendation?.reason).toContain('LDU from the nearest part');
  });
  it('a group in loose_ok reports as info, by id or by the app fallback id', async () => {
    const f = (await run()).levels.L3.issues.find((i) => i.code === 'floating')!;
    for (const g of [f.group!, 'main.ldr:6']) {
      const r = await run([{ group: g, reason: 'a crate on the dock' }]);
      const i = r.levels.L3.issues.find((x) => x.group === f.group)!;
      expect(i.severity).toBe('info');
      expect(i.code).toBe('loose-ok');
      expect(i.message).toContain('a crate on the dock');
      expect(r.summary.pass).toBe(true);
      expect(r.levels.L3.issues.some((x) => x.code === 'loose-ok-unmatched')).toBe(false);
    }
  });
  it('a group in loose_ok as the list of its part refs (the app format) reports as info', async () => {
    const f = (await run()).levels.L3.issues.find((i) => i.code === 'floating')!;
    const refs = f.parts!.map((p) => `${p.file}:${p.line}`);
    expect(refs).toEqual(['main.ldr:6']);
    for (const g of [refs, refs.map((r) => r.toUpperCase()), 'main.ldr:6']) {
      const r = await run([{ group: g, reason: 'a crate on the dock' }]);
      const i = r.levels.L3.issues.find((x) => x.group === f.group)!;
      expect(i.severity).toBe('info');
      expect(i.code).toBe('loose-ok');
      expect(r.summary.pass).toBe(true);
      expect(r.levels.L3.issues.some((x) => x.code === 'loose-ok-unmatched')).toBe(false);
    }
  });
  it('a part-ref list that is not the whole group does not match, and warns', async () => {
    const r = await run([{ group: ['main.ldr:6', 'main.ldr:5'] }]);
    expect(r.levels.L3.issues.find((x) => x.code === 'floating')!.severity).toBe('block');
    expect(r.levels.L3.issues.find((x) => x.code === 'loose-ok-unmatched')!.group).toBe('main.ldr:6, main.ldr:5');
  });
  it('an approval that matches no floating group warns', async () => {
    const r = await run([{ group: 'main.ldr: 3 parts #00000000' }]);
    const w = r.levels.L3.issues.find((x) => x.code === 'loose-ok-unmatched')!;
    expect(w.severity).toBe('warn');
    expect(w.group).toBe('main.ldr: 3 parts #00000000');
  });
});
