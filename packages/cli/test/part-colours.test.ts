/**
 * Produced colours per LDraw part (the app's Colour tool), from the same
 * Rebrickable evidence as L4: inventories and elements, mould variants
 * merged, Rebrickable colours mapped back to LDraw codes.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { producedColourTable, resetPartGroups } from '../src/rebrickable.ts';
import { colourShard, SHARDS } from '../../../app/src/lib/colour-shard.ts';

const dumps: Record<string, string> = {
  inventory_parts: ['inventory_id,part_num,color_id,quantity,is_spare,img_url', '1,3023,71,9,False,', '1,2780,0,4,False,', '2,61332,71,2,False,', '1,3001,4,1,False,', '1,3001,1,1,False,', '1,3001,4,3,False,'].join('\n'),
  elements: 'element_id,part_num,color_id,design_id\n300121,3001,15,3001\n999,9999,0,9999\n',
  part_relationships: 'rel_type,child_part_num,parent_part_num\nM,61332,2780\n',
  parts: 'part_num,name,part_cat_id,part_material\n',
  part_categories: 'id,name\n',
};
// LDraw 256 (Rubber Black) also maps to Rebrickable 0: Black (0) is the one listed
const map = { generated: null, parts: { '2780': ['2780'], '3001': ['3001'], '3001old': ['3001'] }, colors: { '0': [0], '1': [1], '4': [4], '15': [15], '71': [71], '256': [0] } };
let dir = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'colours-'));
  mkdirSync(join(dir, 'rebrickable'));
  for (const [name, text] of Object.entries(dumps)) writeFileSync(join(dir, 'rebrickable', `${name}.csv.gz`), gzipSync(text));
  writeFileSync(join(dir, 'part-map.json'), JSON.stringify(map));
  // LDraw moved 3023 to 3023b; Rebrickable keeps 3023
  mkdirSync(join(dir, 'ldraw', 'parts'), { recursive: true });
  writeFileSync(join(dir, 'ldraw', 'parts', '3023.dat'), '0 ~Moved to 3023b\n0 Name: 3023.dat\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 3023b.dat\n');
  writeFileSync(join(dir, 'ldraw', 'parts', '3023b.dat'), '0 Plate  1 x  2\n');
  process.env.ALPHABRICK_CACHE = dir;
  process.env.ALPHABRICK_PART_MAP = join(dir, 'part-map.json');
  resetPartGroups();
});

describe('produced colours', () => {
  it('unions mould variants and elements, maps back to LDraw codes, leaves out parts with no evidence', () => {
    const t = producedColourTable(['2780.dat', '3001.dat', '3001old', '3002.dat'])!;
    expect(t.get('2780')).toEqual([0, 71]);
    expect(t.get('3001')).toEqual([1, 4, 15]);
    expect(t.get('3001old')).toEqual([1, 4, 15]);
    expect(t.has('3002')).toBe(false);
    // a moved file: its own number and its target's
    expect(producedColourTable(['3023b'], new Map([['3023', '3023b']]))!.has('3023b')).toBe(false);
    expect(producedColourTable(['3023'], new Map([['3023', '3023b']]))!.get('3023')).toEqual([71]);
  });

  it('the script writes every shard, each part in the shard the app looks in', () => {
    const out = join(dir, 'out');
    const root = resolve(__dirname, '../../..');
    execFileSync(process.execPath, [join(root, 'scripts/build-part-colours.ts'), '--out', out], { cwd: root, env: process.env });
    expect(readdirSync(out).length).toBe(SHARDS);
    const shard = JSON.parse(readFileSync(join(out, `${colourShard('3001.dat')}.json`), 'utf8'));
    expect(shard.parts['3001']).toEqual([1, 4, 15]);
    expect(JSON.parse(readFileSync(join(out, `${colourShard('3023.dat')}.json`), 'utf8')).parts['3023']).toEqual([71]);
  });

  it('shards are stable and spread', () => {
    expect(colourShard('3001.dat')).toBe(colourShard('PARTS/3001.DAT'));
    const used = new Set(Array.from({ length: 500 }, (_, i) => colourShard(`${3000 + i}.dat`)));
    expect(used.size).toBe(SHARDS);
  });
});
