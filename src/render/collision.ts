import { ShaderPass } from 'postprocessing';
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  type Data3DTexture,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { lerp, smoothstep } from '../core/physics.ts';
import { random } from '../core/random.ts';
import type { Outcome } from '../core/studio.ts';
import type { Rgb } from './direction.ts';
import { NOISE_GLSL } from './noise.ts';
import { PREMULTIPLIED, SoftLayer } from './soft-layer.ts';

const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;

/** Rays for each pixel of the page: an explosion is sharper than a cloud. */
const RAYS = 0.75;
/** How far the plumes reach past the mean radius. */
const BOUND = 1.55;

/** What an explosion looks like at one moment. Lengths are in units of its radius. */
export interface Burst {
  radius: number;
  /** From an opaque ball of fire, 0, to threads that let the stars through, 1. */
  thin: number;
  cavity: number;
  heat: number;
  density: number;
  /** 0 for a ball, 1 for two lobes along the axis of the orbit. */
  lobes: number;
  inner: Rgb;
  outer: Rgb;
  pole: Rgb;
}

const PALETTE: Partial<Record<Outcome, Pick<Burst, 'inner' | 'outer' | 'pole' | 'lobes'>>> = {
  // Hydrogen from both envelopes, thrown out above and below a dense waist.
  'Stellar merger': {
    lobes: 0.62,
    inner: [0.32, 0.42, 1.25],
    outer: [1.5, 0.2, 0.12],
    pole: [1.5, 0.5, 0.2],
  },
  // Oxygen inside, hydrogen and sulphur outside, as in the Crab.
  'Core collapse': {
    lobes: 0.12,
    inner: [0.07, 0.62, 0.85],
    outer: [1.6, 0.2, 0.06],
    pole: [1.5, 0.42, 0.1],
  },
  // Light elements at the poles stay blue. Gold and platinum around the waist do not.
  Kilonova: {
    lobes: 0.5,
    inner: [0.85, 0.42, 0.1],
    outer: [1.55, 0.62, 0.1],
    pole: [0.07, 0.3, 1.6],
  },
};

export function burst(end: Outcome, age: number): Burst | null {
  const palette = PALETTE[end];
  if (!palette || age <= 0) return null;
  const core = end === 'Core collapse';
  const kilo = end === 'Kilonova';
  return {
    ...palette,
    // Matter slows down as it sweeps up what is around it.
    // It starts from the surface that was there.
    radius: (kilo ? 0.3 : core ? 0.95 : 1.4) + (core ? 1.12 : kilo ? 1.3 : 0.86) * age ** 0.46,
    thin: smoothstep(0.7, 4.2, age),
    cavity: lerp(0, core ? 0.62 : 0.55, smoothstep(0.8, 5, age)),
    heat: 0.2 + (kilo ? 0.86 : 1.02) * Math.exp(-age * 0.95),
    density: smoothstep(0, 0.12, age) * lerp(1, 0.55, smoothstep(3, 9, age)),
  };
}

const ballVertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const ballFragment = /* glsl */ `
${NOISE_GLSL}
uniform float uAge, uFrame, uSeed, uStar;
uniform float uRadius, uThin, uCavity, uHeat, uDensity, uLobes;
uniform vec3 uInner, uOuter, uPole;
varying vec3 vWorld;

/** Light of hot gas, from dull red to blue-white. */
vec3 ember(float t) {
  t = max(t, 0.0);
  vec3 color = mix(vec3(1.0, 0.17, 0.03), vec3(1.0, 0.47, 0.11), smoothstep(0.22, 0.6, t));
  color = mix(color, vec3(1.0, 0.86, 0.62), smoothstep(0.6, 1.05, t));
  color = mix(color, vec3(0.8, 0.9, 1.0), smoothstep(1.05, 1.7, t));
  return color * t * t * (0.5 + 2.4 * t);
}

void main() {
  vec3 ray = normalize(vWorld - cameraPosition);
  vec3 eye = cameraPosition / uRadius;
  vec2 span = hitSphere(eye, ray, ${BOUND});
  float from = max(span.x, 0.0);
  float to = span.y;
  vec2 core = hitSphere(eye, ray, uStar / uRadius);
  if (core.x > 0.0 && core.x < 1e8) to = min(to, core.x);
  if (to <= from) discard;

  float stride = 2.0 * ${BOUND} / float(STEPS);
  float depth = from + stride * fract(dither(gl_FragCoord.xy) + uFrame * 0.61803);
  vec3 light = vec3(0.0);
  float through = 1.0;

  for (int i = 0; i < STEPS && depth < to; i++) {
    vec3 q = eye + ray * depth;
    depth += stride;
    float r = length(q);
    vec3 dir = q / max(r, 0.001);
    float x = r / mix(1.0, 0.62 + 0.62 * pow(abs(dir.y), 2.6), uLobes);
    if (x > 1.5 || x < uCavity - 0.62) continue;

    // The matter expands without mixing, so the noise expands with it.
    vec3 s = q * 3.1 + uSeed;
    float slow = gradientNoise(s * 0.6 + uAge * 0.05);
    float soft = fbm(s + slow * 1.7);
    // Dense fingers overtake the lighter gas in front of them.
    float plume = 0.5 * fbm(dir * 2.7 + uSeed + slow + x * 0.3) + 0.5 * fbm(dir.zxy * 6.3 - uSeed + slow * 1.4);
    float edge = 0.95 + (plume - 0.5) * 1.7 + (soft - 0.5) * 0.45;
    float mass = smoothstep(edge, edge - 0.16, x)
      * smoothstep(uCavity - 0.16, uCavity + 0.14, x + (soft - 0.5) * 0.95);
    if (mass < 0.004) continue;

    float lumps = cells(s * 1.7 + soft * 1.2);
    float web = pow(ridge(fbm(s * 1.55 + slow * 1.4 + 7.0)), 14.0);
    float threads = pow(ridge(fbm(s * vec3(3.3) + soft * 2.0)), 9.0);
    float density = mass * uDensity
      * mix(0.35 + 2.4 * lumps * soft, 0.012 + 2.3 * web + 0.8 * threads * soft, uThin);

    float t = uHeat * (1.42 - 0.85 * x + (soft - 0.5) * 2.1 + (lumps - 0.45) * 0.7);
    float layer = smoothstep(0.4, 1.0, x + (soft - 0.5) * 0.8);
    vec3 line = mix(uInner, uOuter, layer);
    line = mix(line, uPole, uLobes * smoothstep(0.45, 0.95, abs(dir.y)) * 0.8);
    vec3 color = mix(ember(t), line * (0.55 + 1.3 * web) + 0.35 * ember(t), uThin);
    light += through * color * density * stride * mix(8.0, 1.7, uThin);
    through *= exp(-density * mix(11.0, 1.1, uThin) * stride);
    if (through < 0.02) break;
  }
  gl_FragColor = vec4(light, 1.0 - through);
}`;

