/**
 * Dragging parts over the model: they are shown where they would land, at the
 * nearest place their connection points fit the part under them without a
 * clash, or on the ground beside the model. Letting go puts them there.
 */
import { mul, type ConnectionModel, type Mat, type PartInstance, type Vec3 } from '@alphabrick/core';
import type { Collider } from '../lib/collide.ts';
import type { Landing, WorldSnap } from '../lib/connect.ts';
import { add, sub, translation, worldBox, type Box } from '../lib/edit.ts';
import type { ModelScene } from '../viewer/scene.ts';
import type { Drag, View3D } from '../viewer/view3d.ts';

/** Parts on the ground stay in step with where they were, to half a stud. */
const GRID = 10;
/** Room to leave out of a box test, so parts that only touch are not tested against each other. */
const SLACK = 0.5;

export interface Drop {
  by: Vec3;
  /** The part it lands on, null on the ground. */
  on: PartInstance | null;
  links: number;
}

export interface PartDragOptions {
  view: Pick<View3D, 'pickAt' | 'levelAt' | 'screenOf' | 'requestRender'>;
  scene: Pick<ModelScene, 'parts' | 'carry' | 'carryBy' | 'drop' | 'lastPoint'>;
  /** The parts that move; the first is the one taken hold of. */
  parts: PartInstance[];
  /** Shown parts that move along without being dragged themselves: other copies of the same line in a submodel. */
  along(p: PartInstance): boolean;
  box(part: string): Box;
  tools: Promise<{ lib: typeof import('../lib/connect.ts'); cm: ConnectionModel; collider: Collider }>;
  started(): void;
  /** Let go: the place, or null when it goes back (`why`: it never left, no room there, or nothing fits there). */
  dropped(to: Drop | null, why: 'same' | 'full' | 'miss' | 'cancel'): void;
}

const near = (a: Box, b: Box) => [0, 1, 2].every((k) => a.min[k] < b.max[k] - SLACK && a.max[k] > b.min[k] + SLACK);
const shift = (b: Box, v: Vec3): Box => ({ min: add(b.min, v), max: add(b.max, v) });

export class PartDrag implements Drag {
  private o: PartDragOptions;
  private ids: Set<number>;
  private still: { part: PartInstance; box: Box }[];
  private boxes: Box[];
  /** Middle of the underside of what moves, and where that shows in the window. */
  private anchor: Vec3;
  private from: [number, number];
  private ground: number;
  private tools: { lib: typeof import('../lib/connect.ts'); cm: ConnectionModel; collider: Collider } | null = null;
  private points: WorldSnap[] | null = null;
  private targets = new Map<PartInstance, WorldSnap[] | null>();
  private last: [number, number] | null = null;
  private frame = 0;
  private over = false;
  private at: Drop | null = null;
  private full = false;
  private missed = false;

  constructor(o: PartDragOptions) {
    this.o = o;
    const moving = new Set(o.scene.parts.filter((p) => o.parts.includes(p) || o.along(p)));
    this.ids = new Set([...moving].map((p) => p.id));
    this.boxes = o.parts.map((p) => worldBox(p.matrix, o.box(p.part)));
    this.still = o.scene.parts.filter((p) => !moving.has(p)).map((part) => ({ part, box: worldBox(part.matrix, o.box(part.part)) }));
    const min = [0, 1, 2].map((k) => Math.min(...this.boxes.map((b) => b.min[k])));
    const max = [0, 1, 2].map((k) => Math.max(...this.boxes.map((b) => b.max[k])));
    this.anchor = [(min[0] + max[0]) / 2, max[1], (min[2] + max[2]) / 2];
    this.ground = this.still.length ? Math.max(...this.still.map((s) => s.box.max[1])) : max[1];
    this.from = o.view.screenOf(this.anchor);
  }

  start() {
    this.o.started();
    this.o.scene.carry(this.o.parts);
    void this.o.tools.then(async (t) => {
      await Promise.all([...new Set(this.o.parts.map((p) => p.part))].map((p) => t.cm.preload(p)));
      this.tools = t;
      this.points = t.lib.placedPoints(this.o.parts.map((p) => ({ world: p.matrix, snaps: t.cm.snaps(p.part) })));
      this.later();
    }, () => undefined); // no connection data: it can still go on the ground
  }

  move(dx: number, dy: number) {
    this.last = [this.from[0] + dx, this.from[1] + dy];
    this.later();
  }

  /** Aim once per frame, however fast the pointer moves. */
  private later() {
    if (this.over || this.frame || !this.last) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.aim();
    });
  }

  end() {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.aim();
    }
    this.stop();
    const to = this.full ? null : this.at;
    const moved = to && Math.hypot(...to.by) > 0.01;
    this.o.dropped(moved ? to : null, this.full ? 'full' : this.missed && !to ? 'miss' : 'same');
  }

  cancel() {
    this.stop();
    this.o.dropped(null, 'cancel');
  }

  private stop() {
    this.over = true;
    cancelAnimationFrame(this.frame);
    this.o.scene.drop();
    this.o.view.requestRender();
  }

  /** Is there room for the parts, moved by v? */
  private free(v: Vec3): boolean {
    const m = translation(v);
    return this.o.parts.every((p, i) => {
      const b = shift(this.boxes[i], v);
      const others = this.still.filter((s) => near(b, s.box));
      if (!others.length) return true;
      // without the collision test, a box that overlaps is taken as a clash
      return !!this.tools && !this.tools.collider({ part: p.part, matrix: mul(m, p.matrix) as Mat }, others.map((s) => s.part));
    });
  }

  private pointsOf(p: PartInstance): WorldSnap[] | null {
    const hit = this.targets.get(p);
    if (hit !== undefined) return hit;
    this.targets.set(p, null);
    const t = this.tools!;
    void t.cm.preload(p.part).then(() => {
      this.targets.set(p, t.lib.placedPoints([{ world: p.matrix, snaps: t.cm.snaps(p.part) }]));
      this.later();
    }, () => undefined);
    return null;
  }

  private show(d: Drop, clash: boolean) {
    this.at = d;
    this.full = clash;
    this.o.scene.carryBy(d.by, clash);
    this.o.view.requestRender();
  }

  private aim() {
    const [x, y] = this.last!;
    const on = this.o.view.pickAt(x, y, this.ids);
    const hit = this.o.scene.lastPoint;
    if (on && hit) {
      if (!this.points) return; // still loading: it stays where it is until then
      const target = this.pointsOf(on);
      if (!target) return;
      const list: Landing[] = this.tools!.lib.landings(this.points, target, this.anchor, hit);
      const free = list.find((l) => this.free(l.by));
      if (free) return this.show({ by: free.by, on, links: free.links }, false);
      if (list.length) return this.show({ by: list[0].by, on, links: 0 }, true);
    }
    const g = this.o.view.levelAt(x, y, this.ground);
    if (on) this.missed = true;
    if (!g || on) return; // nothing fits there: it stays at the last place that did
    const v = sub(g, this.anchor);
    const by: Vec3 = [Math.round(v[0] / GRID) * GRID, this.ground - this.anchor[1], Math.round(v[2] / GRID) * GRID];
    this.show({ by, on: null, links: 0 }, !this.free(by));
  }
}
