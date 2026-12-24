import { expect, test } from 'vitest';
import type { CheckReport, Issue } from '@alphabrick/check';
import { applyBreak, judge, partLines, type Break } from '../../../scripts/catch-test.ts';

const model = '0 FILE a.ldr\r\n1 7 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\r\n1 7 0 8 0 1 0 0 0 1 0 0 0 1 3022.dat\r\n';
const brk = (b: Partial<Break>): Break => ({ id: 't', set: 's', what: '', line: 2, from: '1 7 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat', to: 'delete', broken: ['a.ldr:3'], expect: [{ code: 'floating', parts: ['a.ldr:3'] }], ...b });
const issue = (code: string, lines: number[], severity = 'block') => ({ level: 'L3', severity, code, message: code, parts: lines.map((line) => ({ id: line, part: 'x', color: 7, file: 'a.ldr', line })) }) as Issue;
const report = (...issues: Issue[]) => ({ levels: { L3: { status: 'fail', issues } } }) as unknown as CheckReport;

test('a deleted line leaves the later line numbers alone; a duplicate moves them', () => {
  expect([...partLines(applyBreak(model, brk({})))]).toEqual(['a.ldr:3']);
  expect([...partLines(applyBreak(model, brk({ to: 'duplicate' })))]).toEqual(['a.ldr:2', 'a.ldr:3', 'a.ldr:4']);
  expect(applyBreak(model, brk({}))).toContain('\r\n');
  expect(() => applyBreak(model, brk({ from: 'other' }))).toThrow('line 2');
});

test('only a blocking issue that names a broken part counts as caught', () => {
  expect(judge(brk({}), report(issue('submodel-floating', [3])), report())).toMatchObject({ caught: true, asExpected: true });
  expect(judge(brk({}), report(issue('floating', [3], 'warn')), report())).toMatchObject({ caught: false, asExpected: false });
  expect(judge(brk({}), report(issue('floating', [9])), report())).toMatchObject({ caught: false, collateral: [{ code: 'floating' }] });
  expect(judge(brk({}), report(issue('collision', [3])), report())).toMatchObject({ caught: true, asExpected: false });
});

test('expected misses, exact groups and codes that should not appear', () => {
  expect(judge(brk({ expect: 'missed' }), report(), report())).toMatchObject({ caught: false, asExpected: true });
  expect(judge(brk({ expect: 'missed' }), report(issue('floating', [3])), report())).toMatchObject({ caught: true, asExpected: false });
  const only = brk({ expect: [{ code: 'floating', parts: ['a.ldr:3'], only: true }], never: ['collision'] });
  expect(judge(only, report(issue('floating', [3, 4])), report()).asExpected).toBe(false);
  expect(judge(only, report(issue('floating', [3]), issue('collision', [8])), report()).asExpected).toBe(false);
});

test('issues the unbroken set already has are not collateral, also after a duplicated line', () => {
  const old = issue('no-connection-data', [5], 'warn');
  expect(judge(brk({}), report(old), report(old)).collateral).toEqual([]);
  expect(judge(brk({ to: 'duplicate' }), report(issue('no-connection-data', [6], 'warn')), report(old)).collateral).toEqual([]);
});

test('file names match whatever their case: the checker reports them in lower case', () => {
  const b = brk({ broken: ['A - Truck.ldr:3'], expect: [{ code: 'floating', parts: ['A - Truck.ldr:3'] }] });
  const i = issue('floating', [3]);
  i.parts![0].file = 'a - truck.ldr';
  expect(judge(b, report(i), report())).toMatchObject({ caught: true, asExpected: true });
});
