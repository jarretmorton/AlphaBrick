/**
 * The Rotate panel's guide in the 3D view: for each model axis through the
 * part's pivot, the axis line, a faint ring and a bold arc, as long as that
 * row's step, with an arrowhead showing which way + turns the part (− when a
 * − button is pointed at). Built in model (LDraw) coordinates, to sit in ModelScene.root;
 * the arc comes from rotationArc(), the same rotation the edit applies.
 * Drawn over the parts (no depth test), and left out of the ground shadow.
 */
import * as THREE from 'three';
import { add, cross, dot, norm, ROTATE_AXES, rotationArc, scale, sub, type RotateAxis } from '../lib/edit.ts';
import type { Vec3 } from '@alphabrick/core';

/** Axis colors, shared with the panel's chips. */
export const AXIS_COLORS: Record<RotateAxis, string> = { x: '#e5484d', y: '#2f9e44', z: '#3b82f6' };

/** Ring radius per axis, as a share of the guide radius: never equal, so rings never meet. */
const RING: Record<RotateAxis, number> = { y: 1.3, x: 1.15, z: 1 };
const OPACITY = { arc: 0.95, ring: 0.3, line: 0.55, dim: 0.12 };

interface AxisParts {
  arc: THREE.MeshBasicMaterial;
  ring: THREE.MeshBasicMaterial;
  line: THREE.MeshBasicMaterial;
  plus: THREE.Mesh;
  minus: THREE.Mesh;
}

/** Unit vector perpendicular to `a`, pointing as near `toward` as it can. */
export function facing(a: Vec3, toward: Vec3): Vec3 {
  let m = sub(toward, scale(a, dot(toward, a)));
  if (Math.hypot(...m) < 0.2) m = sub([0.6, -0.5, -0.6], scale(a, dot([0.6, -0.5, -0.6], a)));
  return norm(m);
}

export class RotateGuide {
  readonly group = new THREE.Group();
  private axes = {} as Record<RotateAxis, AxisParts>;
  private disposables: { dispose(): void }[] = [];

  /**
   * center: the pivot, model coordinates. radius: the guide size in LDU.
   * view: direction toward the camera, model coordinates (arcs face it).
   * angles: each axis's step in radians (default a quarter turn).
   */
  constructor(center: Vec3, radius: number, view: Vec3 = [0.6, -0.5, -0.6], angles: Partial<Record<RotateAxis, number>> = {}) {
    this.group.userData.overlay = true;
    this.group.renderOrder = 20;
    const tube = Math.max(radius * 0.028, 0.5);
    for (const axis of ['y', 'x', 'z'] as RotateAxis[]) {
      const a = ROTATE_AXES[axis];
      const r = radius * RING[axis];
      const mat = (opacity: number) => {
        const m = new THREE.MeshBasicMaterial({ color: AXIS_COLORS[axis], transparent: true, opacity, depthTest: false, depthWrite: false });
        this.disposables.push(m);
        return m;
      };
      const arc = mat(OPACITY.arc);
      const ring = mat(OPACITY.ring);
      const line = mat(OPACITY.line);
      // the arc faces the camera: centered on the facing point, at least 15° long to stay visible
      const angle = Math.min(Math.max(angles[axis] ?? Math.PI / 2, Math.PI / 12), Math.PI * 2 - 0.2);
      const mid = facing(a, norm(view));
      const start = add(center, scale(rotationArc([0, 0, 0], axis, mid, -angle / 2, 1)[1], r));
      const pts = rotationArc(center, axis, start, angle);
      this.add(torus(center, axis, start, r, tube, angle), arc).userData = { axis, arc: start, angle };
      this.add(torus(center, axis, start, r, tube * 0.45, Math.PI * 2), ring);
      const len = r * 1.2;
      this.add(cylinder(add(center, scale(a, -len)), add(center, scale(a, len)), tube * 0.5), line);
      // tangent of a positive rotation at p is a × (p - c)
      const head = (p: Vec3, dir: Vec3, sign: 1 | -1) => {
        const m = this.add(cone(p, dir, tube), arc);
        m.userData = { axis, sign, base: p, dir };
        return m;
      };
      const end = pts[pts.length - 1];
      const plus = head(end, norm(cross(a, sub(end, center))), 1);
      const minus = head(pts[0], scale(norm(cross(a, sub(pts[0], center))), -1), -1);
      minus.visible = false;
      this.axes[axis] = { arc, ring, line, plus, minus };
    }
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
    this.disposables.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  /** Point out one axis and direction (sign −1: the −90° arrow); null shows all three, +90°. */
  focus(axis: RotateAxis | null, sign: 1 | -1 = 1) {
    for (const [k, p] of Object.entries(this.axes) as [RotateAxis, AxisParts][]) {
      const on = axis == null || axis === k;
      p.arc.opacity = on ? OPACITY.arc : OPACITY.dim;
      p.ring.opacity = on ? OPACITY.ring : OPACITY.dim / 2;
      p.line.opacity = on ? OPACITY.line : OPACITY.dim;
      const neg = axis === k && sign < 0;
      p.plus.visible = !neg;
      p.minus.visible = neg;
    }
  }

  /** Which arrowhead each axis shows, for tests. */
  state(): Record<RotateAxis, { sign: 1 | -1; opacity: number }> {
    const out = {} as Record<RotateAxis, { sign: 1 | -1; opacity: number }>;
    for (const [k, p] of Object.entries(this.axes) as [RotateAxis, AxisParts][]) out[k] = { sign: p.minus.visible ? -1 : 1, opacity: p.arc.opacity };
    return out;
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

/**
 * Ring of radius r about `axis` through c, from `start` round `arc` radians
 * the way a positive rotation goes. TorusGeometry runs from +x toward +y about
 * +z; mapping x to the start direction, z to the axis and y to axis × x makes
 * that the same turn as rotationArc() (Rodrigues, for x perpendicular to the axis).
 */
function torus(c: Vec3, axis: RotateAxis, start: Vec3, r: number, tube: number, arc: number): THREE.BufferGeometry {
  const a = ROTATE_AXES[axis];
  const x = norm(sub(start, c));
  const y = cross(a, x);
  const g = new THREE.TorusGeometry(r, tube, 6, Math.max(8, Math.round((arc / (Math.PI * 2)) * 96)), arc);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(...x), new THREE.Vector3(...y), new THREE.Vector3(...a)).setPosition(...c));
  return g;
}

function cylinder(from: Vec3, to: Vec3, r: number): THREE.BufferGeometry {
  const d = sub(to, from);
  const g = new THREE.CylinderGeometry(r, r, Math.hypot(...d), 8, 1, true);
  orient(g, norm(d), scale(add(from, to), 0.5));
  return g;
}

/** Arrowhead with its base at p, pointing along dir. */
function cone(p: Vec3, dir: Vec3, tube: number): THREE.BufferGeometry {
  const h = tube * 7;
  const g = new THREE.ConeGeometry(tube * 3, h, 12);
  orient(g, dir, add(p, scale(dir, h / 2)));
  return g;
}

/** Turn geometry built along +Y to point along dir, centered at at. */
function orient(g: THREE.BufferGeometry, dir: Vec3, at: Vec3) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir));
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(1, 1, 1)));
}
