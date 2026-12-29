/**
 * The 3D scene of one model file: one set of instanced meshes per distinct
 * part, so a few thousand parts cost a few hundred draw calls. Every view
 * (steps, diff, highlight) is a function from part to InstanceState; apply()
 * rewrites the instance buffers compactly, so hidden parts cost nothing.
 */
import type { PartInstance } from '@alphabrick/core';
import { toMatrix4Elements } from '@alphabrick/core';
import * as THREE from 'three';
import type { LoadedModel } from '../lib/model.ts';
import { NO_SUBMODEL_COLOR, PALETTE, type ColorBy, type EdgeMode } from '../lib/render-settings.ts';
import { currentTheme, SCENE_COLORS } from '../lib/theme.ts';
import { buildPartGeometry, type PartGeometry } from './partgeom.ts';

export interface InstanceState {
  visible: boolean;
  /** Replace the part's colors with this one (0xRRGGBB, sRGB). */
  tint?: number | null;
  /** 0..1: blend the color toward white (dims earlier steps). */
  fade?: number;
  /** Glow on and off over the part's own color: two parts that clash, or a part just changed by someone else. */
  pulse?: Pulse | null;
  /** Draw see-through (removed parts in a diff, context parts). */
  ghost?: boolean;
}

export type Pulse = 'clash' | 'new';
/** Glow colors: the first, or the second on parts too close to it to show. */
const GLOW: Record<Pulse, [number, number]> = { clash: [0xffffff, 0xe000b8], new: [0x22c55e, 0x00c8ff] };
/** Seconds per pulse, and how long it runs before the glow stays on (drawing all the time drains a phone). */
const PULSE_S = 1.4;
const PULSE_FOR_S = 30;

/** The glow color of `kind` that stands out on a part of this color. */
export function glowColor(kind: Pulse, part: THREE.Color): number {
  const a = part.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const far = (hex: number) => {
    const b = new THREE.Color(hex).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  };
  const [first, second] = GLOW[kind];
  return far(first) >= 0.75 ? first : second;
}

/** How apply() draws: set by the page from the render settings. */
export interface SceneOptions {
  edges: EdgeMode;
  colorBy: ColorBy;
  /** Multiplier on InstanceState.fade. */
  fadeStrength: number;
  /** Color faded parts blend toward (sRGB hex), near the background. */
  fadeTo: number;
}

type Category = 'opaque' | 'trans' | 'ghost';
const CATS: Category[] = ['opaque', 'trans', 'ghost'];

const geometryCache = new WeakMap<LoadedModel, Map<string, PartGeometry>>();

export function partGeometry(model: LoadedModel, part: string): PartGeometry {
  let m = geometryCache.get(model);
  if (!m) geometryCache.set(model, (m = new Map()));
  let g = m.get(part);
  if (!g) m.set(part, (g = buildPartGeometry(model.resolver, part)));
  return g;
}

