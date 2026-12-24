import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  type Data3DTexture,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Matrix4,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { random } from '../core/random.ts';
import type { Rgb } from './direction.ts';
import { armAngle, CORE, DISC, PITCH } from './journey.ts';
import { NOISE_GLSL } from './noise.ts';
import { PREMULTIPLIED, SoftLayer, screenTriangle } from './soft-layer.ts';

const LIGHT = { transparent: true, depthWrite: false, blending: AdditiveBlending } as const;
const TAU = Math.PI * 2;

/** A round star, on a point that shrinks with distance but never flickers. */
const dustVertex = /* glsl */ `
attribute vec3 tint;
attribute float size;
uniform float uRatio, uFocal;
varying vec3 vTint;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  float depth = max(-view.z, 0.01);
  float pixels = size * uFocal / depth;
  float drawn = clamp(pixels, 1.5, 7.0);
  // A star smaller than a pixel gets dimmer instead of smaller.
  vTint = tint * min(1.0, pow(pixels / drawn, 1.15) + 0.035) * smoothstep(0.5, 6.0, depth);
  gl_PointSize = drawn * uRatio;
  gl_Position = projectionMatrix * view;
}`;
const dustFragment = /* glsl */ `
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vTint * pow(max(1.0 - d, 0.0), 1.7), 1.0);
}`;

/** The repositories: each lights up on its date, with the spikes of a telescope. */
const beaconVertex = /* glsl */ `
attribute vec3 tint;
attribute float birth;
attribute float size;
uniform float uTime, uRatio, uFocal, uPixels, uGain;
varying vec3 vTint;
varying float vSpikes;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  float depth = max(-view.z, 0.01);
  float age = uTime - birth;
  float lit = smoothstep(-0.2, 0.25, age);
  float burst = lit * exp(-max(age, 0.0) * 1.5);
  float pixels = clamp(size * uFocal / depth, uPixels, uPixels * 3.2) * (1.0 + 0.45 * max(uGain - 1.0, 0.0));
  vTint = tint * (0.07 + lit * uGain + 2.4 * burst) * smoothstep(12.0, 38.0, depth);
  vSpikes = lit;
  gl_PointSize = pixels * (1.0 + 0.9 * burst) * uRatio;
  gl_Position = projectionMatrix * view;
}`;
const beaconFragment = /* glsl */ `
varying vec3 vTint;
varying float vSpikes;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  float edge = max(1.0 - d, 0.0);
  float core = exp(-d * d * 260.0);
  float halo = 0.10 * exp(-d * 5.5);
  vec2 q = abs(p);
  float spikes = exp(-q.y * 55.0) * exp(-q.x * 4.6) + exp(-q.x * 55.0) * exp(-q.y * 4.6);
  vec3 color = vTint * (halo + 0.5 * spikes * vSpikes) + (vTint * 0.5 + 0.5 * length(vTint)) * core * 3.0;
  gl_FragColor = vec4(color * edge, 1.0);
}`;

/** Stars in a box that follows the camera, drawn out by its speed. */
const streakVertex = /* glsl */ `
attribute float end;
attribute vec3 tint;
uniform vec3 uWorld, uLocal, uTrail;
uniform float uBox, uSpeed;
varying vec3 vTint;
void main() {
  vec3 beside = mod(position * uBox - uWorld, uBox) - 0.5 * uBox;
  float far = length(beside) / (0.5 * uBox);
  vec4 view = viewMatrix * vec4(uLocal + beside + uTrail * end, 1.0);
  vTint = tint * (1.0 - end) * uSpeed * (1.0 - smoothstep(0.6, 1.0, far)) * smoothstep(0.02, 0.16, far);
  gl_Position = projectionMatrix * view;
}`;
const streakFragment = /* glsl */ `
varying vec3 vTint;
void main() { gl_FragColor = vec4(vTint, 1.0); }`;

