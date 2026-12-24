import { describe, expect, it } from 'vitest';
import { mapLines, mergeModels } from '../src/merge.ts';

const L = (part: string, color: number, x: number, y = 0, z = 0) => `1 ${color} ${x} ${y} ${z} 1 0 0 0 1 0 0 0 1 ${part}.dat`;
const A = L('3001', 4, 0);
const B = L('3001', 4, 40);
const C = L('3020', 15, 80);
const D = L('3003', 1, 120);
const model = (...lines: string[]) => ['0 FILE main.ldr', '0 Test', ...lines, ''].join('\n');
const parts = (t: string) => t.split('\n').filter((l) => l.startsWith('1 '));

describe('mergeModels', () => {
  const base = model(A, B, C);

  it('combines edits to different parts, in both directions', () => {
    const mine = model(L('3001', 4, 0, -24), B, C);
    const theirs = model(A, B, L('3020', 0, 80), D);
    for (const p of ['mine', 'theirs'] as const) {
      const r = mergeModels(base, mine, theirs, p);
      expect(r.conflicts).toEqual([]);
      expect(r.text).toBe(model(L('3001', 4, 0, -24), B, L('3020', 0, 80), D));
    }
  });

  it('keeps every part both sides added at the end', () => {
    const mine = [1, 2, 3].map((n) => L('3024', 4, n * 100));
    const theirs = [4, 5, 6].map((n) => L('3024', 4, n * 100));
    const r = mergeModels(base, model(A, B, C, ...mine), model(A, B, C, ...theirs));
    expect(parts(r.text)).toEqual([A, B, C, ...theirs, ...mine]);
  });

  it('adds the same part once when both sides already have it', () => {
    const r = mergeModels(base, model(A, B, C, D), model(A, B, C, D, L('3024', 4, 5)));
    expect(parts(r.text)).toEqual([A, B, C, D, L('3024', 4, 5)]);
  });

  it('same part changed twice: the preferred side stays, and it is reported', () => {
    const m = L('3001', 4, 0, -24);
    const t = L('3001', 4, 0, -48);
    const r = mergeModels(base, model(m, B, C), model(t, B, C), 'mine');
    expect(parts(r.text)).toEqual([m, B, C]);
    expect(r.conflicts).toEqual([{ file: 'main.ldr', kind: 'part', base: A, mine: m, theirs: t }]);
    expect(parts(mergeModels(base, model(m, B, C), model(t, B, C), 'theirs').text)).toEqual([t, B, C]);
  });

  it('removed on one side, changed on the other: the preferred side stays', () => {
    const t = L('3001', 14, 40);
    expect(parts(mergeModels(base, model(A, C), model(A, t, C), 'mine').text)).toEqual([A, C]);
    const r = mergeModels(base, model(A, t, C), model(A, C), 'mine');
    expect(parts(r.text)).toEqual([A, t, C]);
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0].theirs).toBeNull();
  });

  it('a reordered line takes the other side’s change, without a copy', () => {
    const m = L('3001', 1, 0);
    const r = mergeModels(base, model(m, B, C), model(B, C, A));
    expect(parts(r.text)).toEqual([B, C, m]);
    expect(parts(mergeModels(base, model(B, C), model(B, C, A)).text)).toEqual([B, C]);
  });

  it('merges each submodel on its own, and takes new ones', () => {
    const b2 = `${base}0 FILE sub.ldr\n0 Sub\n${D}\n`;
    const mine = b2.replace(D, L('3003', 2, 120));
    const theirs = `${b2.replace(B, L('3001', 4, 40, -8))}0 FILE new.ldr\n0 New\n${C}\n`;
    const r = mergeModels(b2, mine, theirs);
    expect(r.conflicts).toEqual([]);
    expect(parts(r.text)).toEqual([A, L('3001', 4, 40, -8), C, L('3003', 2, 120), C]);
    expect(r.text.endsWith(`${C}\n`)).toBe(true);
  });

  it('spacing, number format and line endings are not changes', () => {
    const crlf = base.replace(/\n/g, '\r\n').replace('1 4 0 0 0', '1  4 0.000 0 -0');
    const r = mergeModels(base, model(A, B, C, D), crlf);
    expect(r.conflicts).toEqual([]);
    expect(parts(r.text).map((l) => l.trim())).toEqual([A, B, C, D]);
  });

  it('starts from nothing', () => {
    expect(mergeModels('', base, '').text).toBe(base);
    expect(parts(mergeModels('', model(A), model(B)).text)).toEqual([B, A]);
  });

  it('random edits on both sides: every untouched, changed and added part is there exactly once', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let run = 0; run < 300; run++) {
      const n = 3 + rnd(30);
      const lines = Array.from({ length: n }, (_, i) => L(['3001', '3020', '3024'][rnd(3)], rnd(3), i * 100));
      const owner = lines.map(() => rnd(3)); // 0 nobody, 1 mine, 2 theirs
      const want: string[] = [];
      const [mine, theirs]: [string[], string[]] = [[], []];
      lines.forEach((l, i) => {
        const del = rnd(3) === 0;
        const edited = l.replace(/^(1 \d+ \d+) 0 /, `$1 ${-8 * (1 + rnd(5))} `);
        const mk = (o: number) => (owner[i] !== o ? [l] : del ? [] : [edited]);
        mine.push(...mk(1));
        theirs.push(...mk(2));
        want.push(...(owner[i] === 0 ? [l] : del ? [] : [edited]));
        if (rnd(5) === 0) {
          const a = L('3005', 7, i * 100 + 50);
          mine.push(a);
          want.push(a);
        }
        if (rnd(5) === 0) {
          const a = L('3005', 8, i * 100 + 60);
          theirs.push(a);
          want.push(a);
        }
      });
      for (const p of ['mine', 'theirs'] as const) {
        const r = mergeModels(model(...lines), model(...mine), model(...theirs), p);
        expect(r.conflicts).toEqual([]);
        expect(parts(r.text).sort()).toEqual([...want].sort());
      }
    }
  });

  it('two very different 6,000-line files merge in reasonable time', () => {
    const many = (k: number) => model(...Array.from({ length: 6000 }, (_, i) => L('3001', k, i * k)));
    const t0 = performance.now();
    mergeModels(many(1), many(2), many(3));
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('mapLines', () => {
  it('follows unchanged, changed and moved lines; removed ones are absent', () => {
    const m = mapLines(model(A, B, C, D), model(L('3024', 0, 9), B, L('3020', 15, 80, -8), A));
    expect([...m]).toEqual([[1, 1], [2, 2], [3, 6], [4, 4], [5, 5], [7, 7]].sort((x, y) => x[0] - y[0]));
  });
});