function makeMaterials() {
  const base = { roughness: 0.6, metalness: 0.0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  return {
    opaque: new THREE.MeshStandardMaterial({ ...base }),
    trans: new THREE.MeshStandardMaterial({ ...base, transparent: true, opacity: 0.55, depthWrite: false }),
    ghost: new THREE.MeshStandardMaterial({ ...base, transparent: true, opacity: 0.18, depthWrite: false }),
    edges: new THREE.ShaderMaterial({
      vertexShader: `
        attribute mat4 iMatrix;
        attribute vec3 iColor;
        varying vec3 vColor;
        void main() {
          vColor = iColor;
          gl_Position = projectionMatrix * modelViewMatrix * iMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() { gl_FragColor = vec4(vColor, 1.0); }`,
    }),
  };
}

interface SubMesh {
  mesh: THREE.InstancedMesh;
  /** Fixed color of this sub-geometry, or null for the instance color. */
  fixed: number | null;
}

interface PartSet {
  part: string;
  geom: PartGeometry;
  instances: PartInstance[];
  /** Instanced meshes per category, created on first use. */
  meshes: Partial<Record<Category, SubMesh[]>>;
  edges: THREE.LineSegments | null;
  edgeMatrix: THREE.InstancedBufferAttribute | null;
  edgeColor: THREE.InstancedBufferAttribute | null;
}

export class ModelScene {
  readonly model: LoadedModel;
  readonly parts: PartInstance[];
  /** Rotated so LDraw's -Y up becomes three.js +Y up. */
  readonly root = new THREE.Group();
  private sets: PartSet[] = [];
  private mats = makeMaterials();
  private colorCache = new Map<number, { rgb: THREE.Color; edge: THREE.Color; trans: boolean }>();
  /** Total triangles uploaded (one copy per distinct part). */
  readonly triangles: number;
  opts: SceneOptions = { edges: 'on', colorBy: 'color', fadeStrength: 1, fadeTo: SCENE_COLORS[currentTheme()].fadeTo };
  /** Bumped by every apply(), so the view knows when to redraw the ground shadow. */
  version = 0;
  /** Top-level submodel name -> palette color, in first-seen order (for "color by submodel"). */
  private submodelColors = new Map<string, number>();

  /** Glowing copies of the pulsing parts, drawn over them. */
  private glow = new THREE.Group();
  private glowMats = new Map<number, THREE.MeshBasicMaterial>();
  private glowKey = '';
  private glowSince = 0;

  constructor(model: LoadedModel, parts: PartInstance[]) {
    this.model = model;
    this.parts = parts;
    this.root.rotation.x = Math.PI;
    this.root.add(this.glow);
    for (const p of parts) {
      const sub = p.path[1];
      if (sub != null && !this.submodelColors.has(sub)) this.submodelColors.set(sub, PALETTE[this.submodelColors.size % PALETTE.length]);
    }
    const byPart = new Map<string, PartInstance[]>();
    for (const p of parts) {
      const l = byPart.get(p.part);
      if (l) l.push(p);
      else byPart.set(p.part, [p]);
    }
    let tris = 0;
    for (const [part, instances] of byPart) {
      const geom = partGeometry(model, part);
      tris += geom.triangles;
      const set: PartSet = { part, geom, instances, meshes: {}, edges: null, edgeMatrix: null, edgeColor: null };
      if (geom.edges) {
        const n = instances.length;
        const ig = new THREE.InstancedBufferGeometry();
        ig.setAttribute('position', geom.edges.getAttribute('position'));
        set.edgeMatrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
        set.edgeColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        ig.setAttribute('iMatrix', set.edgeMatrix);
        ig.setAttribute('iColor', set.edgeColor);
        ig.instanceCount = 0;
        set.edges = new THREE.LineSegments(ig, this.mats.edges);
        set.edges.frustumCulled = false;
        set.edges.visible = false;
        this.root.add(set.edges);
      }
      this.sets.push(set);
    }
    this.triangles = tris;
  }

  private color(code: number) {
    let c = this.colorCache.get(code);
    if (!c) {
      const def = this.model.colors.get(code);
      c = { rgb: new THREE.Color(def.value), edge: new THREE.Color(def.edge), trans: def.alpha != null && def.alpha < 255 };
      this.colorCache.set(code, c);
    }
    return c;
  }

  private meshesFor(set: PartSet, cat: Category): SubMesh[] {
    let l = set.meshes[cat];
    if (l) return l;
    const n = set.instances.length;
    const mk = (g: THREE.BufferGeometry, fixed: number | null): SubMesh => {
      const mesh = new THREE.InstancedMesh(g, this.mats[cat], n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.userData.ids = new Int32Array(n);
      if (cat !== 'opaque') mesh.renderOrder = cat === 'trans' ? 1 : 2;
      this.root.add(mesh);
      return { mesh, fixed };
    };
    l = [];
    if (set.geom.main) l.push(mk(set.geom.main, null));
    for (const f of set.geom.fixed) l.push(mk(f.geometry, f.color));
    set.meshes[cat] = l;
    return l;
  }

  /** Rewrite all instance buffers from a state function. */
  apply(state: (p: PartInstance) => InstanceState) {
    const tmp = new THREE.Color();
    const o = this.opts;
    // faded parts blend toward a color near the background (white in light mode, dark grey in dark mode)
    const fadeTo = new THREE.Color(o.fadeTo);
    const fadeToEdge = new THREE.Color().setHex(o.fadeTo, THREE.LinearSRGBColorSpace);
    const faceSrgb = new THREE.Color();
    const fade = (f: number | undefined) => Math.min(0.95, (f ?? 0) * o.fadeStrength);
    this.version++;
    this.glow.clear();
    const glowing: string[] = [];
    for (const set of this.sets) {
      const counts: Record<Category, number> = { opaque: 0, trans: 0, ghost: 0 };
      let edgeN = 0;
      for (const p of set.instances) {
        const s = state(p);
        if (!s.visible) continue;
        const natural = this.color(p.color);
        const cat: Category = s.ghost ? 'ghost' : natural.trans ? 'trans' : 'opaque';
        const el = toMatrix4Elements(p.matrix);
        const i = counts[cat]++;
        if (s.pulse) {
          glowing.push(`${p.file}|${p.line}|${s.pulse}`);
          this.addGlow(set.geom, el, glowColor(s.pulse, natural.rgb));
        }
        for (const sub of this.meshesFor(set, cat)) {
          sub.mesh.instanceMatrix.array.set(el, i * 16);
          const by = s.tint == null ? this.byColor(p) : null;
          if (s.tint != null) tmp.setHex(s.tint);
          else if (by != null) tmp.setHex(by);
          else if (sub.fixed != null) tmp.copy(this.color(sub.fixed).rgb);
          else tmp.copy(natural.rgb);
          if (s.fade) tmp.lerp(fadeTo, fade(s.fade));
          sub.mesh.instanceColor!.setXYZ(i, tmp.r, tmp.g, tmp.b);
          (sub.mesh.userData.ids as Int32Array)[i] = p.id;
        }
        if (set.edges && cat !== 'ghost' && o.edges !== 'off') {
          set.edgeMatrix!.array.set(el, edgeN * 16);
          // edge colors go straight to the framebuffer: keep them in sRGB
          const by = s.tint == null ? this.byColor(p) : null;
          const e = s.tint != null || by != null ? 0x202020 : natural.edge.getHex(THREE.SRGBColorSpace);
          tmp.setHex(e, THREE.LinearSRGBColorSpace);
          if (o.edges === 'soft') {
            // soft: most of the way toward the face color, so lines only hint at the shape
            faceSrgb.setHex(s.tint ?? by ?? natural.rgb.getHex(THREE.SRGBColorSpace), THREE.LinearSRGBColorSpace);
            tmp.lerp(faceSrgb, 0.6);
          }
          if (s.fade) tmp.lerp(fadeToEdge, fade(s.fade) * 0.8);
          set.edgeColor!.setXYZ(edgeN, tmp.r, tmp.g, tmp.b);
          edgeN++;
        }
      }
      for (const cat of CATS) {
        const subs = set.meshes[cat];
        if (!subs) continue;
        for (const sub of subs) {
          sub.mesh.count = counts[cat];
          sub.mesh.visible = counts[cat] > 0;
          sub.mesh.instanceMatrix.needsUpdate = true;
          sub.mesh.instanceColor!.needsUpdate = true;
        }
      }
      if (set.edges) {
        (set.edges.geometry as THREE.InstancedBufferGeometry).instanceCount = edgeN;
        set.edges.visible = edgeN > 0;
        set.edgeMatrix!.needsUpdate = true;
        set.edgeColor!.needsUpdate = true;
      }
    }
    const key = glowing.join();
    if (key !== this.glowKey) this.glowSince = performance.now();
    this.glowKey = key;
  }

  private addGlow(geom: PartGeometry, matrix: ArrayLike<number>, color: number) {
    let mat = this.glowMats.get(color);
    if (!mat) this.glowMats.set(color, (mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    for (const g of [geom.main, ...geom.fixed.map((f) => f.geometry)]) {
      if (!g) continue;
      const mesh = new THREE.Mesh(g, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(matrix as number[]);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.glow.add(mesh);
    }
  }

  /** Set the glow for this moment (ms); true while it is still pulsing and needs another frame. */
  pulseAt(now: number, still = false): boolean {
    if (!this.glow.children.length) return false;
    const t = (now - this.glowSince) / 1000;
    const moving = !still && t < PULSE_FOR_S;
    const v = moving ? 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / PULSE_S) : 0.8;
    for (const m of this.glowMats.values()) m.opacity = 0.05 + 0.75 * v;
    return moving;
  }

  /** Color for "color by submodel / step", or null for the part's own color. */
  private byColor(p: PartInstance): number | null {
    if (this.opts.colorBy === 'step') return PALETTE[p.step % PALETTE.length];
    if (this.opts.colorBy === 'submodel') {
      const sub = p.path[1];
      return sub == null ? NO_SUBMODEL_COLOR : (this.submodelColors.get(sub) ?? NO_SUBMODEL_COLOR);
    }
    return null;
  }

  /** Top-level submodels of this scene with their "color by submodel" color, in build order. */
  submodelLegend(): { name: string; color: number }[] {
    return [...this.submodelColors].map(([name, color]) => ({ name, color }));
  }

  /** Opacity of see-through parts. */
  setTransOpacity(v: number) {
    this.mats.trans.opacity = v;
  }

  /** Faceted (flat) or smooth shading. */
  setFlat(flat: boolean) {
    for (const m of [this.mats.opaque, this.mats.trans, this.mats.ghost]) {
      if (m.flatShading === flat) continue;
      m.flatShading = flat;
      m.needsUpdate = true;
    }
  }

  /** World-space bounds (after the root rotation) of the parts that pass the filter. */
  bounds(filter: (p: PartInstance) => boolean = () => true): THREE.Box3 {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const m4 = new THREE.Matrix4();
    this.root.updateMatrixWorld();
    for (const set of this.sets) {
      const { min, max } = set.geom;
      for (const p of set.instances) {
        if (!filter(p)) continue;
        m4.fromArray(toMatrix4Elements(p.matrix)).premultiply(this.root.matrixWorld);
        for (let k = 0; k < 8; k++) {
          v.set(k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]).applyMatrix4(m4);
          box.expandByPoint(v);
        }
      }
    }
    return box;
  }

  /** Where the last pick() hit, in model (LDraw) coordinates; null if it hit nothing. */
  lastPoint: [number, number, number] | null = null;

  /** The part under a ray, if any; looking through the parts in `skip` (ids). */
  pick(ray: THREE.Raycaster, skip?: Set<number>): PartInstance | null {
    // a scene shown since the last frame has not had its transforms updated yet
    this.root.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    for (const set of this.sets) for (const cat of ['opaque', 'trans'] as const) for (const s of set.meshes[cat] ?? []) if (s.mesh.visible) meshes.push(s.mesh);
    const idOf = (h: THREE.Intersection) => (h.object.userData.ids as Int32Array)[h.instanceId!];
    const hit = ray.intersectObjects(meshes, false).find((h) => h.instanceId != null && !skip?.has(idOf(h)));
    this.lastPoint = null;
    if (!hit) return null;
    const lp = this.root.worldToLocal(hit.point.clone());
    this.lastPoint = [lp.x, lp.y, lp.z];
    const id = idOf(hit);
    return this.parts.find((p) => p.id === id) ?? null;
  }

  /** Parts being dragged, drawn where they would land. */
  private carried: { group: THREE.Group; mats: THREE.Material[]; faces: THREE.MeshStandardMaterial[] } | null = null;

  /** Draw these parts on their own, so moving them needs no rebuild; carryBy() puts them somewhere. */
  carry(parts: PartInstance[]) {
    this.drop();
    const group = new THREE.Group();
    const line = new THREE.LineBasicMaterial({ color: 0x202020 });
    const faces: THREE.MeshStandardMaterial[] = [];
    const face = (code: number) => {
      const c = this.color(code);
      const m = this.mats[c.trans ? 'trans' : 'opaque'].clone();
      m.color.copy(c.rgb);
      faces.push(m);
      return m;
    };
    for (const p of parts) {
      const g = partGeometry(this.model, p.part);
      const at = new THREE.Group();
      at.matrixAutoUpdate = false;
      at.matrix.fromArray(toMatrix4Elements(p.matrix) as unknown as number[]);
      if (g.main) at.add(new THREE.Mesh(g.main, face(p.color)));
      for (const f of g.fixed) at.add(new THREE.Mesh(f.geometry, face(f.color)));
      if (g.edges) at.add(new THREE.LineSegments(g.edges, line));
      group.add(at);
    }
    this.root.add(group);
    this.carried = { group, mats: [line, ...faces], faces };
  }

  /** Move the carried parts; `clash`: there is no room there. */
  carryBy([x, y, z]: readonly [number, number, number], clash: boolean) {
    if (!this.carried) return;
    this.carried.group.position.set(x, y, z);
    for (const m of this.carried.faces) m.emissive.setHex(clash ? GLOW.clash[1] : 0);
  }

  /** Stop drawing the carried parts. */
  drop() {
    if (!this.carried) return;
    this.root.remove(this.carried.group);
    for (const m of this.carried.mats) m.dispose();
    this.carried = null;
  }

  dispose() {
    this.drop();
    // geometries are cached per model and shared between scenes: only drop GPU-side instance buffers
    for (const set of this.sets) {
      for (const cat of CATS) for (const s of set.meshes[cat] ?? []) s.mesh.dispose();
      set.edges?.geometry.dispose();
    }
    for (const m of [...Object.values(this.mats), ...this.glowMats.values()]) m.dispose();
    this.root.clear();
  }
}
