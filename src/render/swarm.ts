import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Data3DTexture,
  DoubleSide,
  Group,
  Mesh,
  type PerspectiveCamera,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector2,
  Vector4,
} from 'three';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { random } from '../core/random.ts';
import { FREE, gatherSeconds, gazersAt, MOST, RINGS, ringsOf } from '../core/stargazers.ts';
import { NOISE_GLSL } from './noise.ts';

/** In scene units. */
const STEP = 0.47;
const WIDTH = 0.36;
/** From the inside of the first ring to the outside of the last one. */
const SPAN = STEP * (RINGS - 1) + WIDTH;
/** Where the first ring starts. The gap stops growing with the giants, or they would fill the frame. */
const innerEdge = (radius: number) => radius + 0.33 * Math.min(1.1, radius) + 0.06;

const vertex = /* glsl */ `
attribute vec4 seed;
uniform float uClock, uAge, uSpan, uTotal, uRadius, uInner, uScale, uSize, uFocal, uGain;
// First point, number of points, GitHub stars before them, GitHub stars among them.
uniform vec4 uGroups[${RINGS + 1}];
uniform float uFill[${RINGS + 1}];
varying vec3 vLight;
varying float vPixels;

const float TURN = 6.2831853;
const float FLIGHT = 0.95;

void main() {
  int ring = 0;
  for (int k = 1; k <= ${RINGS}; k++) if (gl_VertexID >= int(uGroups[k].x)) ring = k;
  vec4 group = uGroups[ring];
  float rank = group.z + (float(gl_VertexID) - group.x + 1.0) / group.y * group.w;

  // It lands exactly when the counter reaches it.
  float since = uAge - uSpan * log(1.0 + rank) / log(1.0 + uTotal);
  float away = 1.0 - clamp(1.0 + since / FLIGHT, 0.0, 1.0);
  float landed = step(0.0, since) * exp(-4.0 * max(since, 0.0));

  // Each keeps to its own orbit, faster when closer, and all go the same way round.
  vec3 p;
  float size, light;
  float angle = TURN * seed.w + 1.7 * away * away;
  if (ring == 0) {
    float r = uRadius * 1.1 + uScale * (0.3 + 0.95 * pow(seed.x, 1.4));
    float cosine = 1.0 - 0.84 * pow(seed.y, 1.25);
    float sine = sqrt(1.0 - cosine * cosine);
    float node = TURN * seed.z;
    vec3 axis = vec3(sine * cos(node), cosine, sine * sin(node));
    vec3 u = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
    vec3 v = cross(axis, u);
    angle += uClock * 0.42 * pow(r, -1.5);
    p = (r + 9.0 * away * away) * (cos(angle) * u - sin(angle) * v);
    size = uSize * (0.8 + 0.7 * pow(fract(seed.w * 7.1), 4.0));
    light = 1.35;
  } else {
    // Thin strands, as in the rings of Saturn.
    float strand = seed.x * 9.0;
    float inside = (floor(strand) + 0.5 + 0.62 * (fract(strand) - 0.5) * (0.5 + seed.z)) / 9.0;
    float r = uInner + uScale * (${STEP} * float(ring - 1) + ${WIDTH} * uFill[ring] * inside);
    angle += uClock * 0.42 * pow(r, -1.5);
    p = vec3(r * cos(angle), 0.022 * uScale * (seed.y - 0.5), -r * sin(angle));
    // They come from everywhere, and settle into the plane.
    float height = 2.0 * fract(seed.y * 61.3 + seed.x * 17.9) - 1.0;
    float around = TURN * fract(seed.z * 47.1 + seed.y * 23.7);
    p += 9.0 * away * away * vec3(sqrt(1.0 - height * height) * vec2(cos(around), sin(around)), height).xzy;
    // A few outshine all the others. They must not depend on the angle, or they gather.
    float rare = pow(fract(seed.z * 91.7 + seed.y * 37.3), 12.0);
    size = uScale * (ring == 1 ? 0.034 : 0.02) * mix(0.8, 4.6, rare);
    light = 1.15;
  }

  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  float distance = length(view.xyz);
  float real = size * (1.0 + 0.8 * landed) * uFocal / distance;
  vPixels = clamp(real, 1.5, 64.0);
  gl_PointSize = vPixels;

  float twinkle = 0.72 + 0.28 * sin(uClock * (0.8 + 2.4 * seed.x) + 40.0 * seed.y);
  light *= uGain * twinkle * (1.0 + 2.2 * landed) * smoothstep(1.0, 0.75, away);
  // One that passes right in front of the lens would hide everything else.
  light *= smoothstep(1.2, 3.4, distance);
  // A point smaller than a pixel is dimmer, not smaller.
  light *= min(1.0, real * real / (vPixels * vPixels));
  // What gives no light costs nothing.
  if (light < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vLight = mix(vec3(1.0, 0.56, 0.15), vec3(1.0, 0.86, 0.56), seed.z) * light;
}`;

