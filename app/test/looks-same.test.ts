import * as THREE from 'three';
import { expect, test } from 'vitest';
import { looksSame, type PartGeometry } from '../src/viewer/partgeom.ts';

const part = (main: THREE.BufferGeometry) => ({ main, fixed: [], placeholder: false }) as unknown as PartGeometry;
/** A quarter turn about the up axis. */
const quarter = Float64Array.from([0, 0, 0, 0, 0, 1, 0, 1, 0, -1, 0, 0]);
const half = Float64Array.from([0, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, -1]);

test('a square part looks the same after a quarter turn, a long one only after a half turn', () => {
  const square = part(new THREE.BoxGeometry(40, 24, 40));
  const long = part(new THREE.BoxGeometry(80, 24, 40));
  expect(looksSame(square, quarter)).toBe(true);
  expect(looksSame(long, quarter)).toBe(false);
  expect(looksSame(long, half)).toBe(true);
});

test('a moved part does not look the same', () => {
  expect(looksSame(part(new THREE.BoxGeometry(40, 24, 40)), Float64Array.from([20, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]))).toBe(false);
});
