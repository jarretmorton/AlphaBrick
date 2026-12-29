import { flattenModel, parseLDraw, Resolver, type LDrawDocument } from '@alphabrick/core';
import { describe, expect, it } from 'vitest';
import { addPartLines, changeSummary, partChanges } from '../src/lib/draft-edit.ts';
import { addStep, dropUnused, freeTitle, joinStep, makeSubmodel, moveStep, moveToStep, renameSubmodel, ungroup, usesOf } from '../src/lib/submodels.ts';

const I = '1 0 0 0 1 0 0 0 1';
const M = `0 FILE car.ldr
0 Car
0 Name: car.ldr

1 1 0 0 0 ${I} 3020.dat
0 STEP
1 2 40 8 20 ${I} 2444.dat
1 7 60 18 20 ${I} 3749.dat
0 STEP
1 4 0 -24 0 0 0 1 0 1 0 -1 0 0 3003.dat
`;
const flat = (t: string) => {
  const d: LDrawDocument = parseLDraw(t);
  return flattenModel(d, new Resolver([], d)).parts;
};
const placed = (t: string) => flat(t).map((p) => `${p.part}|${p.color}|${Array.from(p.matrix, (v) => +v.toFixed(3) || 0).join(' ')}`).sort();
const steps = (t: string, f = 'car.ldr') => {
  const out: string[] = [];
  for (const r of parseLDraw(t).files.get(f)!.refs) out[r.step] = `${out[r.step] ?? ''}${r.file.replace(/\..*/, '')} `;
  return Array.from(out, (x) => (x ?? '').trim());
};
const line = (t: string, part: string) => t.split('\n').findIndex((l) => l.endsWith(part)) + 1;
const sum = (a: string, b: string) => changeSummary(partChanges(a, b), String);

describe('submodels', () => {
  const made = makeSubmodel(M, 'car.ldr', [7, 8], 'Rear wheel');

  it('makes parts into one, with every part where it was', () => {
    expect(placed(made.text)).toEqual(placed(M));
    expect(steps(made.text)).toEqual(['3020', 'rear wheel', '3003']);
    expect(made.text.split('\n')[made.pick[0] - 1]).toBe(`1 16 40 8 20 ${I} Rear wheel.ldr`);
    expect(steps(made.text, 'rear wheel.ldr')).toEqual(['2444 3749']);
    // the old lines are followed into it
    expect(made.text.split('\n')[made.lines.get(8)! - 1]).toMatch(/3749/);
    expect(sum(M, made.text)).toBe('make submodel Rear wheel (2 parts)');
  });
  it('keeps the steps inside, goes in the last of them, and drops a step it empties', () => {
    const e = makeSubmodel(M, 'car.ldr', [5, 7, 8, 10], 'All');
    expect(steps(e.text)).toEqual(['all']);
    expect(steps(e.text, 'all.ldr')).toEqual(['3020', '2444 3749', '3003']);
    expect(placed(e.text)).toEqual(placed(M));
  });
  it('gives a second one of the same name its own file, and the next free name', () => {
    const e = makeSubmodel(made.text, 'car.ldr', [line(made.text, '3020.dat')], 'Rear wheel');
    expect([...parseLDraw(e.text).files.keys()]).toEqual(['car.ldr', 'rear wheel.ldr', 'rear wheel 2.ldr']);
    expect(freeTitle(parseLDraw(M))).toBe('Submodel 1');
  });
  it('ungroups back to the same parts; the submodel goes with its last use', () => {
    const e = ungroup(made.text, 'car.ldr', made.pick[0]);
    expect(placed(e.text)).toEqual(placed(M));
    expect(parseLDraw(e.text).files.size).toBe(1);
    expect(e.pick).toHaveLength(2);
    expect(sum(made.text, e.text)).toBe('take out submodel Rear wheel');
    const two = addPartLines(made.text, 'car.ldr', [{ part: 'Rear wheel.ldr', color: 4, matrix: Float64Array.of(-40, 8, 20, -1, 0, 0, 0, 1, 0, 0, 0, -1) }]);
    expect(usesOf(parseLDraw(two.text), 'rear wheel.ldr')).toBe(2);
    const one = ungroup(two.text, 'car.ldr', two.lines[0]);
    expect(placed(one.text)).toEqual(placed(two.text));
    expect(parseLDraw(one.text).files.size).toBe(2);
  });
  it('drops an unused submodel and the ones only it used', () => {
    const outer = makeSubmodel(made.text, 'car.ldr', [made.pick[0], line(made.text, '3003.dat')], 'Outer');
    const gone = outer.text.split('\n').filter((_, i) => i !== outer.pick[0] - 1).join('\n');
    expect([...parseLDraw(dropUnused(gone, ['outer.ldr']).text).files.keys()]).toEqual(['car.ldr']);
    expect(dropUnused(outer.text, ['outer.ldr']).text).toBe(outer.text);
  });
  it('renames what it shows, not its file', () => {
    const e = renameSubmodel(made.text, 'rear wheel.ldr', ' Big  wheel ');
    expect(parseLDraw(e.text).files.get('rear wheel.ldr')!.description).toBe('Big wheel');
    expect(sum(made.text, e.text)).toBe('rename Rear wheel -> Big wheel');
  });
  it('keeps Windows line ends', () => {
    expect(makeSubmodel(M.replace(/\n/g, '\r\n'), 'car.ldr', [7, 8], 'W').text).not.toMatch(/[^\r]\n/);
  });
});

describe('steps', () => {
  it('adds, joins and reorders', () => {
    const a = addStep(M, 'car.ldr', 0);
    expect(steps(a.text)).toEqual(['3020', '', '2444 3749', '3003']);
    expect(sum(M, a.text)).toBe('change the steps');
    expect(steps(addPartLines(a.text, 'car.ldr', [{ part: '3001.dat', color: 1, matrix: flat(M)[0].matrix }], 1).text)[1]).toBe('3001');
    expect(joinStep(M, 'car.ldr', 1)).toMatchObject({ step: 0 });
    expect(steps(joinStep(M, 'car.ldr', 1).text)).toEqual(['3020 2444 3749', '3003']);
    expect(steps(moveStep(M, 'car.ldr', 2, -1).text)).toEqual(['3020', '3003', '2444 3749']);
    expect(steps(moveStep(M, 'car.ldr', 0, 1).text)).toEqual(['2444 3749', '3020', '3003']);
    expect(moveStep(M, 'car.ldr', 2, 1).text).toBe(M);
  });
  it('a new last step takes the next part', () => {
    const e = addStep(M, 'car.ldr', 2);
    expect(steps(addPartLines(e.text, 'car.ldr', [{ part: '3001.dat', color: 1, matrix: flat(M)[0].matrix }], e.step).text)).toEqual(['3020', '2444 3749', '3003', '3001']);
  });
  it('moves parts to another step; one left empty goes', () => {
    expect(steps(moveToStep(M, 'car.ldr', [7], 2).text)).toEqual(['3020', '3749', '3003 2444']);
    const e = moveToStep(M, 'car.ldr', [5], 1);
    expect(steps(e.text)).toEqual(['2444 3749 3020', '3003']);
    expect(e.step).toBe(0);
    expect(steps(moveToStep(M, 'car.ldr', [7], 'new').text)).toEqual(['3020', '3749', '2444', '3003']);
    expect(placed(e.text)).toEqual(placed(M));
  });
});