const fragment = /* glsl */ `
varying vec3 vLight;
varying float vPixels;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  if (d > 1.0) discard;
  float core = exp(-d * 26.0) * 2.4 + 0.16 * exp(-d * 6.0);
  // Large enough, it shows the cross that a telescope draws on every bright star.
  float cross = exp(-abs(q.x) * 34.0 - abs(q.y) * 4.5) + exp(-abs(q.y) * 34.0 - abs(q.x) * 4.5);
  core += 0.75 * cross * smoothstep(9.0, 20.0, vPixels);
  // The smallest are a plain dot: a peak would fall between two pixels.
  float light = mix(1.0 - d, core, smoothstep(2.5, 6.0, vPixels));
  gl_FragColor = vec4(vLight * light * (1.0 - d), 1.0);
}`;

const veilVertex = /* glsl */ `
uniform float uReach;
varying vec2 vPlace;
varying float vDistance;
void main() {
  vPlace = position.xy * uReach;
  vec4 view = modelViewMatrix * vec4(vPlace.x, 0.0, vPlace.y, 1.0);
  vDistance = length(view.xyz);
  gl_Position = projectionMatrix * view;
}`;

/** The dust between the points: too fine to be counted, it gives each ring its body. */
const veilFragment = /* glsl */ `
${NOISE_GLSL}
uniform float uInner, uScale;
uniform float uFill[${RINGS + 1}];
uniform float uDust[${RINGS + 1}];
varying vec2 vPlace;
varying float vDistance;
void main() {
  float x = (length(vPlace) - uInner) / uScale;
  int ring = int(floor(x / ${STEP})) + 1;
  if (x < 0.0 || ring > ${RINGS} || uDust[ring] <= 0.0) discard;
  float across = mod(x, ${STEP}) / (${WIDTH} * uFill[ring]);
  float band = smoothstep(0.0, 0.1, across) * (1.0 - smoothstep(0.9, 1.0, across));
  float fine = gradientNoise(vec3(x * 40.0, float(ring), 0.5));
  float light = band * (0.35 + 1.1 * fine) * uDust[ring] * smoothstep(1.2, 3.4, vDistance);
  gl_FragColor = vec4(vec3(1.0, 0.62, 0.24) * light, 1.0);
}`;

let seeds: BufferAttribute | undefined;
function sharedSeeds() {
  if (seeds) return seeds;
  const next = random(0x5747a2);
  seeds = new BufferAttribute(Float32Array.from({ length: MOST * 4 }, next), 4);
  return seeds;
}

/** How the plane of the rings leans, in radians. */
export interface Lean {
  /** Towards the viewer. */
  open: number;
  /** To one side. */
  side: number;
  /** Which way the viewer stands. */
  turn: number;
}

export interface SwarmView {
  /** GitHub stars today. */
  stars: number;
  /** Seconds since the first one set off. */
  age: number;
  /** Radius they stay clear of. */
  radius: number;
  /** How far the rings may reach. */
  room: number;
  /** How thin they may get for that, 1 being their usual width. */
  thinnest?: number;
  lean?: Lean;
  gain?: number;
  clock: number;
}

/** The usual one, seen from the front. */
export const LEAN: Lean = { open: 0.3, side: 0.34, turn: 0 };

const number = (value: number) => ({ value });

