/** Where a copy of some parts goes: the nearest clear place, better one where it holds on to something. */
import { mul, type Mat, type PartInstance, type Vec3 } from '@alphabrick/core';
import type { Collider } from './collide.ts';
import type { WorldSnap } from './connect.ts';
import { add, scale, translation, worldBox, type Box } from './edit.ts';

export interface CopyTools {
  box(part: string): Box;
  /** A placed part's connection points. */
  points(p: { part: string; matrix: Mat }): WorldSnap[];
  collider: Collider;
  joins(a: WorldSnap[], b: WorldSnap[]): boolean;
}

const STUD = 20;
/** A stud's height, which a part's box includes and the part above covers. */
const STUD_TOP = 4;
/** Steps to look sideways before going past everything. */
const FAR = 12;

export function copySpot(parts: PartInstance[], all: PartInstance[], t: CopyTools): Vec3 {
  const placed = all.map((p) => ({ p, box: worldBox(p.matrix, t.box(p.part)) }));
  const boxes = parts.map((p) => worldBox(p.matrix, t.box(p.part)));
  const size = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k])) - Math.min(...boxes.map((b) => b.min[k])));
  const wide = (k: number) => Math.ceil((size[k] - 0.5) / STUD) * STUD;
  const moved = (by: Vec3) => parts.map((p, i) => ({ part: p.part, matrix: mul(translation(by), p.matrix), box: { min: add(boxes[i].min, by), max: add(boxes[i].max, by) } }));
  const near = (b: Box, room: number) => placed.filter((q) => [0, 1, 2].every((k) => b.min[k] < q.box.max[k] + room && b.max[k] > q.box.min[k] - room)).map((q) => q.p);
  const clear = (by: Vec3) =>
    moved(by).every((c) => {
      const others = near(c.box, -0.5);
      return !others.length || !t.collider(c, others);
    });
  const holds = (by: Vec3) => moved(by).some((c) => t.joins(t.points(c), near(c.box, 1).flatMap((q) => t.points(q))));

  const beside: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, , z]) => [x * wide(0), 0, z * wide(2)] as Vec3);
  const first: Vec3[] = [[0, -(size[1] - STUD_TOP), 0], [0, -size[1], 0], ...beside].filter((v) => v.some((x) => Math.abs(x) > 0.01)) as Vec3[];
  const free = first.filter(clear);
  const held = free.find(holds);
  if (held) return held;
  for (let n = 1; n <= FAR; n++) for (const d of beside) if (clear(scale(d, n))) return scale(d, n);
  const right = Math.max(...placed.map((q) => q.box.max[0])) - Math.min(...boxes.map((b) => b.min[0]));
  return [Math.ceil(right / STUD + 1) * STUD, 0, 0];
}
