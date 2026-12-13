/**
 * Pool and L4 against a known set: 45678-1 (SPIKE Prime), as the Rebrickable
 * dumps hold it (diagnose run, Dec 13): two inventory versions; version 2
 * lists the mould variant 61332 where version 1 and LDraw have 2780; the hub
 * and motors are filed under the colour LDraw hard-codes (hub bottom 14,
 * motor back 322), not under the white main colour.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PartInstance } from '@alphabrick/core';
import { checkL4, checkPool } from '@alphabrick/check';
import { poolData, realWorld, resetPartGroups } from '../src/rebrickable.ts';

const dumps: Record<string, string> = {
  inventories: 'id,version,set_num\n34280,1,45678-1\n109612,2,45678-1\n90001,1,fig-009497\n',
  inventory_parts: [
    'inventory_id,part_num,color_id,quantity,is_spare,img_url',
    '34280,2780,0,92,False,',
    '34280,45601,14,1,False,',
    '109612,61332,0,92,False,',
    '109612,61332,0,3,True,',
    '109612,45601,14,1,False,',
    '109612,54696,322,2,False,',
    '109612,4519,14,4,False,',
    '90001,3626cpr0893,14,1,False,',
    '55555,4519,71,10,False,',
    '55555,39367pat0002,0,4,False,',
  ].join('\n'),
  inventory_minifigs: 'inventory_id,fig_num,quantity\n109612,fig-009497,1\n',
  inventory_sets: 'inventory_id,set_num,quantity\n',
  part_relationships: 'rel_type,child_part_num,parent_part_num\nM,61332,2780\nA,3673,2780\n',
  parts: 'part_num,name,part_cat_id,part_material\n2780,Technic Pin,53,Plastic\n61332,Technic Pin,53,Plastic\n3673,Technic Pin,53,Plastic\n45601,Hub,45,Plastic\n54696,Motor,45,Plastic\n4519,Axle 3,46,Plastic\n39367pat0002,Wheel with Black Integral Tire,29,Plastic\n',
  part_categories: 'id,name\n29,Wheels and Tyres\n45,Electronics\n46,Technic Axles\n53,Technic Pins\n',
  elements: 'element_id,part_num,color_id,design_id\n',
};
const map = { generated: null, parts: { '39367p02': ['39367pat0002'], '2780': ['2780'], '45601': ['45601'], '54696': ['54696'], '4519': ['4519'], '3673': ['3673'] }, colors: { '0': [0], '14': [14], '15': [15], '71': [71], '322': [322] } };

let id = 0;
const inst = (part: string, color: number, n: number): PartInstance[] =>
  Array.from({ length: n }, () => ({ id: id++, part, color, file: 'model.ldr', line: id, path: [], step: 0 }) as unknown as PartInstance);
// LDraw: 45601.dat hard-codes 14 (and others), 54696.dat 322, 39367p02.dat its black tyre
const fixed = (p: string) => ({ '45601.dat': [71, 494, 47, 14], '54696.dat': [322], '39367p02.dat': [0] })[p] ?? [];
const model = [...inst('2780.dat', 0, 14), ...inst('45601.dat', 15, 1), ...inst('54696.dat', 15, 2), ...inst('4519.dat', 71, 2)];

beforeAll(() => {
  const dir = mkdtempSync(join(tmpdir(), 'pool-'));
  mkdirSync(join(dir, 'rebrickable'));
  for (const [name, text] of Object.entries(dumps)) writeFileSync(join(dir, 'rebrickable', `${name}.csv.gz`), gzipSync(text));
  writeFileSync(join(dir, 'part-map.json'), JSON.stringify(map));
  process.env.ALPHABRICK_CACHE = dir;
  process.env.ALPHABRICK_PART_MAP = join(dir, 'part-map.json');
  resetPartGroups();
});

describe('pool 45678-1', () => {
  it('reads the latest inventory with its minifig, keyed by mould group', () => {
    const pool = poolData(['45678'])!;
    expect(pool.counts.get('2780|0')).toBe(95);
    expect(pool.counts.get('3626cpr0893|14')).toBe(1);
    expect(pool.counts.has('61332|0')).toBe(false);
  });
  it('matches mould variants and hard-coded colours; a wrong colour still warns', () => {
    const r = checkPool(model, poolData(['45678-1'])!, fixed);
    expect(r.issues.map((i) => i.message)).toEqual(['4519.dat colour 71: need 2, pool has 0 (over by 2)']);
    expect(r.overage).toBe(2);
  });
  it('without hard-coded colours the electronics are over (the bug as reported)', () => {
    expect(checkPool(model, poolData(['45678-1'])!).overage).toBe(5);
  });
});

describe('L4 with mould variants and hard-coded colours', () => {
  it('accepts the white hub and motor, keeps the 4519 colour check', () => {
    const data = realWorld(['2780.dat', '45601.dat', '54696.dat', '4519.dat'])!;
    expect(checkL4(model, data, fixed)).toEqual([]);
    expect(checkL4(model, data).map((i) => i.message)).toEqual([
      '45601.dat (Rebrickable 45601) was never produced in colour 15 (Rebrickable 15) ×1',
      '54696.dat (Rebrickable 54696) was never produced in colour 15 (Rebrickable 15) ×2',
    ]);
  });
  it('hard-coded colours count only for electronics: a black tyre does not make a grey hub produced', () => {
    const data = realWorld(['39367p02.dat'])!;
    expect(checkL4(inst('39367p02.dat', 71, 1), data, fixed).map((i) => i.code)).toEqual(['not-produced']);
    expect(checkPool(inst('39367p02.dat', 71, 1), poolData(['45678-1'])!, fixed).overage).toBe(1);
  });
  it('a frictionless pin (alternate, not a mould variant) does not stand in for 2780', () => {
    const data = realWorld(['3673.dat'])!;
    expect(checkL4(inst('3673.dat', 0, 1), data).map((i) => i.code)).toEqual(['not-produced']);
  });
});