/** The people who starred a repository: one point of light each, free at first, then in rings. */
export class Swarm {
  readonly group = new Group();
  readonly #points: Points<BufferGeometry, ShaderMaterial>;
  readonly #veil: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #buffer = new Vector2();
  readonly #groups = Array.from({ length: RINGS + 1 }, () => new Vector4());
  readonly #fill = new Array<number>(RINGS + 1).fill(1);
  readonly #dust = new Array<number>(RINGS + 1).fill(0);
  readonly #uniforms = {
    uClock: number(0),
    uAge: number(0),
    uSpan: number(1),
    uTotal: number(1),
    uRadius: number(1),
    uInner: number(1),
    uScale: number(1),
    uSize: number(0.1),
    uFocal: number(1),
    uGain: number(1),
    uReach: number(1),
    uGroups: { value: this.#groups },
    uFill: { value: this.#fill },
    uDust: { value: this.#dust },
  };
  #stars = -1;
  #rings = ringsOf(0);

  constructor(noise: Data3DTexture) {
    const shared = {
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
    };
    const geometry = new BufferGeometry();
    // The shader places the points itself, but three.js counts them by their position.
    geometry.setAttribute('position', sharedSeeds());
    geometry.setAttribute('seed', sharedSeeds());
    this.#points = new Points(
      geometry,
      new ShaderMaterial({
        ...shared,
        vertexShader: vertex,
        fragmentShader: fragment,
        uniforms: this.#uniforms,
      }),
    );
    this.#points.renderOrder = 4;
    this.#points.onBeforeRender = (renderer, _scene, camera) => {
      const target = renderer.getRenderTarget();
      const height = target?.height ?? renderer.getDrawingBufferSize(this.#buffer).y;
      const { elements } = (camera as PerspectiveCamera).projectionMatrix;
      this.#uniforms.uFocal.value = (elements[5] * height) / 2;
    };
    this.#veil = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        ...shared,
        vertexShader: veilVertex,
        fragmentShader: veilFragment,
        uniforms: { ...this.#uniforms, uNoise: { value: noise } },
      }),
    );
    this.#veil.renderOrder = 3;
    this.#points.frustumCulled = this.#veil.frustumCulled = false;
    this.group.rotation.order = 'YXZ';
    this.group.add(this.#veil, this.#points);
    this.group.visible = false;
  }

  update({ stars, age, radius, room, thinnest = 0.45, lean = LEAN, gain = 1, clock }: SwarmView) {
    this.group.visible = stars > 0 && gain > 0.01 && age > -1;
    if (!this.group.visible) return;
    if (stars !== this.#stars) this.#count(stars);
    const uniforms = this.#uniforms;
    // A giant leaves less room: its rings are thinner, not cut by the frame.
    const inner = innerEdge(radius);
    const scale = clamp((room - inner) / SPAN, thinnest, 1);
    const shown = gazersAt(stars, age);
    for (const [i, { from, to }] of this.#rings.entries())
      this.#dust[i + 1] = (i ? 0.2 : 0.07) * gain * clamp((shown - from) / (to - from));
    this.#veil.visible = this.#rings.length > 0;
    this.group.rotation.set(lean.open, lean.turn, lean.side);
    uniforms.uClock.value = clock;
    uniforms.uAge.value = age;
    uniforms.uRadius.value = radius;
    uniforms.uInner.value = inner;
    uniforms.uScale.value = scale;
    uniforms.uGain.value = gain;
    uniforms.uReach.value = inner + SPAN * scale;
  }

  #count(stars: number) {
    this.#stars = stars;
    this.#rings = ringsOf(stars);
    const free = Math.min(stars, FREE);
    this.#groups[0]?.set(0, free, 0, free);
    let first = free;
    for (let k = 1; k <= RINGS; k++) {
      const ring = this.#rings[k - 1];
      this.#dust[k] = 0;
      this.#fill[k] = ring?.fill ?? 1;
      if (ring) this.#groups[k]?.set(first, ring.points, ring.from, ring.to - ring.from);
      else this.#groups[k]?.set(MOST + 1, 1, 0, 0);
      first += ring?.points ?? 0;
    }
    this.#points.geometry.setDrawRange(0, first);
    this.#uniforms.uSpan.value = gatherSeconds(stars);
    this.#uniforms.uTotal.value = stars;
    // A handful are lanterns. A crowd is dust.
    const level = Math.log10(1 + stars);
    this.#uniforms.uSize.value = lerp(0.3, 0.085, smoothstep(0, 2.7, level));
  }

  dispose() {
    for (const { geometry, material } of [this.#points, this.#veil]) {
      geometry.dispose();
      material.dispose();
    }
  }
}
