// @vitest-environment happy-dom
/**
 * Rotate: the guide's arrows point the way rotate() turns the part, the
 * panel's buttons point out their axis and direction, and the guide follows
 * edits and goes with the panel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { apply, type Mat, type PartInstance, type Snap, type Vec3 } from '@alphabrick/core';
import { cross, norm, parseStep, rotate, rotateAbout, rotationArc, sub, type RotateAxis } from '../src/lib/edit.ts';
import { connectionPivot } from '../src/lib/connect.ts';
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

describe('pivot and step', () => {
  // LDraw-style: top at y 0; studs point up (-y), 4 LDU tall; anti-studs from the bottom face up
  const stud = (x: number, y = 0): Snap => ({ kind: 'cyl', gender: 'M', origin: [x, y, 0], axis: [0, -1, 0], t0: 0, secs: [{ shape: 'R', radius: 6, length: 4 }], caps: 'one', source: 't' });
  const anti = (x: number, y: number, len: number): Snap => ({ kind: 'cyl', gender: 'F', origin: [x, y, 0], axis: [0, -1, 0], t0: 0, secs: [{ shape: 'R', radius: 6, length: len }], caps: 'one', source: 't' });
  const brick = [stud(-10), stud(10), anti(-10, 24, 20), anti(10, 24, 20)];
  // a 1 x 1 "arm": one stud on top, one anti-stud under its 8 LDU body
  const arm = [stud(0), anti(0, 8, 4)];
  const I = M(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);

  it('an arm on one stud turns about that stud', () => {
    const world = M(10, -8, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
    const far = { world: M(500, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), snaps: brick };
    const p = connectionPivot({ world, snaps: arm }, [far, { world: I, snaps: brick }])!;
    expect(p.kind).toBe('joint');
    expect(p.joints).toBe(1);
    expect(p.neighbours).toEqual([1]);
    // the middle of the 4 LDU the stud and anti-stud share, on the stud's axis
    close(p.point, [10, -2, 0]);
    // tipping it about that point leaves the joint where it was
    const after = rotateAbout(world, world, p.point, 'x', Math.PI / 6);
    // (line positions are kept to 4 decimals)
    apply(after, 0, 6, 0).forEach((v, i) => expect(v).toBeCloseTo(p.point[i], 3));
  });
  it('a brick on two studs turns about the middle of both', () => {
    const p = connectionPivot({ world: M(0, -24, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), snaps: brick }, [{ world: I, snaps: brick }])!;
    expect(p.joints).toBe(2);
    close(p.point, [0, -2, 0]);
  });
  it('connected to nothing: the middle of its own points; no points: null', () => {
    const p = connectionPivot({ world: I, snaps: arm }, [{ world: M(500, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), snaps: brick }])!;
    expect(p.kind).toBe('points');
    close(p.point, [0, 2, 0]); // stud middle (0, -2, 0) and anti-stud middle (0, 6, 0)
    expect(connectionPivot({ world: I, snaps: [] }, [])).toBeNull();
  });
  it('reads a typed step: above 0 and at most 360', () => {
    expect(parseStep('15')).toBe(15);
    expect(parseStep(' 22.5° ')).toBe(22.5);
    expect(parseStep('7,5')).toBe(7.5);
    expect(parseStep('360')).toBe(360);
    for (const bad of ['0', '-5', '400', 'abc', '']) expect(parseStep(bad)).toBeNull();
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

  it('Rotate… draws the guide on the part; buttons point out their axis; steps are typed; a rotation redraws it; Done removes it', async () => {
    const page = new ModelPage({ kind: 'repo', slug: 'cart', tab: 'view' });
    document.body.append(page.el);
    const p = page as any;
    await until(() => !!p.current);
    const part = (p.current.parts as PartInstance[]).find((q) => q.line === 3)!;
    p.onPick(part);
    btn(p.infoCard, 'Rotate…').click();
    expect(panel().querySelector('strong')!.textContent).toBe('Rotate');
    const rows = [...panel().querySelectorAll('.rp-row')];
    expect(rows.map((r) => r.querySelector('.rp-label')!.textContent)).toEqual(['Spin (up axis)', 'Tip (side axis)', 'Roll (front axis)']);
    const steps = rows.map((r) => r.querySelector('input.rot-step') as HTMLInputElement);
    expect(steps.map((i) => i.value)).toEqual(['90', '90', '90']);
    const signBtn = (r: Element, sign: '+' | '-') => r.querySelector(`button[data-sign="${sign}"]`) as HTMLButtonElement;
    expect(signBtn(rows[0], '+').getAttribute('aria-label')).toBe('Spin (up axis) plus 90 degrees');
    // no Shadow library here, only the bundled points: it says what it turns about
    await until(() => !/^Finding/.test(panel().querySelector('.rot-pivot')!.textContent!));
    expect(panel().querySelector('.rot-pivot')!.textContent).toMatch(/turns about (its center|the middle of its connection points)\./);
    const g1 = p.rotateGuide as RotateGuide;
    expect(g1.group.parent).toBe(p.current.root);
    // pointing at Tip − shows that axis, the other way round
    const tipMinus = signBtn(rows[1], '-');
    tipMinus.dispatchEvent(new Event('mouseenter'));
    expect(g1.state().x.sign).toBe(-1);
    expect(g1.state().x.opacity).toBeGreaterThan(g1.state().y.opacity);
    tipMinus.dispatchEvent(new Event('mouseleave'));
    expect(g1.state().x.sign).toBe(1);
    // a bad step disables that row's buttons; 45 works
    steps[0].value = '0';
    steps[0].dispatchEvent(new Event('input'));
    expect(signBtn(rows[0], '+').disabled).toBe(true);
    expect(steps[0].hasAttribute('aria-invalid')).toBe(true);
    steps[0].value = '45';
    steps[0].dispatchEvent(new Event('input'));
    expect(signBtn(rows[0], '+').disabled).toBe(false);
    expect(signBtn(rows[0], '+').getAttribute('aria-label')).toBe('Spin (up axis) plus 45 degrees');
    const g45 = p.rotateGuide as RotateGuide;
    expect(g45).not.toBe(g1);
    expect(g45.group.children.find((o) => o.userData.axis === 'y' && o.userData.arc)!.userData.angle).toBeCloseTo(Math.PI / 4);
    // + about the up axis: one edit, and the guide is redrawn on the rebuilt scene
    signBtn(rows[0], '+').click();
    await until(() => !(document.querySelector('.save-bar') as HTMLElement).hidden);
    expect(document.querySelector('.save-bar')!.textContent).toMatch(/^1 unsaved change: (move and )?rotate 3023 \(white\)/);
    const g2 = p.rotateGuide as RotateGuide;
    expect(g2).not.toBe(g45);
    expect(g45.group.parent).toBeNull();
    expect(g2.group.parent).toBe(p.current.root);
    // the line now holds an eighth turn about y
    const ref = p.refOf(p.picked);
    const c = Math.SQRT1_2;
    [c, 0, c, 0, 1, 0, -c, 0, c].forEach((v, i) => expect(ref.matrix[3 + i]).toBeCloseTo(v, 6));
    // the step stays for the next panel
    btn(panel(), 'Done').click();
    expect(p.rotateGuide).toBeNull();
    expect(g2.group.parent).toBeNull();
    p.onPick(p.current.parts.find((q: PartInstance) => q.line === 4));
    btn(p.infoCard, 'Rotate…').click();
    expect((panel().querySelector('input.rot-step') as HTMLInputElement).value).toBe('45');
    page.dispose();
  });
});
