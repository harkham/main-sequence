import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  type Data3DTexture,
  HalfFloatType,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  type PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { GasProfile } from './direction.ts';
import { NOISE_GLSL } from './noise.ts';

/** Rays for each pixel of the page. Gas is soft, sharp screens need no more. */
const RAYS = 0.5;

const vertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

/**
 * Gas, by ray marching. The same shader draws the birth cloud, a planetary
 * nebula and the remnant of a supernova: only the profile changes.
 */
const fragment = /* glsl */ `
${NOISE_GLSL}
uniform float uTime, uFrame, uSeed, uStar;
uniform float uBound, uRadius, uThickness, uDensity, uShell, uFilaments, uDust, uSorting, uCavity, uScale, uLight;
uniform vec3 uInner, uOuter, uGlow;
varying vec3 vWorld;

void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  vec2 span = hitSphere(cameraPosition, ray, uBound);
  float from = max(span.x, 0.0);
  float to = span.y;
  // The star is opaque, and its shape is known: no need for a depth buffer.
  vec2 star = hitSphere(cameraPosition, ray, uStar);
  if (star.x > 0.0 && star.x < 1e8) to = min(to, star.x);
  if (to <= from) discard;

  // The same stride for every ray: those that only brush the gas end sooner.
  float stride = 2.0 * uBound / float(STEPS);
  float depth = from + stride * fract(dither(gl_FragCoord.xy) + uFrame * 0.61803);
  // How far from the centre the ray passes: 0 at the middle, 1 at the shell.
  vec3 closest = cameraPosition - ray * dot(cameraPosition, ray);
  float aside = smoothstep(0.3, 0.98, length(closest) / max(uRadius, 0.001));

  vec3 light = vec3(0.0);
  float through = 1.0;

  for (int i = 0; i < STEPS && depth < to; i++) {
    vec3 p = cameraPosition + ray * depth;
    depth += stride;
    float r = length(p);
    // Clamped: a rounding error above 1 would send a negative number to pow().
    float reach = min(r / uBound, 1.0);
    // Nothing to see far from a shell, whatever the noise says.
    if (uShell > 0.5 && abs(r - uRadius) > uThickness * 2.9) continue;

    // Ejected gas keeps its shape as it expands, so noise scales with radius.
    vec3 q = p * uScale + uSeed;
    float warp = gradientNoise(q * 0.7 + uTime * 0.02);
    float n = fbm(q + warp * 1.6);

    float shell = (r + (n - 0.5) * uThickness * 3.4 - uRadius) / uThickness;
    float ring = exp(-shell * shell * (shell > 0.0 ? 5.0 : 1.3)) * smoothstep(0.26, 0.66, n);
    float cloud = smoothstep(0.36, 0.74, n + 0.30 * (1.0 - reach) - 0.10) * pow(1.0 - reach, 1.15);
    float open = smoothstep(uCavity * 0.55, uCavity * 1.35 + 0.001, r + (n - 0.5) * uCavity);
    float density = mix(cloud, ring, uShell) * open * uDensity * (1.0 - smoothstep(0.86, 1.0, reach));
    float dusty = uDust * open * uDensity * (1.0 - smoothstep(0.35, 0.85, reach));
    if (density + dusty < 0.004) continue;

    float threads = fbm(q * 1.55 + 4.0);
    density = max(density * (1.0 + uFilaments * (pow(ridge(threads), 11.0) * 7.0 - 0.55)), 0.0);
    // Dust gives no light. It hides what lies behind, and shapes the cloud. Its
    // lanes are wide in a cloud. In a shell they are thin, so one noise is enough.
    float lane = smoothstep(0.50, 0.66, uShell > 0.5 ? threads : fbm(q * 0.85 + 31.0 - warp));
    float dust = lane * dusty;
    lane *= uDust;

    float layer = mix(
      smoothstep(0.05, 0.62, reach + (n - 0.5) * 0.9),
      smoothstep(-0.9, 0.5, shell + (n - 0.5)),
      uShell);
    // Oxygen glows inside, hydrogen outside, and hydrogen is thin face-on.
    layer = mix(layer, aside + (n - 0.5) * 1.1, uSorting);
    vec3 color = mix(uInner, uOuter, clamp(layer, 0.0, 1.0));
    color += uGlow * uLight / (0.35 + r * r);
    light += through * color * density * (1.0 - 0.85 * lane) * stride * 0.34;
    through *= exp(-(density * 0.42 + dust * 1.5) * stride);
    if (through < 0.02) break;
  }
  gl_FragColor = vec4(light, 1.0 - through);
}`;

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