/** Wisps of gas along the route. They give the flights something to go through. */
const wispVertex = /* glsl */ `
attribute vec3 centre;
attribute vec3 tint;
attribute float size;
attribute float seed;
varying vec2 vUv;
varying vec3 vTint;
varying float vSeed;
void main() {
  vec4 view = modelViewMatrix * vec4(centre, 1.0);
  float depth = -view.z;
  vUv = position.xy;
  vSeed = seed;
  // Gone before its flat shape could cross the lens, and too far to matter.
  vTint = tint * smoothstep(size * 0.25, size * 1.3, depth) * (1.0 - smoothstep(130.0, 300.0, depth));
  view.xy += position.xy * size;
  gl_Position = vTint == vec3(0.0) ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
}`;
const wispFragment = /* glsl */ `
${NOISE_GLSL}
varying vec2 vUv;
varying vec3 vTint;
varying float vSeed;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float warp = gradientNoise(vec3(vUv * 1.1, vSeed));
  float n = fbm(vec3(vUv * 1.7 + warp, vSeed + 3.0));
  float threads = pow(ridge(fbm(vec3(vUv * 2.6 + warp * 1.4, vSeed))), 7.0);
  float body = smoothstep(0.42, 0.78, n + 0.22 * (1.0 - r)) * (1.0 - r) * (1.0 - r);
  gl_FragColor = vec4(vTint * body * (0.35 + 1.5 * threads), 1.0);
}`;

/** The order the repositories were created in, as a path of light. */
const trailVertex = /* glsl */ `
attribute float along;
uniform float uReveal, uRatio, uClock;
varying float vLight;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  float pulse = exp(-90.0 * pow(fract(along - uClock * 0.11 + 0.5) - 0.5, 2.0));
  vLight = smoothstep(uReveal, uReveal - 0.02, along) * (0.26 + 1.5 * pulse);
  gl_PointSize = (1.7 + 1.3 * pulse) * uRatio;
}`;
const trailFragment = /* glsl */ `
varying float vLight;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vec3(0.62, 0.8, 1.0) * vLight * max(1.0 - d, 0.0), 1.0);
}`;

