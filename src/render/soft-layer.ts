import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  HalfFloatType,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/** Rays for each pixel of the page. Gas is soft, sharp screens need no more. */
const RAYS = 0.5;

export const PREMULTIPLIED = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
} as const;

const layerVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
/** Four taps between the texels: enough to average the dither pattern away. */
const layerFragment = /* glsl */ `
uniform sampler2D uImage;
varying vec2 vUv;
void main() {
  vec2 d = 0.75 / vec2(textureSize(uImage, 0));
  gl_FragColor = 0.25 * (texture2D(uImage, vUv + d) + texture2D(uImage, vUv - d)
    + texture2D(uImage, vUv + vec2(d.x, -d.y)) + texture2D(uImage, vUv + vec2(-d.x, d.y)));
}`;

/** One triangle that covers the screen. */
export function screenTriangle() {
  const triangle = new BufferGeometry();
  triangle.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  return triangle;
}

/** A costly scene, drawn on its own at a lower resolution, then laid over the main one. */
export class SoftLayer {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });

  readonly #rays: number;

  constructor(renderOrder: number, rays = RAYS) {
    this.#rays = rays;
    this.mesh = new Mesh(
      screenTriangle(),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        vertexShader: layerVertex,
        fragmentShader: layerFragment,
        uniforms: { uImage: { value: this.#target.texture } },
      }),
    );
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
  }

  /** Size of the page, in CSS pixels. */
  setSize(width: number, height: number) {
    this.#target.setSize(
      Math.max(1, Math.round(width * this.#rays)),
      Math.max(1, Math.round(height * this.#rays)),
    );
  }

  /** Must run before the main scene is drawn. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.#target);
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setClearAlpha(alpha);
    renderer.setRenderTarget(null);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.#target.dispose();
  }
}
