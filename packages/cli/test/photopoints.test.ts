/** Camera and unknown sizes from picked corners (DECISIONS J12). */
import { describe, expect, it } from 'vitest';
import type { Camera } from '../src/photofit.ts';
import { fitPoints, parseExpr, parsePoints, pointOnPlane, projectPoint, upright } from '../src/photopoints.ts';

const SIZE: [number, number] = [1000, 750];
const CAM: Camera = [42, 28, 7, 24, 520, 5, -30, 8];

/** Two walls `w` either side of the middle and a seat, seen by CAM with a pixel or so of picking error. */
function pointsText(w: number, seat: number, bad = false): string {
  const at: [string, number[]][] = [];
  for (const z of [-60, 20, 60]) for (const y of [-4, -24]) at.push([`-w-8 ${y} ${z}`, [-w - 8, y, z]], [`w ${y} ${z}`, [w, y, z]]);
  for (const [x, z] of [[-20, 40], [20, -40], [-20, -40]]) at.push([`${x} seat-16 ${z}`, [x, seat - 16, z]], [`${x} seat ${z}`, [x, seat, z]]);
  const lines = at.map(([s, p], i) => {
    const [u, v] = projectPoint(CAM, SIZE, p);
    return `${(u + 0.7 * Math.sin(i * 7) + (bad && i === 3 ? 80 : 0)).toFixed(1)} ${(v + 0.7 * Math.cos(i * 5)).toFixed(1)}  ${s}  corner ${i}`;
  });
  return `# corners in refs/sled.jpg\nw = 34   # a guess\nseat = -30\n${lines.join('\n')}\n`;
}

describe('points file', () => {
  it('reads sums with unknowns', () => {
    expect(parseExpr('-w-8')).toEqual({ c: -8, k: { w: -1 } });
    expect(parseExpr('2*h+4.5-h')).toEqual({ c: 4.5, k: { h: 1 } });
    for (const s of ['', 'w8+', '4 4', '3w', 'a--b']) expect(() => parseExpr(s), s).toThrow(/not a coordinate/);
  });
  it('names the photo, and says which line is wrong and which guess is missing', () => {
    expect(parsePoints(pointsText(25, -21))).toMatchObject({ photo: 'refs/sled.jpg', unknowns: { w: 34, seat: -30 } });
    expect(() => parsePoints('10 20 1 2 3\n10 twenty 1 2 3')).toThrow(/line 2/);
    expect(() => parsePoints('10 20 gap 2 3')).toThrow(/first guess for gap/);
  });
});

describe('fitPoints', () => {
  it('finds sizes that were guessed wrong, with the camera', () => {
    const r = fitPoints(parsePoints(pointsText(25, -21)), SIZE);
    const [w, seat] = r.unknowns;
    expect(Math.abs(w.value - 25)).toBeLessThan(1);
    expect(Math.abs(seat.value + 21)).toBeLessThan(1);
    expect(w.give).toBeLessThan(1.5);
    expect(r.rms).toBeLessThan(1.5);
    CAM.slice(0, 3).forEach((v, i) => expect(Math.abs(r.camera[i] - v)).toBeLessThan(2));
  });
  it('one wrong pick stands out and does not bend the rest', () => {
    const r = fitPoints(parsePoints(pointsText(25, -21, true)), SIZE);
    expect(r.misses.indexOf(Math.max(...r.misses))).toBe(3);
    expect(Math.abs(r.unknowns[0].value - 25)).toBeLessThan(1.5);
  });
  it('refuses too few points, and points all in one plane', () => {
    const p = parsePoints(pointsText(25, -21));
    expect(() => fitPoints({ ...p, points: p.points.slice(0, 4) }, SIZE)).toThrow(/too few/);
    const flat = parsePoints('1 1 0 0 0\n9 1 0 0 20\n9 9 0 -20 20\n1 9 0 -20 0\n5 5 0 -10 10');
    expect(() => fitPoints(flat, SIZE)).toThrow(/one plane/);
  });
});

it('upright keeps the view, whole turns and past the top alike', () => {
  for (const c of [[42, 28, 367], [-318, 388, 7], [222, 152, 187], [-138, -208, -173]]) {
    const cam = [...c, ...CAM.slice(3)] as Camera;
    const before = projectPoint(cam, SIZE, [-33, -24, 60]);
    upright(cam);
    projectPoint(cam, SIZE, [-33, -24, 60]).forEach((v, i) => expect(v).toBeCloseTo(before[i], 6));
    expect(Math.abs(cam[1])).toBeLessThanOrEqual(90);
    expect(Math.abs(cam[2])).toBeLessThanOrEqual(180);
  }
});

it('pointOnPlane undoes projectPoint', () => {
  const p = [-33, -24, 60];
  for (const axis of [0, 1, 2] as const) pointOnPlane(CAM, SIZE, projectPoint(CAM, SIZE, p), axis, p[axis]).forEach((v, i) => expect(v).toBeCloseTo(p[i], 3));
});