const discVertex = /* glsl */ `
uniform mat4 uUnproject;
varying vec3 vRay;
void main() {
  vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
  vRay = far.xyz / far.w;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** The gas and the unresolved stars of the disc, by ray marching through a slab. */
const discFragment = /* glsl */ `
${NOISE_GLSL}
#define STEPS 30
uniform vec3 uEye, uCentral, uInner, uOuter;
uniform float uGain, uTurn, uFrame, uSeed;
varying vec3 vRay;
void main() {
  vec3 ray = normalize(vRay);
  const float H = 46.0;
  float slope = abs(ray.y) < 1e-4 ? 1e-4 : ray.y;
  float a = (-H - uEye.y) / slope;
  float b = (H - uEye.y) / slope;
  vec2 disc = hitSphere(uEye, ray, ${DISC * 1.12});
  float from = max(max(min(a, b), disc.x), 0.0);
  float to = min(max(a, b), disc.y);
  if (to <= from) discard;
  float stride = (to - from) / float(STEPS);
  float depth = from + stride * fract(dither(gl_FragCoord.xy) + uFrame * 0.61803);
  vec3 light = vec3(0.0);
  float through = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = uEye + ray * depth;
    depth += stride;
    float r = length(p.xz);
    float reach = r / ${DISC}.0;
    float n = fbm(p * vec3(0.012, 0.02, 0.012) + uSeed);
    float angle = atan(p.z, p.x) - uTurn - log(max(r, 8.0) / ${CORE}.0) / ${PITCH};
    angle += (n - 0.5) * 0.9;
    float wave = 0.5 + 0.5 * cos(2.0 * angle);
    float arm = pow(wave, 5.0) + 0.22 * pow(0.5 + 0.5 * cos(4.0 * angle + 1.9), 4.0);
    float detail = fbm(p * vec3(0.05, 0.07, 0.05) + n * 2.0);
    float fine = ridge(fbm(p * vec3(0.034, 0.05, 0.034) + detail * 1.1));
    float sheet = exp(-abs(p.y) / (4.0 + 7.0 * n));
    float envelope = exp(-reach * 2.1) * (1.0 - smoothstep(0.72, 1.08, reach + (n - 0.5) * 0.3));
    float bulge = exp(-length(p * vec3(1.0, 1.7, 1.0)) / 26.0);
    float gas = sheet * envelope * (0.05 + arm * smoothstep(0.34, 0.7, detail) * (0.45 + 2.6 * pow(fine, 6.0)));
    // Dark lanes run along the inner edge of the arms.
    float lane = pow(0.5 + 0.5 * cos(2.0 * angle + 1.05), 5.0) * smoothstep(0.42, 0.62, detail)
      * exp(-abs(p.y) / 6.0) * envelope * smoothstep(0.06, 0.2, reach);
    vec3 color = mix(uInner, uOuter, smoothstep(0.12, 0.72, reach + (n - 0.5) * 0.35));
    // Nurseries of young stars, where hydrogen glows.
    float nursery = smoothstep(0.62, 0.78, detail) * arm;
    color = mix(color, vec3(1.0, 0.16, 0.24), 0.55 * nursery);
    vec3 glow = color * gas * 0.10 + uCentral * (bulge * 0.085 + sheet * exp(-reach * 9.0) * 0.012);
    light += through * glow * stride;
    through *= exp(-(gas * 0.012 + lane * 0.2) * stride);
  }
  gl_FragColor = vec4(light * uGain, (1.0 - through) * uGain);
}`;

const mixed = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export interface Beacon {
  position: Vector3;
  tint: Rgb;
  birth: number;
  size: number;
}

export interface GalaxyPlan {
  seed: number;
  /** Rotation of the arms. */
  turn: number;
  /** Colours of the two main languages: the galaxy is made of them. */
  inner: Rgb;
  outer: Rgb;
  beacons: Beacon[];
  /** The stars the camera visits, in order. */
  route: Vector3[];
}

const BOX = 120;
const STREAKS = 3200;

/** Everything outside the star in the foreground. */
export class Galaxy {
  /** Moves so that the star in the foreground stays at the origin. */
  readonly group = new Group();
  readonly streaks: LineSegments<BufferGeometry, ShaderMaterial>;
  readonly #soft = new SoftLayer(1);
  readonly glow = this.#soft.mesh;
  readonly #discScene = new Scene();
  readonly #disc: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #screen = { uRatio: { value: 1 }, uFocal: { value: 1000 } };
  readonly #beacon = { uTime: { value: 0 }, uPixels: { value: 60 }, uGain: { value: 1 } };
  readonly #trail = { uReveal: { value: 0 }, uClock: { value: 0 } };
  readonly #streak = {
    uWorld: { value: new Vector3() },
    uLocal: { value: new Vector3() },
    uTrail: { value: new Vector3() },
    uBox: { value: BOX },
    uSpeed: { value: 0 },
  };
  readonly #volume = {
    uUnproject: { value: new Matrix4() },
    uEye: { value: new Vector3() },
    uCentral: { value: new Color(1, 0.62, 0.32) },
    uInner: { value: new Color() },
    uOuter: { value: new Color() },
    uGain: { value: 0 },
    uTurn: { value: 0 },
    uFrame: { value: 0 },
    uSeed: { value: 0 },
  };
  readonly #parts: { geometry: BufferGeometry; material: ShaderMaterial }[];

  constructor(noise: Data3DTexture, plan: GalaxyPlan, count: number) {
    const next = random(plan.seed);
    // Real arms are blue with young stars. The languages only lean on that colour.
    const young: Rgb = [0.1, 0.32, 1];
    this.#volume.uInner.value.setRGB(...mixed(plan.inner, [0.42, 0.55, 1], 0.6));
    this.#volume.uOuter.value.setRGB(...mixed(plan.outer, young, 0.8));
    this.#volume.uTurn.value = plan.turn;
    this.#volume.uSeed.value = (plan.seed % 700) / 10;

    const dust = new Points(
      dustGeometry(plan, count, next),
      new ShaderMaterial({
        ...LIGHT,
        vertexShader: dustVertex,
        fragmentShader: dustFragment,
        uniforms: this.#screen,
      }),
    );
    dust.renderOrder = 2;
    const beacons = new Points(
      beaconGeometry(plan.beacons),
      new ShaderMaterial({
        ...LIGHT,
        vertexShader: beaconVertex,
        fragmentShader: beaconFragment,
        uniforms: { ...this.#screen, ...this.#beacon },
      }),
    );
    beacons.renderOrder = 6;
    const wisps = new Mesh(
      wispGeometry(plan, next),
      new ShaderMaterial({
        ...LIGHT,
        depthTest: false,
        vertexShader: wispVertex,
        fragmentShader: wispFragment,
        uniforms: { uNoise: { value: noise } },
      }),
    );
    wisps.renderOrder = 1;
    const trail = new Points(
      trailGeometry(plan.route),
      new ShaderMaterial({
        ...LIGHT,
        vertexShader: trailVertex,
        fragmentShader: trailFragment,
        uniforms: { uRatio: this.#screen.uRatio, ...this.#trail },
      }),
    );
    trail.renderOrder = 5;
    this.group.add(dust, beacons, wisps, trail);

    this.streaks = new LineSegments(
      streakGeometry(next),
      new ShaderMaterial({
        ...LIGHT,
        vertexShader: streakVertex,
        fragmentShader: streakFragment,
        uniforms: this.#streak,
      }),
    );

    this.#disc = new Mesh(
      screenTriangle(),
      new ShaderMaterial({
        ...PREMULTIPLIED,
        vertexShader: discVertex,
        fragmentShader: discFragment,
        uniforms: { uNoise: { value: noise }, ...this.#volume },
      }),
    );
    this.#discScene.add(this.#disc);
    this.#parts = [dust, beacons, wisps, trail, this.streaks, this.#disc];
    for (const part of [dust, beacons, wisps, trail, this.streaks, this.#disc])
      part.frustumCulled = false;
  }

  /** Size of the page, and of what is drawn, in CSS pixels. */
  setSize(width: number, height: number, quality: number, ratio: number) {
    this.#soft.setSize(width * quality, height * quality);
    this.#screen.uRatio.value = ratio;
    this.#beacon.uPixels.value = Math.min(width, height) < 600 ? 46 : 64;
  }

  /**
   * `eye` is the camera in the galaxy, and `velocity` how far it goes in a second.
   * `complete` goes from 0 to 1 in the last shot.
   */
  update(options: {
    time: number;
    clock: number;
    origin: Vector3;
    eye: Vector3;
    velocity: Vector3;
    camera: PerspectiveCamera;
    focal: number;
    wide: number;
    lensed: boolean;
    complete: number;
  }) {
    const { time, clock, origin, eye, velocity, camera, focal, wide, complete } = options;
    // The lens replaces the sky behind it. Drawing additive dust afterwards
    // would leave distant stars shining straight through the shadow.
    this.group.renderOrder = options.lensed ? -1 : 0;
    this.streaks.renderOrder = options.lensed ? -1 : 7;
    this.group.position.copy(origin).negate();
    this.#screen.uFocal.value = focal;
    this.#beacon.uTime.value = time;
    this.#beacon.uGain.value = 0.55 + 1.5 * complete;
    this.#trail.uReveal.value = complete * 1.03;
    this.#trail.uClock.value = clock;

    const speed = velocity.length();
    const s = this.#streak;
    this.streaks.visible = speed > 6;
    s.uSpeed.value = Math.min(1, speed / 55) * (1 - 0.75 * wide);
    s.uWorld.value.copy(eye);
    s.uLocal.value.copy(camera.position);
    // What the shutter of a film camera would catch, up to a limit.
    s.uTrail.value.copy(velocity).multiplyScalar(-Math.min(0.055, 13 / Math.max(speed, 1)));

    this.glow.visible = wide > 0.005;
    const v = this.#volume;
    v.uGain.value = wide;
    v.uEye.value.copy(eye);
    v.uFrame.value = (v.uFrame.value + 1) % 64;
    v.uUnproject.value.extractRotation(camera.matrixWorld).multiply(camera.projectionMatrixInverse);
  }

  /** Must run before the main scene is drawn. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera) {
    if (this.glow.visible) this.#soft.render(renderer, this.#discScene, camera);
  }

  dispose() {
    for (const { geometry, material } of this.#parts) {
      geometry.dispose();
      material.dispose();
    }
    this.#soft.dispose();
  }
}

/** Fills one attribute after the other, with a name for each. */
function geometryOf(attributes: Record<string, [data: Float32Array, size: number]>) {
  const geometry = new BufferGeometry();
  for (const [name, [data, size]] of Object.entries(attributes))
    geometry.setAttribute(name, new BufferAttribute(data, size));
  return geometry;
}

function dustGeometry({ turn, inner, outer }: GalaxyPlan, count: number, next: () => number) {
  const position = new Float32Array(count * 3);
  const tint = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const old: Rgb = [1, 0.66, 0.38];
  const white: Rgb = [0.8, 0.88, 1];
  for (let i = 0; i < count; i++) {
    const bulge = i % 9 === 0;
    const r = bulge ? 58 * next() ** 1.8 : 26 + (DISC - 10) * next() ** 1.25;
    const spread = (next() + next() + next() - 1.5) * (i % 4 === 0 ? 3 : 0.8);
    const angle = bulge ? next() * TAU : armAngle(r) + (i % 2) * Math.PI + spread + turn;
    const thickness = bulge ? 30 * (1 - r / 70) : 11 + 9 * next();
    const y = (next() + next() + next() - 1.5) * thickness;
    position.set([r * Math.cos(angle), y, r * Math.sin(angle)], i * 3);
    const arm = mixed(mixed(inner, outer, Math.min(1, r / DISC + next() * 0.3)), white, 0.62);
    const color = mixed(old, arm, bulge ? 0.1 : Math.min(1, r / 170));
    const light = 0.3 + 1.5 * next() ** 6;
    tint.set(
      color.map((c) => c * light),
      i * 3,
    );
    size[i] = 0.12 + 0.34 * next() ** 7;
  }
  return geometryOf({ position: [position, 3], tint: [tint, 3], size: [size, 1] });
}

function beaconGeometry(beacons: Beacon[]) {
  return geometryOf({
    position: [new Float32Array(beacons.flatMap(({ position }) => position.toArray())), 3],
    tint: [new Float32Array(beacons.flatMap(({ tint }) => [...tint])), 3],
    birth: [new Float32Array(beacons.map(({ birth }) => birth)), 1],
    size: [new Float32Array(beacons.map(({ size }) => size)), 1],
  });
}

function wispGeometry({ route, inner, outer, beacons }: GalaxyPlan, next: () => number) {
  const quad = new PlaneGeometry(2, 2);
  const geometry = new InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  const centre: number[] = [];
  const tint: number[] = [];
  const size: number[] = [];
  const seed: number[] = [];
  const colours: Rgb[] = [inner, outer, [0.5, 0.05, 0.09], [0.05, 0.2, 0.5], [0.3, 0.08, 0.5]];
  for (const [i, to] of route.entries()) {
    const from = route[i - 1] ?? to.clone().multiplyScalar(0.4);
    for (let n = 0; n < 9; n++) {
      const angle = next() * TAU;
      const away = 24 + 34 * next();
      const at = from.clone().lerp(to, 0.2 + (n / 9) * 0.8);
      at.x += Math.cos(angle) * away;
      at.y += Math.sin(angle) * away * 0.7;
      at.z += (next() - 0.5) * away * 2;
      centre.push(...at.toArray());
      const colour = colours[Math.floor(next() * colours.length)] ?? outer;
      tint.push(...mixed(colour, beacons[i]?.tint ?? inner, 0.25).map((c) => c * 0.62));
      size.push(22 + 26 * next());
      seed.push(next() * 50);
    }
  }
  geometry.instanceCount = size.length;
  const add = (name: string, data: number[], length: number) =>
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(data), length));
  add('centre', centre, 3);
  add('tint', tint, 3);
  add('size', size, 1);
  add('seed', seed, 1);
  return geometry;
}

function trailGeometry(route: Vector3[]) {
  const position: number[] = [];
  const along: number[] = [];
  const legs = route.length - 1;
  const POINTS = 190;
  const point = new Vector3();
  for (let i = 0; i < legs; i++) {
    const from = route[i];
    const to = route[i + 1];
    if (!from || !to) continue;
    for (let n = 0; n < POINTS; n++) {
      const t = n / POINTS;
      point.lerpVectors(from, to, t);
      // Follow the arm instead of cutting across it.
      const radius = Math.hypot(from.x, from.z) * (1 - t) + Math.hypot(to.x, to.z) * t;
      const flat = radius / Math.hypot(point.x, point.z);
      position.push(point.x * flat, point.y, point.z * flat);
      along.push((i + t) / legs);
    }
  }
  return geometryOf({
    position: [new Float32Array(position), 3],
    along: [new Float32Array(along), 1],
  });
}

function streakGeometry(next: () => number) {
  const position = new Float32Array(STREAKS * 6);
  const tint = new Float32Array(STREAKS * 6);
  const end = new Float32Array(STREAKS * 2);
  for (let i = 0; i < STREAKS; i++) {
    const at = [next(), next(), next()];
    const light = 0.18 + 1.1 * next() ** 4;
    const warm = next() ** 2;
    const color = [0.6 + 0.4 * warm, 0.78, 1 - 0.35 * warm].map((c) => c * light);
    position.set([...at, ...at], i * 6);
    tint.set([...color, ...color], i * 6);
    end[i * 2 + 1] = 1;
  }
  return geometryOf({ position: [position, 3], tint: [tint, 3], end: [end, 1] });
}