/** The explosion itself, by ray marching, in its own layer. */
export class Fireball {
  readonly #soft = new SoftLayer(4, RAYS);
  readonly layer = this.#soft.mesh;
  readonly #scene = new Scene();
  readonly #ball: Mesh<SphereGeometry, ShaderMaterial>;
  #frame = 0;
  readonly #u = {
    uAge: { value: 0 },
    uFrame: { value: 0 },
    uSeed: { value: 0 },
    uStar: { value: 0 },
    uRadius: { value: 1 },
    uThin: { value: 0 },
    uCavity: { value: 0 },
    uHeat: { value: 0 },
    uDensity: { value: 0 },
    uLobes: { value: 0 },
    uInner: { value: new Color() },
    uOuter: { value: new Color() },
    uPole: { value: new Color() },
  };

  constructor(noise: Data3DTexture, steps: number) {
    this.#ball = new Mesh(
      new SphereGeometry(BOUND * 1.02, 48, 32),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        vertexShader: ballVertex,
        fragmentShader: ballFragment,
        defines: { STEPS: steps },
        side: BackSide,
        uniforms: { uNoise: { value: noise }, ...this.#u },
      }),
    );
    this.#ball.frustumCulled = false;
    this.#scene.add(this.#ball);
  }

  setSize(width: number, height: number) {
    this.#soft.setSize(width, height);
  }

  update(profile: Burst | null, star: number, seed: number, age: number) {
    this.layer.visible = profile !== null;
    if (!profile) return;
    const u = this.#u;
    this.#ball.scale.setScalar(profile.radius);
    u.uAge.value = age;
    u.uFrame.value = this.#frame++ % 64;
    u.uSeed.value = seed;
    u.uStar.value = star;
    u.uRadius.value = profile.radius;
    u.uThin.value = profile.thin;
    u.uCavity.value = profile.cavity;
    u.uHeat.value = profile.heat;
    u.uDensity.value = profile.density;
    u.uLobes.value = profile.lobes;
    u.uInner.value.setRGB(...profile.inner);
    u.uOuter.value.setRGB(...profile.outer);
    u.uPole.value.setRGB(...profile.pole);
  }

  /** Must run before the main scene is drawn. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera) {
    if (this.layer.visible) this.#soft.render(renderer, this.#scene, camera);
  }

  dispose() {
    this.#ball.geometry.dispose();
    this.#ball.material.dispose();
    this.#soft.dispose();
  }
}

const STREAKS = 2600;

const streakVertex = /* glsl */ `
attribute vec3 aim;
attribute vec3 traits;
uniform float uAge, uReach, uGain, uWidth;
uniform vec3 uHot, uWarm, uCold;
varying vec3 vColor;
varying vec2 vPlace;
float travel(float age) {
  // Drag gives r(t) = v (1 - e^-kt) / k.
  return 0.15 + uReach * traits.x * (1.0 - exp(-0.8 * max(age, 0.0))) / 0.8;
}
void main() {
  float trail = mix(0.05, 0.24, traits.y);
  vec4 tail = viewMatrix * vec4(aim * travel(uAge - trail), 1.0);
  vec4 head = viewMatrix * vec4(aim * travel(uAge), 1.0);
  vec2 along = head.xy / head.z - tail.xy / tail.z;
  along = -along / max(length(along), 1e-5);
  vec4 p = mix(tail, head, position.x);
  float width = -p.z * uWidth * mix(0.7, 2.0, traits.y * traits.y);
  p.xy += (vec2(-along.y, along.x) * position.y + along * (position.x - 0.5)) * width;
  float cooling = uAge * mix(1.5, 0.35, traits.z);
  vec3 color = mix(uHot, uWarm, smoothstep(0.0, 0.8, cooling));
  color = mix(color, uCold, smoothstep(0.7, 2.8, cooling));
  vColor = color * uGain * exp(-cooling * 0.9) * smoothstep(0.02, 0.2, uAge);
  vPlace = position.xy;
  gl_Position = projectionMatrix * p;
}`;

const streakFragment = /* glsl */ `
varying vec3 vColor;
varying vec2 vPlace;
void main() {
  gl_FragColor = vec4(vColor * vPlace.x * vPlace.x * exp(-5.0 * vPlace.y * vPlace.y), 1.0);
}`;

