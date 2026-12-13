/**
 * Renderer, camera and orbit controls. Renders on demand only (battery on
 * phones). One finger orbits, two fingers pinch-zoom and pan; tap picks a part.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { PartInstance } from '@alphabrick/core';
import { currentTheme, SCENE_COLOURS, THEME_EVENT, type Theme } from '../lib/theme.ts';
import type { ModelScene } from './scene.ts';

export class View3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 100_000);
  readonly scene = new THREE.Scene();
  readonly controls: OrbitControls;
  private model: ModelScene | null = null;
  private frame = 0;
  private ro: ResizeObserver;
  onPick: ((p: PartInstance | null) => void) | null = null;
  /** Called after each rendered frame (used for timing). */
  onFrame: (() => void) | null = null;
  /** Called after the theme changed and the background was updated (the page re-applies part colours). */
  onTheme: ((t: Theme) => void) | null = null;
  private themeListener = (e: Event) => {
    const t = (e as CustomEvent<Theme>).detail;
    this.renderer.setClearColor(SCENE_COLOURS[t].clear);
    this.onTheme?.(t);
    this.requestRender();
  };

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view3d';
    container.append(this.canvas);
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 2 : 2.5));
    this.renderer.setClearColor(SCENE_COLOURS[currentTheme()].clear);
    addEventListener(THEME_EVENT, this.themeListener);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8d8d, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(0.5, 1, 0.8);
    this.camera.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(-1, -0.3, -0.5);
    this.camera.add(fill);
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.addEventListener('change', () => this.requestRender());

    // tap/click (no drag) picks a part
    let down: { x: number; y: number; t: number } | null = null;
    this.canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down || !this.onPick) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 6 && performance.now() - down.t < 500) this.onPick(this.pickAt(e.clientX, e.clientY));
      down = null;
    });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  private resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  setModel(m: ModelScene | null, fit = true) {
    if (this.model) this.scene.remove(this.model.root);
    this.model = m;
    if (m) {
      this.scene.add(m.root);
      if (fit) this.fit();
    }
    this.requestRender();
  }

  /** Frame the given bounds (default: everything visible in the model). */
  fit(box?: THREE.Box3, keepDirection = false) {
    const b = box ?? this.model?.bounds();
    if (!b || b.isEmpty()) return;
    const sphere = b.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius, 10);
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fitH = r / Math.sin(fov / 2);
    const fitW = r / Math.sin(Math.atan(Math.tan(fov / 2) * this.camera.aspect));
    // the bounding sphere overestimates a box-shaped model: pull in a little
    const d = Math.max(fitH, fitW) * 0.85;
    const dir = keepDirection
      ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(1, 0.8, 1.3).normalize();
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, d);
    this.camera.near = Math.max(0.5, d / 200);
    this.camera.far = d * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  pickAt(clientX: number, clientY: number): PartInstance | null {
    if (!this.model) return null;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    return this.model.pick(ray);
  }

  requestRender() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
      this.onFrame?.();
    });
  }

  /** Render now (synchronously); used to measure time to first frame. */
  renderNow() {
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    removeEventListener(THEME_EVENT, this.themeListener);
    this.ro.disconnect();
    this.controls.dispose();
    this.model?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
