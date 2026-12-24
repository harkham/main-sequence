import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  type PerspectiveCamera,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three';
import { clamp, lerp } from '../core/physics.ts';
import { random } from '../core/random.ts';
import { gatherSeconds, MOST } from '../core/stargazers.ts';

const vertex = /* glsl */ `
attribute vec4 seed;
uniform float uClock, uAge, uSpan, uTotal, uShare, uRadius, uSize, uFocal, uShadow, uGain, uSpread, uRange;
varying vec3 vLight;
varying float vPixels;

const float FLIGHT = 0.95;

void main() {
  // The first to arrive stay close. Every tenfold adds a layer around them.
  float rank = (float(gl_VertexID) + 1.0) * uShare;
  float level = log(1.0 + rank) / 2.302585;
  // Most of them crowd around the star, like in a globular cluster.
  float r = uRadius * 1.1 + uSpread * (0.24 + 0.52 * level * (0.12 + 0.88 * pow(seed.x, 1.9)));

  // Each keeps to its own orbit, faster when closer, and all go the same way round.
  float cosine = 1.0 - 0.84 * pow(seed.y, 1.25);
  float sine = sqrt(1.0 - cosine * cosine);
  float node = 6.2831853 * seed.z;
  vec3 axis = vec3(sine * cos(node), cosine, sine * sin(node));
  vec3 u = normalize(cross(axis, vec3(0.0, 0.0, 1.0)));
  vec3 v = cross(axis, u);

  // It lands exactly when the counter reaches it.
  float since = uAge - uSpan * log(1.0 + rank) / log(1.0 + uTotal);
  float away = 1.0 - clamp(1.0 + since / FLIGHT, 0.0, 1.0);
  float angle = 6.2831853 * seed.w + uClock * 0.42 * pow(r, -1.5) + 1.7 * away * away;
  vec3 p = (r + 9.0 * away * away) * (cos(angle) * u - sin(angle) * v);

  vec4 world = modelMatrix * vec4(p, 1.0);
  vec4 view = viewMatrix * world;
  gl_Position = projectionMatrix * view;
  float distance = length(view.xyz);

  float landed = step(0.0, since) * exp(-4.0 * max(since, 0.0));
  // A few outshine all the others, as in any cluster.
  float size = uSize * mix(0.8, uRange, pow(fract(seed.w * 7.13), 9.0)) * (1.0 + 0.8 * landed);
  vPixels = clamp(size * uFocal / distance, 1.6, 64.0);
  gl_PointSize = vPixels;

  float twinkle = 0.72 + 0.28 * sin(uClock * (0.8 + 2.4 * seed.x) + 40.0 * seed.y);
  float light = uGain * twinkle * (1.0 + 2.2 * landed) * smoothstep(1.0, 0.75, away);
  // One that passes right in front of the lens would hide everything else.
  light *= smoothstep(1.2, 3.4, distance);
  if (uShadow > 0.0) {
    // The shadow of a black hole stays black, even where some would pass in front.
    vec3 eye = cameraPosition - modelMatrix[3].xyz;
    float along = dot(eye, world.xyz - cameraPosition) / distance;
    float beside = sqrt(max(0.0, dot(eye, eye) - along * along));
    light *= smoothstep(uShadow * 0.97, uShadow * 1.12, beside);
  }
  // A point smaller than a pixel is dimmer, not smaller.
  float real = size * uFocal / distance;
  light *= min(1.0, real * real / (vPixels * vPixels));
  // What gives no light costs nothing.
  if (light < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vLight = mix(vec3(1.0, 0.56, 0.13), vec3(1.0, 0.84, 0.5), seed.z * seed.z) * light;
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

let seeds: BufferAttribute | undefined;
function sharedSeeds() {
  if (seeds) return seeds;
  const next = random(0x5747a2);
  seeds = new BufferAttribute(Float32Array.from({ length: MOST * 4 }, next), 4);
  return seeds;
}

export interface SwarmView {
  /** GitHub stars today. */
  stars: number;
  /** Seconds since the first one set off. */
  age: number;
  /** Radius they stay clear of. */
  radius: number;
  /** Radius of the shadow of a black hole, or 0. */
  shadow?: number;
  gain?: number;
  /** How far apart they stay, 1 when the star is alone. */
  spread?: number;
  clock: number;
}

/** The people who starred a repository: one point of light each, in orbit. */
export class Swarm {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  readonly #buffer = new Vector2();

  constructor() {
    const geometry = new BufferGeometry();
    // The shader places the points itself, but three.js counts them by their position.
    geometry.setAttribute('position', sharedSeeds());
    geometry.setAttribute('seed', sharedSeeds());
    const number = (value: number) => ({ value });
    this.points = new Points(
      geometry,
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uClock: number(0),
          uAge: number(0),
          uSpan: number(1),
          uTotal: number(1),
          uShare: number(1),
          uRadius: number(1),
          uSize: number(0.1),
          uFocal: number(1),
          uShadow: number(0),
          uGain: number(1),
          uSpread: number(1),
          uRange: number(1),
        },
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer, _scene, camera: Camera) => {
      const { uFocal } = this.points.material.uniforms;
      const target = renderer.getRenderTarget();
      const height = target?.height ?? renderer.getDrawingBufferSize(this.#buffer).y;
      if (uFocal)
        uFocal.value = ((camera as PerspectiveCamera).projectionMatrix.elements[5] * height) / 2;
    };
  }

  update({ stars, age, radius, shadow = 0, gain = 1, spread = 1, clock }: SwarmView) {
    this.points.visible = stars > 0 && gain > 0.01 && age > -1;
    if (!this.points.visible) return;
    const drawn = Math.min(stars, MOST);
    this.points.geometry.setDrawRange(0, drawn);
    // A handful are lanterns. A crowd is dust.
    const crowd = clamp(Math.log10(drawn) / Math.log10(MOST));
    const set = (name: string, value: number) => {
      const uniform = this.points.material.uniforms[name];
      if (uniform) uniform.value = value;
    };
    set('uClock', clock);
    set('uAge', age);
    set('uSpan', gatherSeconds(stars));
    set('uTotal', stars);
    set('uShare', stars / drawn);
    set('uRadius', radius);
    set('uSize', lerp(0.3, 0.03, crowd ** 0.7));
    set('uRange', lerp(1.3, 5, crowd));
    set('uShadow', shadow);
    set('uSpread', spread);
    set('uGain', gain * lerp(1.5, 0.95, crowd));
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
