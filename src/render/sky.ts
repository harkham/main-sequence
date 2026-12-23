import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CubeCamera,
  type CubeTexture,
  type Data3DTexture,
  Mesh,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  UnsignedByteType,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';
import { blackbody } from '../core/physics.ts';
import { random } from '../core/random.ts';
import { NOISE_GLSL } from './noise.ts';

const bakeVertex = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const bakeFragment = /* glsl */ `
${NOISE_GLSL}
varying vec3 vDirection;
float hash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
vec3 stars(vec3 d, float scale, float share, float gain) {
  vec3 p = d * scale;
  vec3 id = floor(p);
  float seed = hash(id);
  if (seed > share) return vec3(0.0);
  vec3 offset = vec3(hash(id + 3.1), hash(id + 7.7), hash(id + 11.3)) * 0.6 + 0.2;
  float distance = length(fract(p) - offset);
  float size = mix(0.05, 0.13, hash(id + 5.5));
  vec3 tint = mix(vec3(1.0, 0.72, 0.5), vec3(0.62, 0.76, 1.0), hash(id + 13.0));
  return tint * (1.0 - smoothstep(0.0, size, distance)) * gain * (0.3 + seed / share);
}
void main() {
  vec3 d = normalize(vDirection);
  // The Milky Way: a bright band, cut by lanes of dust.
  vec3 pole = normalize(vec3(0.42, 0.78, -0.46));
  float latitude = dot(d, pole);
  float n = fbm(d * 3.2 + 2.0);
  float across = (latitude + (n - 0.5) * 0.35) * 3.6;
  float band = exp(-across * across);
  float dust = smoothstep(0.42, 0.66, fbm(d * 5.5 + 9.0)) * exp(-49.0 * latitude * latitude);
  vec3 glow = mix(vec3(0.035, 0.045, 0.085), vec3(0.12, 0.085, 0.075), smoothstep(0.35, 0.7, n));
  vec3 color = glow * band * (1.0 - 0.8 * dust) * (0.35 + 1.1 * fbm(d * 11.0));
  color += stars(d, 90.0, 0.10 + 0.25 * band, 0.34) * (1.0 - 0.7 * dust);
  color += stars(d, 48.0, 0.035, 0.8);
  gl_FragColor = vec4(color, 1.0);
}`;

const pointVertex = /* glsl */ `
attribute vec3 tint;
attribute float size;
uniform float uRatio;
varying vec3 vTint;
void main() {
  vTint = tint;
  gl_PointSize = size * uRatio;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const pointFragment = /* glsl */ `
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vTint * pow(max(1.0 - d, 0.0), 2.6), 1.0);
}`;

/** How much the baked sky is dimmed when it is shown. */
export const SKY_GAIN = 0.75;

/**
 * The sky is drawn once into a cube map. The background and the black hole read
 * the same map, so the light that bends around the hole is the light behind it.
 */
export function bakeSky(renderer: WebGLRenderer, noise: Data3DTexture, size: number): CubeTexture {
  const target = new WebGLCubeRenderTarget(size, { type: UnsignedByteType });
  const material = new ShaderMaterial({
    vertexShader: bakeVertex,
    fragmentShader: bakeFragment,
    side: BackSide,
    uniforms: { uNoise: { value: noise } },
  });
  const sphere = new Mesh(new SphereGeometry(10, 32, 16), material);
  const scene = new Scene();
  scene.add(sphere);
  new CubeCamera(0.1, 20, target).update(renderer, scene);
  sphere.geometry.dispose();
  material.dispose();
  return target.texture;
}

/** The brightest stars, as points: they stay sharp at any resolution. */
export class BrightStars {
  readonly points: Points;
  readonly #material: ShaderMaterial;

  constructor(count = 3450) {
    const next = random(42);
    const position = new Float32Array(count * 3);
    const tint = new Float32Array(count * 3);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const z = next() * 2 - 1;
      const angle = next() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      position.set([200 * r * Math.cos(angle), 200 * z, 200 * r * Math.sin(angle)], i * 3);
      // Few stars are bright: a power law, as in the real sky.
      const brightness = next() ** 7;
      const color = blackbody(3000 + 14_000 * next() ** 2, 1);
      tint.set(
        color.map((c) => c * (0.25 + 1.6 * brightness)),
        i * 3,
      );
      size[i] = 1.6 + 3.5 * brightness;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('tint', new BufferAttribute(tint, 3));
    geometry.setAttribute('size', new BufferAttribute(size, 1));
    this.#material = new ShaderMaterial({
      vertexShader: pointVertex,
      fragmentShader: pointFragment,
      uniforms: { uRatio: { value: 1 } },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.points = new Points(geometry, this.#material);
    this.points.renderOrder = -1;
    this.points.frustumCulled = false;
  }

  set pixelRatio(ratio: number) {
    const { uRatio } = this.#material.uniforms;
    if (uRatio) uRatio.value = ratio;
  }

  dispose() {
    this.points.geometry.dispose();
    this.#material.dispose();
  }
}
