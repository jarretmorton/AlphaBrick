import { readFileSync } from 'node:fs';
import { matFromLDraw, parseLDraw, type Mat, type Snap } from '@alphabrick/core';
import { describe, expect, it } from 'vitest';
import { connectCandidates, joins, landings, nextRotation, placedPoints } from '../src/lib/connect.ts';
import { axisAngle, fmt, matrixText, rotationBetween, tidy, rotate } from '../src/lib/edit.ts';
import { loadModel } from '../src/lib/model.ts';
import { applyEdits, editKind, editMessage, setLine, targetsFor, type LineEdit } from '../src/lib/swap.ts';

const fx = (n: string) => readFileSync(new URL(`../test-fixtures/${n}`, import.meta.url), 'utf8');
const packed = fx('small-cart.mpd');
const modelText = packed.slice(packed.indexOf('0 FILE small-cart.ldr'), packed.indexOf('0 FILE parts/3001.dat'));
const M = (...n: number[]) => matFromLDraw(n);
const I = M(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);

describe('matrix text', () => {
  it('writes LDraw numbers without noise', () => {
    expect(fmt(1.0000000001)).toBe('1');
    expect(fmt(-0.0000001)).toBe('0');
    expect(fmt(0.7071067811865476)).toBe('0.707107');
    expect(matrixText(tidy(M(10, -24.00001, 0, 6e-17, 0, 1, 0, 1, 0, -1, 0, 6e-17)))).toBe('10 -24 0 0 0 1 0 1 0 -1 0 0');
  });
  it('rewrites a type 1 line keeping color and line ending', () => {
    expect(setLine('  1 71 -40 0 0 1 0 0 0 1 0 0 0 1 3001.dat\r', '3002.dat', M(0, -24, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0))).toBe('  1 71 0 -24 0 0 0 1 0 1 0 -1 0 0 3002.dat\r');
  });
});

