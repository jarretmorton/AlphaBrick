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
import { NO_SUBMODEL_COLOUR, PALETTE, type ColourBy, type EdgeMode } from '../lib/render-settings.ts';
import { currentTheme, SCENE_COLOURS } from '../lib/theme.ts';
import { buildPartGeometry, type PartGeometry } from './partgeom.ts';

export interface InstanceState {
  visible: boolean;
  /** Replace the part's colours with this one (0xRRGGBB, sRGB). */
  tint?: number | null;
  /** 0..1: blend the colour toward white (dims earlier steps). */
  fade?: number;
  /** Draw see-through (removed parts in a diff, context parts). */
  ghost?: boolean;
}

/** How apply() draws: set by the page from the render settings. */
export interface SceneOptions {
  edges: EdgeMode;
  colourBy: ColourBy;
  /** Multiplier on InstanceState.fade. */
  fadeStrength: number;
  /** Colour faded parts blend toward (sRGB hex), near the background. */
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
  /** Fixed colour of this sub-geometry, or null for the instance colour. */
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
  private colourCache = new Map<number, { rgb: THREE.Color; edge: THREE.Color; trans: boolean }>();
  /** Total triangles uploaded (one copy per distinct part). */
  readonly triangles: number;
  opts: SceneOptions = { edges: 'on', colourBy: 'colour', fadeStrength: 1, fadeTo: SCENE_COLOURS[currentTheme()].fadeTo };
  /** Bumped by every apply(), so the view knows when to redraw the ground shadow. */
  version = 0;
  /** Top-level submodel name -> palette colour, in first-seen order (for "colour by submodel"). */
  private submodelColours = new Map<string, number>();

  constructor(model: LoadedModel, parts: PartInstance[]) {
    this.model = model;
    this.parts = parts;
    this.root.rotation.x = Math.PI;
    for (const p of parts) {
      const sub = p.path[1];
      if (sub != null && !this.submodelColours.has(sub)) this.submodelColours.set(sub, PALETTE[this.submodelColours.size % PALETTE.length]);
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

  private colour(code: number) {
    let c = this.colourCache.get(code);
    if (!c) {
      const def = this.model.colours.get(code);
      c = { rgb: new THREE.Color(def.value), edge: new THREE.Color(def.edge), trans: def.alpha != null && def.alpha < 255 };
      this.colourCache.set(code, c);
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
    // faded parts blend toward a colour near the background (white in light mode, dark grey in dark mode)
    const fadeTo = new THREE.Color(o.fadeTo);
    const fadeToEdge = new THREE.Color().setHex(o.fadeTo, THREE.LinearSRGBColorSpace);
    const faceSrgb = new THREE.Color();
    const fade = (f: number | undefined) => Math.min(0.95, (f ?? 0) * o.fadeStrength);
    this.version++;
    for (const set of this.sets) {
      const counts: Record<Category, number> = { opaque: 0, trans: 0, ghost: 0 };
      let edgeN = 0;
      for (const p of set.instances) {
        const s = state(p);
        if (!s.visible) continue;
        const natural = this.colour(p.color);
        const cat: Category = s.ghost ? 'ghost' : natural.trans ? 'trans' : 'opaque';
        const el = toMatrix4Elements(p.matrix);
        const i = counts[cat]++;
        for (const sub of this.meshesFor(set, cat)) {
          sub.mesh.instanceMatrix.array.set(el, i * 16);
          const by = s.tint == null ? this.byColour(p) : null;
          if (s.tint != null) tmp.setHex(s.tint);
          else if (by != null) tmp.setHex(by);
          else if (sub.fixed != null) tmp.copy(this.colour(sub.fixed).rgb);
          else tmp.copy(natural.rgb);
          if (s.fade) tmp.lerp(fadeTo, fade(s.fade));
          sub.mesh.instanceColor!.setXYZ(i, tmp.r, tmp.g, tmp.b);
          (sub.mesh.userData.ids as Int32Array)[i] = p.id;
        }
        if (set.edges && cat !== 'ghost' && o.edges !== 'off') {
          set.edgeMatrix!.array.set(el, edgeN * 16);
          // edge colours go straight to the framebuffer: keep them in sRGB
          const by = s.tint == null ? this.byColour(p) : null;
          const e = s.tint != null || by != null ? 0x202020 : natural.edge.getHex(THREE.SRGBColorSpace);
          tmp.setHex(e, THREE.LinearSRGBColorSpace);
          if (o.edges === 'soft') {
            // soft: most of the way toward the face colour, so lines only hint at the shape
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
  }

  /** Colour for "colour by submodel / step", or null for the part's own colour. */
  private byColour(p: PartInstance): number | null {
    if (this.opts.colourBy === 'step') return PALETTE[p.step % PALETTE.length];
    if (this.opts.colourBy === 'submodel') {
      const sub = p.path[1];
      return sub == null ? NO_SUBMODEL_COLOUR : (this.submodelColours.get(sub) ?? NO_SUBMODEL_COLOUR);
    }
    return null;
  }

  /** Top-level submodels of this scene with their "colour by submodel" colour, in build order. */
  submodelLegend(): { name: string; colour: number }[] {
    return [...this.submodelColours].map(([name, colour]) => ({ name, colour }));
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

  /** The part under a ray, if any. */
  pick(ray: THREE.Raycaster): PartInstance | null {
    // a scene shown since the last frame has not had its transforms updated yet
    this.root.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    for (const set of this.sets) for (const cat of ['opaque', 'trans'] as const) for (const s of set.meshes[cat] ?? []) if (s.mesh.visible) meshes.push(s.mesh);
    const hit = ray.intersectObjects(meshes, false)[0];
    this.lastPoint = null;
    if (!hit || hit.instanceId == null) return null;
    const lp = this.root.worldToLocal(hit.point.clone());
    this.lastPoint = [lp.x, lp.y, lp.z];
    const id = ((hit.object as THREE.InstancedMesh).userData.ids as Int32Array)[hit.instanceId];
    return this.parts.find((p) => p.id === id) ?? null;
  }

  dispose() {
    // geometries are cached per model and shared between scenes: only drop GPU-side instance buffers
    for (const set of this.sets) {
      for (const cat of CATS) for (const s of set.meshes[cat] ?? []) s.mesh.dispose();
      set.edges?.geometry.dispose();
    }
    for (const m of Object.values(this.mats)) m.dispose();
    this.root.clear();
  }
}
