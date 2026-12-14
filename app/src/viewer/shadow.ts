/**
 * Soft contact shadow under the model, after three.js's contact-shadow
 * example: the model is rendered from below into a small texture (darker
 * where parts are near the ground), blurred, and shown on a plane under it.
 * It depends only on what is shown, not on the camera, so it is redrawn when
 * the parts change, not while orbiting.
 */
import * as THREE from 'three';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';

const SIZE = 512;
const BLUR = 3.5;

export class ContactShadow {
  readonly group = new THREE.Group();
  private rt = new THREE.WebGLRenderTarget(SIZE, SIZE);
  private rtBlur = new THREE.WebGLRenderTarget(SIZE, SIZE);
  private plane: THREE.Mesh;
  private blurPlane: THREE.Mesh;
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private depth = new THREE.MeshDepthMaterial();
  private hBlur = new THREE.ShaderMaterial({ ...HorizontalBlurShader, uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms), depthTest: false });
  private vBlur = new THREE.ShaderMaterial({ ...VerticalBlurShader, uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms), depthTest: false });

  constructor() {
    this.rt.texture.generateMipmaps = false;
    this.rtBlur.texture.generateMipmaps = false;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2);
    this.plane = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.rt.texture, transparent: true, opacity: 0.75, depthWrite: false }));
    this.plane.renderOrder = -1;
    this.plane.scale.y = -1; // the texture is seen from below
    this.blurPlane = new THREE.Mesh(geo);
    this.blurPlane.visible = false;
    this.group.add(this.plane, this.blurPlane, this.camera);
    this.camera.rotation.x = Math.PI / 2; // look up
    // darker the closer a part is to the ground
    this.depth.depthTest = false;
    this.depth.depthWrite = false;
    this.depth.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = { value: 1.2 };
      shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );',
      )}`;
    };
  }

  /** Place the shadow under these world bounds. */
  fit(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3());
    const w = Math.max(size.x, size.z, 20) * 1.6;
    const height = Math.max(size.y, 20) * 1.1;
    this.group.position.set((box.min.x + box.max.x) / 2, box.min.y - Math.max(0.5, size.y * 0.002), (box.min.z + box.max.z) / 2);
    this.plane.scale.set(w, -1, w);
    this.blurPlane.scale.set(w, 1, w);
    Object.assign(this.camera, { left: -w / 2, right: w / 2, top: w / 2, bottom: -w / 2, near: 0, far: height });
    this.camera.updateProjectionMatrix();
  }

  /** Redraw the shadow texture from the scene's visible meshes. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    // lines carry their own instancing attributes, and see-through ghosts and overlays (the Rotate guide) cast nothing: hide them for this pass
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const ghost = (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).opacity < 0.3;
      if (o.visible && ((o as THREE.LineSegments).isLineSegments || ghost || o === this.plane || o.userData.overlay)) {
        hidden.push(o);
        o.visible = false;
      }
    });
    const bg = scene.background;
    const clear = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    scene.background = null;
    scene.overrideMaterial = this.depth;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = null;
    this.blur(renderer, BLUR);
    this.blur(renderer, BLUR * 0.4);
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    scene.background = bg;
    for (const o of hidden) o.visible = true;
  }

  private blur(renderer: THREE.WebGLRenderer, amount: number) {
    this.blurPlane.visible = true;
    this.blurPlane.material = this.hBlur;
    this.hBlur.uniforms.tDiffuse.value = this.rt.texture;
    this.hBlur.uniforms.h.value = amount / 256;
    renderer.setRenderTarget(this.rtBlur);
    renderer.render(this.blurPlane, this.camera);
    this.blurPlane.material = this.vBlur;
    this.vBlur.uniforms.tDiffuse.value = this.rtBlur.texture;
    this.vBlur.uniforms.v.value = amount / 256;
    renderer.setRenderTarget(this.rt);
    renderer.render(this.blurPlane, this.camera);
    this.blurPlane.visible = false;
  }

  dispose() {
    this.rt.dispose();
    this.rtBlur.dispose();
    this.plane.geometry.dispose();
    (this.plane.material as THREE.Material).dispose();
    this.depth.dispose();
    this.hBlur.dispose();
    this.vBlur.dispose();
  }
}