const NUMBERS = [
  'uTime',
  'uFrame',
  'uSeed',
  'uStar',
  'uBound',
  'uRadius',
  'uThickness',
  'uDensity',
  'uShell',
  'uFilaments',
  'uDust',
  'uSorting',
  'uCavity',
  'uScale',
  'uLight',
] as const;
type Numbers = Record<(typeof NUMBERS)[number], { value: number }>;

/** Rendered on its own at a lower resolution, then laid over the scene by `layer`. */
export class Gas {
  readonly layer: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #scene = new Scene();
  readonly #ball: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  readonly #numbers: Numbers;
  readonly #colors = {
    uInner: { value: new Color() },
    uOuter: { value: new Color() },
    uGlow: { value: new Color() },
  };
  #frame = 0;

  constructor(noise: Data3DTexture, steps: number) {
    this.#numbers = Object.fromEntries(NUMBERS.map((name) => [name, { value: 0 }])) as Numbers;
    const premultiplied = {
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    };
    this.#ball = new Mesh(
      new SphereGeometry(1, 48, 32),
      new ShaderMaterial({
        ...premultiplied,
        vertexShader: vertex,
        fragmentShader: fragment,
        defines: { STEPS: steps },
        side: BackSide,
        uniforms: { uNoise: { value: noise }, ...this.#numbers, ...this.#colors },
      }),
    );
    this.#ball.frustumCulled = false;
    this.#scene.add(this.#ball);

    // One triangle that covers the screen.
    const triangle = new BufferGeometry();
    triangle.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    this.layer = new Mesh(
      triangle,
      new ShaderMaterial({
        ...premultiplied,
        vertexShader: layerVertex,
        fragmentShader: layerFragment,
        uniforms: { uImage: { value: this.#target.texture } },
      }),
    );
    this.layer.renderOrder = 4;
    this.layer.frustumCulled = false;
  }

  /** Size of the page, in CSS pixels. */
  setSize(width: number, height: number) {
    this.#target.setSize(
      Math.max(1, Math.round(width * RAYS)),
      Math.max(1, Math.round(height * RAYS)),
    );
  }

  update(profile: GasProfile | null, starRadius: number, seed: number, clock: number) {
    this.layer.visible = profile !== null && profile.density > 0.002;
    if (!profile || !this.layer.visible) return;
    this.#ball.scale.setScalar(profile.bound * 1.02);
    const n = this.#numbers;
    n.uTime.value = clock;
    n.uFrame.value = this.#frame++ % 64;
    n.uSeed.value = seed;
    n.uStar.value = starRadius;
    n.uBound.value = profile.bound;
    n.uRadius.value = profile.radius;
    n.uThickness.value = profile.thickness;
    n.uDensity.value = profile.density;
    n.uShell.value = profile.shell;
    n.uFilaments.value = profile.filaments;
    n.uDust.value = profile.dust;
    n.uSorting.value = profile.sorting;
    n.uCavity.value = profile.cavity;
    n.uScale.value = profile.scale;
    n.uLight.value = profile.light;
    this.#colors.uInner.value.setRGB(...profile.inner);
    this.#colors.uOuter.value.setRGB(...profile.outer);
    this.#colors.uGlow.value.setRGB(...profile.glow);
  }

  /** Must run before the main scene is drawn. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera) {
    if (!this.layer.visible) return;
    const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(this.#target);
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(this.#scene, camera);
    renderer.setClearAlpha(alpha);
    renderer.setRenderTarget(null);
  }

  dispose() {
    this.#ball.geometry.dispose();
    this.#ball.material.dispose();
    this.layer.geometry.dispose();
    this.layer.material.dispose();
    this.#target.dispose();
  }
}
