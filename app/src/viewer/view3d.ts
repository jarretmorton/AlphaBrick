/**
 * Renderer, camera and orbit controls. Renders on demand only (battery on
 * phones). One finger orbits, two fingers pinch-zoom and pan; tap picks a part.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { PartInstance } from '@alphabrick/core';
import { backgroundFor, DEFAULT_RENDER, LIGHTING, orthoHalfHeight, perspectiveDistance, pixelRatioFor, type RenderSettings } from '../lib/render-settings.ts';
import { currentTheme, THEME_EVENT, type Theme } from '../lib/theme.ts';
import type { ModelScene } from './scene.ts';
import { ContactShadow } from './shadow.ts';

const FOV = 35;

export class View3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  private persp = new THREE.PerspectiveCamera(FOV, 1, 1, 100_000);
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100_000);
  /** The active camera (perspective or orthographic, from the render settings). */
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  /** Orthographic frustum half-height at zoom 1. */
  private orthoHalf = 100;
  private aspect = 1;
  private size = { w: 1, h: 1 };
  /** Pixels covered on the right (the settings panel on desktop): the model is centred in the rest. */
  private insetRight = 0;
  private settings: RenderSettings = { ...DEFAULT_RENDER };
  private coarse = false;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8d8d8d, LIGHTING.studio.hemi);
  private key = new THREE.DirectionalLight(0xffffff, LIGHTING.studio.key);
  private fill = new THREE.DirectionalLight(0xffffff, LIGHTING.studio.fill);
  private gradient: THREE.CanvasTexture | null = null;
  private shadow: ContactShadow | null = null;
  /** ModelScene.version the shadow was drawn for (-1: redraw). */
  private shadowVersion = -1;
  readonly scene = new THREE.Scene();
  readonly controls: OrbitControls;
  private model: ModelScene | null = null;
  private frame = 0;
  private ro: ResizeObserver;
  onPick: ((p: PartInstance | null) => void) | null = null;
  /** Called after each rendered frame (used for timing). */
  onFrame: (() => void) | null = null;
  /** Called after the theme changed and the background was updated (the page re-applies part colors). */
  onTheme: ((t: Theme) => void) | null = null;
  private themeListener = (e: Event) => {
    const t = (e as CustomEvent<Theme>).detail;
    this.applyBackground(t);
    this.onTheme?.(t);
    this.requestRender();
  };

  private pulseTimer: ReturnType<typeof setTimeout> | undefined;
  /** The device asks for less motion: the glow stays on instead of pulsing. */
  private stillness = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view3d';
    container.append(this.canvas);
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pixelRatioFor('auto', devicePixelRatio, this.coarse));
    this.applyBackground(currentTheme());
    addEventListener(THEME_EVENT, this.themeListener);
    this.scene.add(this.hemi);
    // key and fill lights ride on the camera, so the model is lit from the viewer's side
    this.key.position.set(0.5, 1, 0.8);
    this.fill.position.set(-1, -0.3, -0.5);
    this.camera.add(this.key, this.fill);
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
    this.aspect = w / h;
    this.size = { w, h };
    this.persp.aspect = this.aspect;
    this.applyViewOffset();
    this.updateOrtho();
    this.requestRender();
  }

  /** Keep the model centred in the part of the view the right-hand panel leaves free. */
  setInsetRight(px: number) {
    this.insetRight = Math.max(0, px);
    this.applyViewOffset();
    this.updateOrtho();
    this.requestRender();
  }

  private applyViewOffset() {
    const { w, h } = this.size;
    for (const cam of [this.persp, this.ortho]) {
      if (this.insetRight > 0 && this.insetRight < w) cam.setViewOffset(w, h, this.insetRight / 2, 0, w, h);
      else cam.clearViewOffset();
    }
    this.persp.updateProjectionMatrix();
  }

  private updateOrtho() {
    const hh = this.orthoHalf;
    Object.assign(this.ortho, { left: -hh * this.aspect, right: hh * this.aspect, top: hh, bottom: -hh });
    this.ortho.updateProjectionMatrix();
  }

  /** Apply render settings that belong to the view (the page passes the rest to its scenes). */
  applyRender(s: RenderSettings) {
    const prev = this.settings;
    this.settings = { ...s };
    const l = LIGHTING[s.lighting];
    this.hemi.intensity = l.hemi;
    this.key.intensity = l.key;
    this.fill.intensity = l.fill;
    this.applyBackground(currentTheme());
    if (s.quality !== prev.quality) {
      this.renderer.setPixelRatio(pixelRatioFor(s.quality, devicePixelRatio, this.coarse));
      this.resize();
    }
    if (s.camera !== (this.camera === this.ortho ? 'ortho' : 'perspective')) this.switchCamera(s.camera);
    if (s.shadow && !this.shadow) {
      this.shadow = new ContactShadow();
      this.scene.add(this.shadow.group);
      this.shadowVersion = -1;
    } else if (!s.shadow && this.shadow) {
      this.scene.remove(this.shadow.group);
      this.shadow.dispose();
      this.shadow = null;
    }
    this.requestRender();
  }

  private applyBackground(theme: Theme) {
    const bg = backgroundFor(this.settings.background, theme);
    this.gradient?.dispose();
    this.gradient = null;
    if (bg.gradient) {
      const c = document.createElement('canvas');
      c.width = 2;
      c.height = 256;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createLinearGradient(0, 0, 0, 256);
        const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
        grad.addColorStop(0, css(bg.gradient[0]));
        grad.addColorStop(1, css(bg.gradient[1]));
        g.fillStyle = grad;
        g.fillRect(0, 0, 2, 256);
        this.gradient = new THREE.CanvasTexture(c);
        this.gradient.colorSpace = THREE.SRGBColorSpace;
      }
    }
    this.scene.background = this.gradient;
    this.renderer.setClearColor(bg.clear);
  }

  /** Switch camera type, keeping the view: same direction, target and apparent size. */
  private switchCamera(mode: 'perspective' | 'ortho') {
    const from = this.camera;
    const target = this.controls?.target ?? new THREE.Vector3();
    const offset = from.position.clone().sub(target);
    const dist = offset.length() || 1;
    if (mode === 'ortho') {
      this.orthoHalf = orthoHalfHeight(dist, FOV) / (from as THREE.PerspectiveCamera).zoom;
      this.ortho.zoom = 1;
      this.ortho.near = -dist * 20; // nothing clipped in front of the camera when zoomed in
      this.ortho.far = dist * 20;
      this.ortho.position.copy(from.position);
      this.ortho.quaternion.copy(from.quaternion);
      this.updateOrtho();
      this.camera = this.ortho;
    } else {
      const half = this.orthoHalf / this.ortho.zoom;
      const d = perspectiveDistance(half, FOV);
      this.persp.position.copy(target).addScaledVector(offset.normalize(), d);
      this.persp.quaternion.copy(from.quaternion);
      this.persp.near = Math.max(0.5, d / 200);
      this.persp.far = d * 20;
      this.persp.zoom = 1;
      this.persp.updateProjectionMatrix();
      this.camera = this.persp;
    }
    from.remove(this.key, this.fill);
    this.scene.remove(from);
    this.camera.add(this.key, this.fill);
    this.scene.add(this.camera);
    if (this.controls) {
      this.controls.object = this.camera;
      this.controls.update();
    }
  }

  setModel(m: ModelScene | null, fit = true) {
    if (this.model) this.scene.remove(this.model.root);
    this.model = m;
    this.shadowVersion = -1;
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
    const fov = THREE.MathUtils.degToRad(FOV);
    const fitH = r / Math.sin(fov / 2);
    const fitW = r / Math.sin(Math.atan(Math.tan(fov / 2) * this.aspect));
    // the bounding sphere overestimates a box-shaped model: pull in a little
    const d = Math.max(fitH, fitW) * 0.85;
    const dir = keepDirection
      ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(1, 0.8, 1.3).normalize();
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, d);
    if (this.camera === this.ortho) {
      this.orthoHalf = orthoHalfHeight(d, FOV);
      this.ortho.zoom = 1;
      this.ortho.near = -d * 20;
      this.ortho.far = d * 20;
      this.updateOrtho();
    } else {
      this.persp.zoom = 1;
      this.persp.near = Math.max(0.5, d / 200);
      this.persp.far = d * 20;
      this.persp.updateProjectionMatrix();
    }
    this.controls.update();
    this.requestRender();
  }

  /** Bring a point (LDraw coordinates) into view by showing the whole model, only if it is out of view now. */
  reveal([x, y, z]: readonly [number, number, number]) {
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3(x, -y, -z).project(this.camera);
    if (Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.9 || Math.abs(p.z) > 1) this.fit(undefined, true);
  }

  /** Unit direction from the orbit target toward the camera, in model (LDraw) coordinates. */
  viewDirection(): [number, number, number] {
    const d = this.camera.position.clone().sub(this.controls.target).normalize();
    // ModelScene.root is turned half a turn about x: LDraw (x, y, z) shows as (x, -y, -z)
    return [d.x, -d.y, -d.z];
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
      this.draw();
    });
  }

  /** Render now (synchronously); used to measure time to first frame. */
  renderNow() {
    this.draw();
  }

  private draw() {
    if (this.shadow && this.model && this.model.version !== this.shadowVersion) {
      this.shadow.fit(this.model.bounds());
      this.shadow.update(this.renderer, this.scene);
      this.shadowVersion = this.model.version;
    }
    clearTimeout(this.pulseTimer);
    // clashing parts pulse: about 20 frames a second is enough, and saves the battery
    if (this.model?.pulseAt(performance.now(), this.stillness?.matches)) this.pulseTimer = setTimeout(() => this.requestRender(), 50);
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    clearTimeout(this.pulseTimer);
    removeEventListener(THEME_EVENT, this.themeListener);
    this.shadow?.dispose();
    this.gradient?.dispose();
    this.ro.disconnect();
    this.controls.dispose();
    this.model?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
