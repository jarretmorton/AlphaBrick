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

  constructor(model: LoadedModel, parts: PartInstance[]) {
    this.model = model;
    this.parts = parts;
    this.root.rotation.x = Math.PI;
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
    // faded parts blend toward a colour near the background: white in light mode, dark grey in dark mode
    const fadeTo = new THREE.Color(SCENE_COLOURS[currentTheme()].fadeTo);
    const fadeToEdge = new THREE.Color().setHex(SCENE_COLOURS[currentTheme()].fadeTo, THREE.LinearSRGBColorSpace);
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
          if (s.tint != null) tmp.setHex(s.tint);
          else if (sub.fixed != null) tmp.copy(this.colour(sub.fixed).rgb);
          else tmp.copy(natural.rgb);
          if (s.fade) tmp.lerp(fadeTo, s.fade);
          sub.mesh.instanceColor!.setXYZ(i, tmp.r, tmp.g, tmp.b);
          (sub.mesh.userData.ids as Int32Array)[i] = p.id;
        }
        if (set.edges && cat !== 'ghost') {
          set.edgeMatrix!.array.set(el, edgeN * 16);
          // edge colours go straight to the framebuffer: keep them in sRGB
          const e = s.tint != null ? 0x202020 : natural.edge.getHex(THREE.SRGBColorSpace);
          tmp.setHex(e, THREE.LinearSRGBColorSpace);
          if (s.fade) tmp.lerp(fadeToEdge, s.fade * 0.8);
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

  /** The part under a ray, if any. */
  pick(ray: THREE.Raycaster): PartInstance | null {
    const meshes: THREE.Object3D[] = [];
    for (const set of this.sets) for (const cat of ['opaque', 'trans'] as const) for (const s of set.meshes[cat] ?? []) if (s.mesh.visible) meshes.push(s.mesh);
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit || hit.instanceId == null) return null;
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
