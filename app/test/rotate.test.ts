// @vitest-environment happy-dom
/**
 * Rotate: the guide's arrows point the way rotate() turns the part, the
 * panel's buttons point out their axis and direction, and the guide follows
 * edits and goes with the panel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { apply, type Mat, type PartInstance, type Vec3 } from '@alphabrick/core';
import { cross, norm, rotate, rotationArc, sub, type RotateAxis } from '../src/lib/edit.ts';
import { facing, RotateGuide } from '../src/viewer/rotate-guide.ts';
import { saveSettings } from '../src/lib/settings.ts';

vi.mock('../src/viewer/view3d.ts', () => ({
  View3D: class {
    onPick = null;
    onFrame = null;
    onTheme = null;
    applyRender() {}
    setModel() {}
    fit() {}
    setInsetRight() {}
    requestRender() {}
    renderNow() {}
    dispose() {}
    viewDirection() {
      return [0.6, -0.5, -0.6];
    }
  },
}));
const { ModelPage } = await import('../src/ui/model-page.ts');

async function until(cond: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const M = (...v: number[]): Mat => Float64Array.from(v);
const close = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
const AXES: RotateAxis[] = ['x', 'y', 'z'];

describe('rotation arcs', () => {
  it('end where rotate() takes the point, for every axis and both directions', () => {
    // a part at (30, -8, 12), turned a quarter about y; its centre 10 LDU up its own -y
    const world = M(30, -8, 12, 0, 0, 1, 0, 1, 0, -1, 0, 0);
    const centre: Vec3 = [0, -10, 0];
    const c = apply(world, ...centre);
    const local: Vec3 = [20, -4, 6]; // a point on the part
    const p = apply(world, ...local);
    for (const axis of AXES) {
      for (const q of [1, -1]) {
        const after = rotate(world, world, centre, axis, q);
        const arc = rotationArc(c, axis, p, (q * Math.PI) / 2);
        close(arc[0], p);
        close(arc[arc.length - 1], apply(after, ...local));
      }
    }
  });
  it('+90° about y in LDraw (-Y up) takes +x to -z', () => {
    const arc = rotationArc([0, 0, 0], 'y', [1, 0, 0], Math.PI / 2);
    close(arc[arc.length - 1], [0, 0, -1]);
  });
  it('faces the arcs toward the camera, and copes with a camera on the axis', () => {
    close(facing([0, 1, 0], [0.6, -0.5, -0.6]), norm([0.6, 0, -0.6]));
    const f = facing([0, 1, 0], [0, -1, 0]);
    expect(Math.hypot(...f)).toBeCloseTo(1);
    expect(f[1]).toBeCloseTo(0);
  });
});

describe('RotateGuide', () => {
  it('the +90° arrowhead points along the positive rotation; −90° the other way', () => {
    const c: Vec3 = [5, -20, 3];
    const g = new RotateGuide(c, 40);
    const heads = g.group.children.filter((o) => (o as THREE.Mesh).geometry instanceof THREE.ConeGeometry) as THREE.Mesh[];
    expect(heads).toHaveLength(6);
    for (const h of heads) {
      const { axis, sign, base, dir } = h.userData as { axis: RotateAxis; sign: 1 | -1; base: Vec3; dir: Vec3 };
      // the geometry's apex (vertex 0) lies ahead of the base along dir
      const pos = h.geometry.getAttribute('position');
      const toApex = norm(sub([pos.getX(0), pos.getY(0), pos.getZ(0)], base));
      expect(toApex[0] * dir[0] + toApex[1] * dir[1] + toApex[2] * dir[2]).toBeCloseTo(1, 6);
      // the base sits on that axis's ring, and dir is the way rotationArc moves it for that sign
      const step = rotationArc(c, axis, base, sign * 0.01, 1)[1];
      const move = norm(sub(step, base));
      expect(move[0] * dir[0] + move[1] * dir[1] + move[2] * dir[2]).toBeGreaterThan(0.999);
      expect(Math.abs(sub(base, c)[{ x: 0, y: 1, z: 2 }[axis]])).toBeLessThan(1e-9);
      // +90° heads show at first, −90° heads are hidden
      expect(h.visible).toBe(sign > 0);
    }
    g.dispose();
  });
  it('each quarter arc runs from its start the positive way, to the +90° arrowhead', () => {
    const c: Vec3 = [5, -20, 3];
    const g = new RotateGuide(c, 40);
    const arcs = g.group.children.filter((o) => o.userData.arc) as THREE.Mesh[];
    expect(arcs).toHaveLength(3);
    for (const m of arcs) {
      const axis = m.userData.axis as RotateAxis;
      const a = ({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as Record<RotateAxis, Vec3>)[axis];
      const x = norm(sub(m.userData.arc, c));
      const y = cross(a, x);
      const pos = m.geometry.getAttribute('position');
      let hi = -Infinity;
      let lo = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const d = sub([pos.getX(i), pos.getY(i), pos.getZ(i)], c);
        const t = Math.atan2(d[0] * y[0] + d[1] * y[1] + d[2] * y[2], d[0] * x[0] + d[1] * x[1] + d[2] * x[2]);
        hi = Math.max(hi, t);
        lo = Math.min(lo, t);
      }
      expect(lo).toBeGreaterThan(-0.05);
      expect(hi).toBeCloseTo(Math.PI / 2, 1);
      // and the +90° head sits where rotationArc ends
      const head = g.group.children.find((o) => o.userData.axis === axis && o.userData.sign === 1)!;
      close(head.userData.base, rotationArc(c, axis, m.userData.arc, Math.PI / 2)[24]);
    }
    g.dispose();
  });
  it('focus points out one axis and direction; null shows all three at +90°', () => {
    const g = new RotateGuide([0, 0, 0], 30);
    g.focus('x', -1);
    const s = g.state();
    expect(s.x.sign).toBe(-1);
    expect(s.y.sign).toBe(1);
    expect(s.x.opacity).toBeGreaterThan(s.y.opacity);
    expect(s.z.opacity).toBe(s.y.opacity);
    g.focus(null);
    expect(Object.values(g.state()).map((v) => v.sign)).toEqual([1, 1, 1]);
    expect(new Set(Object.values(g.state()).map((v) => v.opacity)).size).toBe(1);
    expect(g.group.userData.overlay).toBe(true);
    g.dispose();
  });
});

const MODEL = ['0 FILE cart.ldr', '0 cart', '1 15 0 0 0 1 0 0 0 1 0 0 0 1 3023.dat', '1 4 0 -8 0 1 0 0 0 1 0 0 0 1 3001.dat', ''].join('\n');

describe('Rotate in the page', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    const files: Record<string, string> = { 'models/cart/packed.mpd': MODEL, 'models/cart/build.yaml': 'title: Cart\nstatus: draft\n' };
    vi.stubGlobal('fetch', async (url: string) => {
      const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
      return files[path] != null ? new Response(files[path]) : new Response('{"message":"Not Found"}', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const panel = () => document.querySelector('.picker[aria-label^="Rotate"]') as HTMLElement;
  const btn = (el: Element, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

  it('Rotate… draws the guide on the part; buttons point out their axis; a rotation redraws it; Done removes it', async () => {
    const page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view' });
    document.body.append(page.el);
    const p = page as any;
    await until(() => !!p.current);
    const part = (p.current.parts as PartInstance[]).find((q) => q.line === 3)!;
    p.onPick(part);
    btn(p.infoCard, 'Rotate…').click();
    expect(panel().querySelector('strong')!.textContent).toBe('Rotate');
    const rows = [...panel().querySelectorAll('.rp-row')];
    expect(rows.map((r) => r.textContent)).toEqual(['Spin (up axis)−90°+90°', 'Tip (side axis)−90°+90°', 'Roll (front axis)−90°+90°']);
    const g1 = p.rotateGuide as RotateGuide;
    expect(g1.group.parent).toBe(p.current.root);
    // pointing at Tip −90° shows that axis, the other way round
    const tipMinus = rows[1].querySelectorAll('button')[0] as HTMLButtonElement;
    tipMinus.dispatchEvent(new Event('mouseenter'));
    expect(g1.state().x.sign).toBe(-1);
    expect(g1.state().x.opacity).toBeGreaterThan(g1.state().y.opacity);
    tipMinus.dispatchEvent(new Event('mouseleave'));
    expect(g1.state().x.sign).toBe(1);
    // +90° about the up axis: one edit, and the guide is redrawn on the rebuilt scene
    btn(rows[0], '+90°').click();
    await until(() => !(document.querySelector('.save-bar') as HTMLElement).hidden);
    expect(document.querySelector('.save-bar')!.textContent).toMatch(/^1 unsaved change: rotate 3023 \(white\)/);
    const g2 = p.rotateGuide as RotateGuide;
    expect(g2).not.toBe(g1);
    expect(g1.group.parent).toBeNull();
    expect(g2.group.parent).toBe(p.current.root);
    // the line now holds a quarter turn about y: +x goes to -z
    const ref = p.refOf(p.picked);
    expect([...ref.matrix.slice(3)].map((v: number) => Math.round(v) + 0)).toEqual([0, 0, 1, 0, 1, 0, -1, 0, 0]);
    btn(panel(), 'Done').click();
    expect(p.rotateGuide).toBeNull();
    expect(g2.group.parent).toBeNull();
    page.dispose();
  });
});