/** Clumps of matter, each with the trail that its speed draws on the picture. */
export class Streaks {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #u = {
    uAge: { value: 0 },
    uReach: { value: 0 },
    uGain: { value: 0 },
    uWidth: { value: 0 },
    uHot: { value: new Color() },
    uWarm: { value: new Color() },
    uCold: { value: new Color() },
  };

  constructor() {
    const next = random(1987); // The last supernova seen by the naked eye.
    const aims = new Float32Array(STREAKS * 3);
    const traits = new Float32Array(STREAKS * 3);
    for (let i = 0; i < STREAKS; i++) {
      const z = next() * 2 - 1;
      const angle = next() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      aims.set([r * Math.cos(angle), z, r * Math.sin(angle)], i * 3);
      traits.set([0.25 + 0.75 * next() ** 0.7, next(), next()], i * 3);
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('aim', new InstancedBufferAttribute(aims, 3));
    geometry.setAttribute('traits', new InstancedBufferAttribute(traits, 3));
    geometry.instanceCount = STREAKS;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        ...additive,
        uniforms: this.#u,
        vertexShader: streakVertex,
        fragmentShader: streakFragment,
        side: DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** `pixel` is the size of one pixel of the page, one unit away. */
  update(end: Outcome, age: number, pixel: number) {
    const u = this.#u;
    const kilo = end === 'Kilonova';
    const core = end === 'Core collapse';
    u.uAge.value = age;
    u.uReach.value = core ? 7.5 : kilo ? 6.4 : 5.6;
    u.uGain.value = core ? 3.4 : kilo ? 3.2 : 2.6;
    u.uWidth.value = pixel;
    u.uHot.value.setRGB(1, 0.94, 0.86);
    u.uWarm.value.setRGB(...((kilo ? [1, 0.72, 0.2] : [1, 0.6, 0.24]) as [number, number, number]));
    u.uCold.value.setRGB(
      ...((kilo ? [1, 0.42, 0.05] : [1, 0.16, 0.04]) as [number, number, number]),
    );
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const waveFragment = /* glsl */ `
${NOISE_GLSL}
uniform float uGain, uSeed;
uniform vec3 uTint, uVeil;
varying vec2 vPlace;
void main() {
  float r = length(vPlace);
  vec2 dir = vPlace / max(r, 0.001);
  float front = 0.9 + 0.07 * (fbm(vec3(dir * 2.6, uSeed)) - 0.5);
  if (r > front + 0.05) discard;
  float edge = exp(-pow((r - front) / 0.011, 2.0));
  float threads = pow(ridge(fbm(vec3(dir * 9.0, r * 2.0 + uSeed))), 6.0);
  float wake = r < front ? pow(r / front, 9.0) * (0.1 + 0.8 * threads) : 0.0;
  // The far side of the ring passes behind the fire.
  float behind = 1.0 - smoothstep(-0.1, 0.1, dot(vPlace, uVeil.xy));
  float aside = abs(vPlace.x * uVeil.y - vPlace.y * uVeil.x);
  float seen = 1.0 - behind * (1.0 - smoothstep(0.75 * uVeil.z, uVeil.z, aside));
  gl_FragColor = vec4(seen * mix(uTint, vec3(1.0), 0.5 * edge) * (edge * (0.4 + threads) + wake) * uGain, 1.0);
}`;

/** What leaves along the plane of the orbit, where most of the spin is. */
export class Wave {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #u = {
    uGain: { value: 0 },
    uSeed: { value: 0 },
    uTint: { value: new Color() },
    uVeil: { value: new Vector3() },
  };

  constructor(noise: Data3DTexture) {
    const geometry = new PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        ...additive,
        side: DoubleSide,
        uniforms: { uNoise: { value: noise }, ...this.#u },
        vertexShader: /* glsl */ `
varying vec2 vPlace;
void main() {
  vPlace = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: waveFragment,
      }),
    );
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }

  /** `fire` is the radius of what hides the far side, seen from the azimuth `yaw`. */
  update(radius: number, gain: number, seed: number, tint: Rgb, yaw = 0, fire = 0) {
    this.mesh.visible = gain > 0.004;
    this.#u.uVeil.value.set(Math.sin(yaw), Math.cos(yaw), fire / radius);
    this.mesh.scale.setScalar(radius);
    this.#u.uGain.value = gain;
    this.#u.uSeed.value = seed;
    this.#u.uTint.value.setRGB(...tint);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const DROPS = 42_000;
/** Moments of the past that the shader knows. */
export const MEMORY = 32;

const sprayVertex = /* glsl */ `
attribute vec4 traits;
/** Each past moment: angle of the pair, reach of both stars, seconds gone since. */
uniform vec4 uPast[${MEMORY}];
uniform float uFlow[${MEMORY}];
uniform float uSize, uFade;
uniform vec3 uHot, uCold;
varying vec3 vLight;
void main() {
  // A drop left its star some time ago, and has moved straight on ever since.
  // Together they draw the spiral of a garden sprinkler.
  float at = position.x * ${MEMORY - 1}.0;
  int i = min(int(at), ${MEMORY - 2});
  vec4 then = mix(uPast[i], uPast[i + 1], fract(at));
  float flow = mix(uFlow[i], uFlow[i + 1], fract(at));
  float side = step(0.5, position.y);
  float lag = then.w;
  float speed = 0.62 + 0.2 * position.z + 0.16 * traits.x;
  float r = mix(then.y, then.z, side) * (0.94 + 0.1 * traits.y) + speed * lag;
  float spread = 0.05 + 0.17 * lag;
  float angle = then.x + side * 3.14159265 - 0.3 * lag / (1.0 + lag) + traits.x * spread / max(r, 0.3);
  vec3 p = vec3(cos(angle) * r, traits.y * spread * 0.75, -sin(angle) * r);
  vec4 view = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  float bright = pow(traits.z, 14.0);
  gl_PointSize = clamp(uSize * (1.0 + 1.1 * bright) / -view.z, 1.0, 5.0);
  vec3 color = mix(uHot, uCold, smoothstep(0.1, 2.4, lag + 0.7 * traits.w));
  vLight = color * flow * uFade * (0.2 + 0.55 * bright) * exp(-0.42 * lag);
}`;

/** Gas that two stars lose through their far sides while they circle each other. */
export class Spray {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  readonly past = Array.from({ length: MEMORY }, () => new Vector4());
  readonly flow = new Float32Array(MEMORY);
  readonly #u = {
    uPast: { value: this.past },
    uFlow: { value: this.flow },
    uSize: { value: 0 },
    uFade: { value: 0 },
    uHot: { value: new Color() },
    uCold: { value: new Color() },
  };

  constructor() {
    const next = random(77);
    const bell = () => next() + next() + next() - 1.5;
    const position = new Float32Array(DROPS * 3);
    const traits = new Float32Array(DROPS * 4);
    for (let i = 0; i < DROPS; i++) {
      position.set([next(), next(), next()], i * 3);
      traits.set([bell(), bell(), next(), next()], i * 4);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('traits', new BufferAttribute(traits, 4));
    this.points = new Points(
      geometry,
      new ShaderMaterial({
        ...additive,
        uniforms: this.#u,
        vertexShader: sprayVertex,
        fragmentShader: /* glsl */ `
varying vec3 vLight;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  gl_FragColor = vec4(vLight * exp(-3.2 * dot(q, q)), 1.0);
}`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  /** `past` and `flow` are filled by the caller. */
  update(fade: number, size: number, hot: Rgb, cold: Rgb) {
    this.points.visible = fade > 0.004;
    this.#u.uFade.value = fade;
    this.#u.uSize.value = size;
    this.#u.uHot.value.setRGB(...hot);
    this.#u.uCold.value.setRGB(...cold);
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/** How far from the centre the arms are drawn. */
const ARMS = 6.4;
/** Seconds of lost gas to remember. */
export const TRAIL = 5.5;

const armsFragment = /* glsl */ `
${NOISE_GLSL}
uniform vec4 uPast[${MEMORY}];
uniform float uFlow[${MEMORY}];
uniform float uTime, uFade;
uniform vec3 uFirst, uSecond, uCold;
varying vec2 vPlace;

/** What one star has lost, at the distance r, in the direction \`angle\`. */
vec3 arm(float r, float angle, float side, vec3 hot) {
  float lag = 0.0, at = 0.0, reach = 0.0, flow = 0.0, source = 0.0;
  // Which moment sent its gas here? The star was not at the same distance then.
  for (int k = 0; k < 3; k++) {
    int i = min(int(at), ${MEMORY - 2});
    vec4 then = mix(uPast[i], uPast[i + 1], at - float(i));
    flow = mix(uFlow[i], uFlow[i + 1], at - float(i));
    reach = mix(then.y, then.z, side);
    source = then.x;
    lag = max(0.0, (r - reach * 0.86) / 0.74);
    at = min(lag / ${TRAIL}, 1.0) * ${MEMORY - 1}.0;
  }
  float off = angle - source - side * 3.14159265 + 0.3 * lag / (1.0 + lag);
  off -= 6.2831853 * floor(off / 6.2831853 + 0.5);
  float wide = 0.26 + 0.46 * lag;
  float across = off * r / wide;
  float gas = exp(-across * across);
  if (gas * flow < 0.004) return vec3(0.0);
  // The noise travels with the gas.
  vec3 p = vec3(off * r * 2.2, (uTime - lag) * 4.2, side * 9.0 + lag * 0.35);
  float soft = fbm(p);
  float threads = pow(ridge(fbm(p * 1.9 + soft * 2.2)), 4.0);
  float body = gas * (0.03 + 1.5 * smoothstep(0.42, 0.78, soft) + 1.1 * threads * soft);
  vec3 color = mix(hot, uCold, smoothstep(0.2, 2.3, lag + soft - 0.5));
  return color * body * flow * smoothstep(0.72 * reach, 0.96 * reach, r) * exp(-0.72 * lag) * (1.0 - smoothstep(4.6, ${ARMS}, r));
}

void main() {
  float r = length(vPlace);
  if (r > ${ARMS}) discard;
  float angle = atan(-vPlace.y, vPlace.x);
  gl_FragColor = vec4((arm(r, angle, 0.0, uFirst) + arm(r, angle, 1.0, uSecond)) * uFade, 1.0);
}`;

/** The same loss as Spray, seen as gas: one arm for each star, wound by their orbit. */
export class Arms {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #u = {
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFirst: { value: new Color() },
    uSecond: { value: new Color() },
    uCold: { value: new Color() },
  };

  constructor(noise: Data3DTexture, { past, flow }: Spray) {
    const geometry = new PlaneGeometry(2 * ARMS, 2 * ARMS);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        ...additive,
        side: DoubleSide,
        uniforms: {
          uNoise: { value: noise },
          uPast: { value: past },
          uFlow: { value: flow },
          ...this.#u,
        },
        vertexShader: /* glsl */ `
varying vec2 vPlace;
void main() {
  vPlace = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: armsFragment,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  update(time: number, fade: number, first: Rgb, second: Rgb, cold: Rgb) {
    this.mesh.visible = fade > 0.004;
    this.#u.uTime.value = time;
    this.#u.uFade.value = fade;
    this.#u.uFirst.value.setRGB(...first);
    this.#u.uSecond.value.setRGB(...second);
    this.#u.uCold.value.setRGB(...cold);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/**
 * Bends the finished picture. An explosion sends one ring through it. Two black
 * holes send waves for as long as they circle each other: twice the frequency of
 * the orbit, two spiral arms, stronger and faster until they merge.
 */
export class ShockLens {
  readonly #centre = new Vector2();
  readonly #point = new Vector3();
  readonly #uniforms = {
    inputBuffer: { value: null },
    uCentre: { value: this.#centre },
    uAspect: { value: 1 },
    uAge: { value: -1 },
    uFlash: { value: 0 },
    uStrain: { value: 0 },
    uPhase: { value: 0 },
  };
  readonly pass = new ShaderPass(
    new ShaderMaterial({
      uniforms: this.#uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
uniform sampler2D inputBuffer;
uniform vec2 uCentre;
uniform float uAge, uAspect, uFlash, uStrain, uPhase;
varying vec2 vUv;
void main() {
  vec2 metric = vec2(uAspect, 1.0);
  vec2 p = (vUv - uCentre) * metric;
  float r = length(p);
  vec2 dir = p / max(0.0001, r);
  float age = max(0.0, uAge);
  float front = r - 0.62 * age;
  float ring = uStrain > 0.0 ? 0.0 : exp(-420.0 * front * front) * smoothstep(0.0, 0.12, age) * exp(-0.9 * age);
  vec2 warp = dir * 0.03 * ring;
  float wave = 2.0 * atan(p.y * 1.7, p.x) + uPhase - 26.0 * r;
  float reach = uStrain * smoothstep(0.1, 0.5, r) / (0.6 + r);
  warp += reach * (dir * cos(wave) + 0.7 * vec2(-dir.y, dir.x) * sin(wave));
  // Glass splits the colours a little.
  vec3 color = vec3(
    texture2D(inputBuffer, vUv - warp * 0.93 / metric).r,
    texture2D(inputBuffer, vUv - warp / metric).g,
    texture2D(inputBuffer, vUv - warp * 1.07 / metric).b);
  color *= 1.0 + 5.0 * reach * cos(wave);
  // The flash, with the cross that the edges of a mirror add to any bright point.
  float halo = exp(-6.0 * r) * 1.2 + exp(-26.0 * r) * 5.0;
  float cross = exp(-300.0 * abs(p.y) - 2.6 * abs(p.x));
  vec2 tilted = mat2(0.5, 0.866, -0.866, 0.5) * p;
  cross += 0.5 * exp(-420.0 * abs(tilted.y) - 6.0 * abs(tilted.x));
  tilted = mat2(0.5, -0.866, 0.866, 0.5) * p;
  cross += 0.5 * exp(-420.0 * abs(tilted.y) - 6.0 * abs(tilted.x));
  color += vec3(0.78, 0.89, 1.0) * (halo + cross * 3.0) * uFlash;
  color += vec3(0.5, 0.72, 1.0) * ring * exp(-1.6 * age) * 0.3;
  gl_FragColor = vec4(color, 1.0);
}`,
    }),
  );

  /** `strain` and `phase` describe the waves of two black holes. */
  update(camera: PerspectiveCamera, age: number, flash: number, strain: number, phase: number) {
    this.pass.enabled = strain > 0.0002 || flash > 0.002 || (age > 0 && age < 4);
    if (!this.pass.enabled) return;
    const c = this.#point.set(0, 0, 0).project(camera);
    this.#centre.set(0.5 + 0.5 * c.x, 0.5 + 0.5 * c.y);
    const u = this.#uniforms;
    u.uAge.value = age;
    u.uFlash.value = flash;
    u.uStrain.value = strain;
    u.uPhase.value = phase;
    u.uAspect.value = camera.aspect;
  }
}