describe('rotations', () => {
  it('rotates a quarter about a model axis through the part centre', () => {
    // a 2 x 4 brick at x = 10, centre (0, 12, 0) in its own coordinates; spin it about the up axis
    const m = rotate(M(10, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), M(10, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), [0, 12, 0], 'y', 1);
    expect(matrixText(m)).toBe('10 0 0 0 0 1 0 1 0 -1 0 0');
    // four quarters come back
    let x: Mat = M(10, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
    for (let i = 0; i < 4; i++) x = rotate(x, x, [5, 12, 3], 'x', 1);
    expect(matrixText(x)).toBe('10 0 0 1 0 0 0 1 0 0 0 1');
  });
  it('rotates a part inside a submodel in model coordinates', () => {
    // submodel placed turned a quarter about y at (100, 0, 0); the part sits at (20, 0, 0) in it
    const parent = M(100, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0);
    const local = M(20, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
    const world = M(100, 0, -20, 0, 0, 1, 0, 1, 0, -1, 0, 0);
    const out = rotate(world, local, [0, 0, 0], 'x', 2);
    // half a turn about the model's x axis through the part: in the submodel that is about its z axis
    expect(matrixText(out)).toBe('20 0 0 -1 0 0 0 -1 0 0 0 1');
    void parent;
  });
  it('finds the rotation between two directions', () => {
    const r = rotationBetween([0, -1, 0], [1, 0, 0]);
    expect(r.map((v) => +v.toFixed(6) || 0)).toEqual([0, -1, 0, 1, 0, 0, 0, 0, 1]);
    expect(rotationBetween([0, 1, 0], [0, -1, 0]).map((v) => +v.toFixed(6) || 0)).toEqual([1, 0, 0, 0, -1, 0, 0, 0, -1]);
    expect(axisAngle([0, 1, 0], 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });
});

describe('connect', () => {
  // a 1 x 2 "brick" (LDraw style: top at y 0, bottom at y 24) with two studs and two anti-studs
  const stud = (x: number): Snap => ({ kind: 'cyl', gender: 'M', origin: [x, 0, 0], axis: [0, -1, 0], t0: 0, secs: [{ shape: 'R', radius: 6, length: 4 }], caps: 'one', source: 't' });
  const anti = (x: number): Snap => ({ kind: 'cyl', gender: 'F', origin: [x, 24, 0], axis: [0, -1, 0], t0: 0, secs: [{ shape: 'R', radius: 6, length: 20 }], caps: 'one', source: 't' });
  const brick = [stud(-10), stud(10), anti(-10), anti(10)];

  it('stacks a far-away, turned brick squarely on the tapped stud', () => {
    const world = M(200, -50, 30, 0, 0, 1, 0, 1, 0, -1, 0, 0);
    const list = connectCandidates({ world, local: world, snaps: brick, tap: null, target: { world: I, snaps: brick, tap: [10, -2, 0] } });
    expect(list.length).toBeGreaterThan(0);
    const best = list[0];
    expect(best.links).toBe(2);
    expect(matrixText(best.local)).toMatch(/^0 -24 0 (1 0 0 0 1 0 0 0 1|-1 0 0 0 1 0 0 0 -1)$/);
    // an offset fit (one stud) and a turned fit exist too
    expect(list.some((c) => c.links === 1)).toBe(true);
    expect(nextRotation(list, best)).not.toBeNull();
  });

  it('never flips a stud, and puts colliding fits last', () => {
    const list = connectCandidates({
      world: I,
      local: I,
      snaps: brick,
      tap: null,
      target: { world: M(0, 100, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), snaps: brick, tap: [10, 98, 0] },
      collides: (w) => w[0] !== 0,
    });
    for (const c of list) expect(c.local[7]).toBe(1); // still upright
    expect(list[0].collides).toBe(false);
    expect(list.at(-1)!.collides || list.every((c) => !c.collides)).toBe(true);
  });

  it('lands a dragged brick on the studs nearest the pointer, without turning it', () => {
    const at = (x: number, y: number, z: number, snaps = brick) => placedPoints([{ world: M(x, y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1), snaps }]);
    const moving = at(200, -50, 30);
    const anchor: [number, number, number] = [200, -26, 30];
    const over = (hit: [number, number, number]) => landings(moving, at(0, 0, 0), anchor, hit);
    // over the middle: squarely on both studs; well past one end: hanging on that one
    expect(over([1, 0, 0])[0]).toEqual({ by: [-200, 26, -30], links: 2 });
    expect(over([34, 0, 0])[0]).toEqual({ by: [-180, 26, -30], links: 1 });
    // upside down it has nothing to hold on with
    const flipped = placedPoints([{ world: M(200, -50, 30, 1, 0, 0, 0, -1, 0, 0, 0, -1), snaps: brick }]);
    expect(landings(flipped, at(0, 0, 0, [stud(-10), stud(10)]), anchor, [0, 0, 0])).toEqual([]);
    expect(joins(at(0, -24, 0), at(0, 0, 0))).toBe(true);
    expect(joins(at(0, -30, 0), at(0, 0, 0))).toBe(false);
  });

  it('finds nothing between parts with no matching points', () => {
    expect(connectCandidates({ world: I, local: I, snaps: [stud(0)], tap: null, target: { world: I, snaps: [stud(0)], tap: [0, 0, 0] } })).toEqual([]);
    expect(connectCandidates({ world: I, local: I, snaps: [], tap: null, target: { world: I, snaps: brick, tap: [0, 0, 0] } })).toEqual([]);
  });
});

describe('line edits', () => {
  const doc = parseLDraw(packed, 'packed.mpd');
  const main = doc.files.get(doc.main)!;
  const cab = doc.files.get('cab.ldr')!;
  const t = (file: string, ref: (typeof main.refs)[0]) => targetsFor(doc, [{ file, ref }])[0];

  it('deletes, moves and swaps in one pass', () => {
    const edits: LineEdit[] = [
      { target: t(doc.main, main.refs[0]), part: '3001.dat', matrix: main.refs[0].matrix, deleted: true },
      { target: t(doc.main, main.refs[3]), part: '3001.dat', matrix: M(40, -48, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0), deleted: false },
      { target: t('cab.ldr', cab.refs[2]), part: '3070b.dat', matrix: cab.refs[2].matrix, deleted: false },
    ];
    const r = applyEdits(modelText, edits);
    const out = r.text.split('\n');
    expect(out.length).toBe(modelText.split('\n').length - 1);
    expect(r.removed).toHaveLength(1);
    expect(out).not.toContain('1 71 -40 0 0 1 0 0 0 1 0 0 0 1 3001.dat');
    expect(out).toContain('1 4 40 -48 0 0 0 1 0 1 0 -1 0 0 3001.dat');
    expect(out).toContain('1 47 -10 -8 0 1 0 0 0 1 0 0 0 1 3070b.dat');
    expect(edits.map(editKind)).toEqual(['delete', 'move+rotate', 'swap']);
    expect(editMessage('cart', edits, (c) => ({ 71: 'Light_Bluish_Grey', 4: 'Red', 47: 'Trans_Clear' })[c] ?? '?')).toBe(
      'cart: delete 3001 (light_bluish_grey); move and rotate 3001 (red); swap 3024 -> 3070b (trans_clear)',
    );
    // the result still parses with the right parts
    const d2 = parseLDraw(r.text);
    expect(d2.files.get('small-cart.ldr')!.refs.map((x) => x.file)).toEqual(['3001.dat', '3001.dat', '3001.dat', 'cab.ldr']);
  });

  it('calls a rotation in place a rotate', () => {
    const e: LineEdit = { target: t(doc.main, main.refs[0]), part: '3001.dat', matrix: M(-40, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0), deleted: false };
    expect(editKind(e)).toBe('rotate');
    expect(editKind({ ...e, matrix: M(-30, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0) })).toBe('move+rotate');
    expect(editKind({ ...e, matrix: main.refs[0].matrix })).toBe('none');
  });
});

describe('hidden lines', () => {
  it('leaves deleted lines out of the view until undone', async () => {
    const m = await loadModel(packed, 'packed.mpd');
    const ref = m.doc.files.get('cab.ldr')!.refs[0];
    expect(m.flatten()).toHaveLength(9);
    m.hidden.set(ref, 'cab.ldr');
    m.invalidate();
    const parts = m.flatten();
    expect(parts).toHaveLength(8);
    expect(parts.map((p) => p.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    m.hidden.delete(ref);
    m.invalidate();
    expect(m.flatten()).toHaveLength(9);
  });
});
