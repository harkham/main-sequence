import {
  AdditiveBlending,
  type Camera,
  Color,
  type Data3DTexture,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  type Vector3,
  Vector4,
} from 'three';
import type { StarState } from '../core/life.ts';
import { blackbody, clamp, lerp, plateau } from '../core/physics.ts';
import { NOISE_GLSL } from './noise.ts';

/** Half-width of the corona, in star radii. */
const CORONA_EXTENT = 5;

const surfaceVertex = /* glsl */ `
uniform vec4 uPartner;
uniform float uWeight, uWhole;
varying vec3 vNormalObject;
varying vec3 vNormalView;
varying vec3 vToEye;
varying vec4 vNeck;

/**
 * In a close pair a star is no longer a sphere. Each vertex slides along its
 * radius to the surface where uWeight/r + uPartner.w/r' = 1, and stops halfway,
 * at the plane where the two pulls cancel out: the other star draws the rest. Once
 * they are nearly one ball, a single star draws it whole, without a seam.
 */
vec4 settle(vec3 radial, out vec3 outward) {
  float apart = max(length(uPartner.xyz), 1e-3);
  vec3 axis = uPartner.xyz / apart;
  float saddle = apart / (1.0 + sqrt(uPartner.w / uWeight));
  float towards = dot(radial, axis);
  float low = 0.0;
  // The rim of the larger star, at that plane, is farther away than both weights together.
  float high = uWeight + uPartner.w + apart;
  if (uWhole < 0.5 && towards > 0.0) high = min(high, saddle * 1.01 / towards);
  for (int i = 0; i < 14; i++) {
    float r = 0.5 * (low + high);
    if (uWeight / r + uPartner.w / length(radial * r - uPartner.xyz) > 1.0) low = r;
    else high = r;
  }
  vec3 p = radial * low;
  vec3 other = p - uPartner.xyz;
  outward = normalize(uWeight * p / pow(length(p), 3.0) + uPartner.w * other / pow(length(other), 3.0));
  // Gas from both stars meets, and heats up, around the neck.
  float open = smoothstep(0.86, 1.3, uWeight * pow(1.0 + sqrt(uPartner.w / uWeight), 2.0) / apart);
  float beyond = abs(saddle - dot(p, axis)) / (uWeight + uPartner.w);
  return vec4(p, open * exp(-9.0 * beyond * beyond - 3.4 * beyond));
}

void main() {
  vNormalObject = normalize(position);
  vNormalView = normalize(normalMatrix * normal);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vNeck = vec4(0.0);
  if (uWeight > 0.0) {
    vec3 outward;
    vec4 place = settle(normalize(mat3(modelMatrix) * position), outward);
    vec4 world = vec4(modelMatrix[3].xyz + place.xyz, 1.0);
    vNormalView = mat3(viewMatrix) * outward;
    view = viewMatrix * world;
    vNeck = vec4(world.xyz, place.w);
  }
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`;

const surfaceFragment = /* glsl */ `
${NOISE_GLSL}
uniform float uTime, uScale, uChurn, uContrast, uSpots, uGain, uSeed;
uniform vec3 uCool, uWarm, uHot;
varying vec3 vNormalObject;
varying vec3 vNormalView;
varying vec3 vToEye;
varying vec4 vNeck;
uniform vec3 uCool2, uWarm2, uHot2;
uniform float uGain2, uFirst;
/** The turn of the pair, where its middle is, how large it is, and how mixed its gas. */
uniform vec4 uPair;
void main() {
  vec3 p = normalize(vNormalObject) * uScale + uSeed;
  float t = uTime * 0.05;

  // Plasma is dragged by slow currents before it boils in convection cells.
  vec3 current = vec3(
    gradientNoise(p * 0.6 + vec3(t, 0.0, 3.1)),
    gradientNoise(p * 0.6 + vec3(7.3, t, 0.0)),
    gradientNoise(p * 0.6 + vec3(0.0, 1.9, t))) - 0.5;
  vec3 q = p + current * uChurn;
  float large = cells(q + vec3(0.0, t * 1.3, 0.0));
  float small = cells(q * 2.7 - vec3(t * 2.0, 0.0, 0.0));
  float fine = fbm(q * 3.1 + t * 2.0);
  float heat = 0.46 * large + 0.24 * small + 0.42 * fine;

  // Bright filaments where currents meet.
  float web = pow(ridge(fbm(q * 0.9 - t)), 5.0);
  heat += 0.16 * web;

  // Small convective cells ride the larger currents. Fade them before a pixel
  // spans a cell, especially at the limb and when the camera pulls back.
  vec3 grain = (p + current * 0.98) * (8.0 + 26.0 / uScale) + vec3(fine, large, web * 0.3);
  float resolved = 1.0 - smoothstep(0.48, 1.35, max(length(dFdx(grain)), length(dFdy(grain))));
  float granules = cells(grain + vec3(0.0, t * 1.8, 0.0));
  float hotEdges = ridge(gradientNoise(grain * 1.6 - t));
  heat += resolved * (0.25 * (granules - 0.47) + 0.10 * (hotEdges - 0.72));

  float spot = smoothstep(0.60, 0.70, fbm(vNormalObject * 2.3 + uSeed + t * 0.25));
  heat -= spot * uSpots;

  heat = mix(0.52, heat, uContrast);
  vec3 cool = uCool, warm = uWarm, hot = uHot;
  float gain = uGain;
  if (uPair.z > 0.0) {
    // Seen from the turning pair. Both stars ask the same questions about the same
    // place, so where one surface ends the other goes on.
    float c = cos(uPair.x), s = sin(uPair.x);
    vec3 at = vec3(c * vNeck.x - s * vNeck.z, vNeck.y, s * vNeck.x + c * vNeck.z) / uPair.z;
    // The middle turns faster than the outside, and winds up both gases together.
    float wind = 5.0 * uPair.w * exp(-1.6 * dot(at.xz, at.xz));
    c = cos(wind); s = sin(wind);
    vec3 wound = vec3(c * at.x - s * at.z, at.y, s * at.x + c * at.z);
    vec3 eddy = wound * vec3(2.3, 3.4, 2.3) + vec3(0.0, uTime * 0.22, 3.7);
    float curl = fbm(eddy);
    float swirl = fbm(eddy * 1.7 + curl * 2.4);
    float border = wound.x - uPair.y / uPair.z + uPair.w * (2.6 * (swirl - 0.5) + 1.1 * (curl - 0.5));
    float first = smoothstep(-1.0, 1.0, border / (0.06 + 0.2 * uPair.w));
    float own = mix(1.0 - first, first, uFirst);
    cool = mix(uCool2, cool, own);
    warm = mix(uWarm2, warm, own);
    hot = mix(uHot2, hot, own);
    gain = mix(uGain2, gain, own);
    // Streams that rub against each other heat up along their border.
    float threads = pow(ridge(fbm(eddy * 2.6 + swirl * 2.0)), 5.0);
    float shared = 0.4 + 2.4 * (fbm(eddy * 3.6 + curl * 2.0) - 0.5) + 1.3 * (swirl - 0.5) + 0.3 * threads;
    float joined = max(smoothstep(0.0, 0.7, uPair.w), min(1.0, 1.4 * vNeck.w));
    heat = mix(heat, shared, joined);
    heat += joined * 0.3 * exp(-40.0 * border * border);
  }
  vec3 color = mix(cool, warm, smoothstep(0.12, 0.52, heat));
  color = mix(color, hot, smoothstep(0.5, 0.95, heat));
  float power = mix(0.34, 1.25, smoothstep(0.16, 0.9, heat));
  power += 1.5 * pow(smoothstep(0.58, 1.0, heat), 2.0);

  // The edge of a star shows its higher, cooler layers.
  float mu = clamp(dot(normalize(vNormalView), normalize(vToEye)), 0.0, 1.0);
  float limb = 1.0 - 0.6 * (1.0 - pow(mu, 0.7));
  color = mix(cool, color, smoothstep(-0.1, 0.6, mu));
  // Detail smears out at grazing angles, where we look through more plasma.
  power = mix(1.0, power, smoothstep(0.0, 0.45, mu));
  // A thin hot layer keeps the silhouette luminous even over a bright corona.
  float rim = 1.0 - smoothstep(0.0, 0.23, mu);
  gl_FragColor = vec4((color * power * limb + hot * rim * 0.36) * gain * (1.0 + 0.45 * vNeck.w), 1.0);
}`;

const coronaVertex = /* glsl */ `
varying vec2 vPosition;
void main() {
  vPosition = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const coronaFragment = /* glsl */ `
${NOISE_GLSL}
uniform float uTime, uActivity, uGain, uFlare, uSeed, uSwollen;
uniform vec3 uWarm, uHot;
varying vec2 vPosition;
void main() {
  float r = length(vPosition);
  if (r > ${CORONA_EXTENT}.0) discard;
  vec2 direction = vPosition / max(r, 1e-4);
  float t = uTime * 0.12;
  float height = max(r - 1.0, 0.0);

  // Sampling along the direction makes streamers radial without any seam.
  float broad = fbm(vec3(direction * 1.5, height * 0.35 - t * 0.5 + uSeed));
  float narrow = fbm(vec3(direction * 5.0, height * 0.6 - t + uSeed));
  float strands = gradientNoise(vec3(direction * 52.0 + broad * 1.4, height * 3.0 - t + uSeed));
  float streamers = pow(smoothstep(0.28, 0.78, broad), 1.5) * (0.30 + 1.1 * narrow + 0.40 * strands);

  float haze = 0.62 * exp(-height * mix(5.0, 3.0, uSwollen)) + 0.035 / (0.35 + height * height * 1.6);
  float reach = mix(2.6, 1.25, uActivity) / (1.0 + uFlare);
  float rays = streamers * exp(-height * reach) * (0.32 + 0.75 * uActivity + uFlare);

  // Prominences: arcs of plasma held above the limb by magnetic fields.
  float arc = pow(ridge(fbm(vec3(vPosition * 2.6, uSeed + t * 0.35))), 14.0);
  float gate = smoothstep(0.52, 0.72, gradientNoise(vec3(direction * 1.9, uSeed + t * 0.2)));
  float prominence = arc * gate * exp(-height * 9.0) * (0.6 + 3.0 * uActivity + 4.0 * uFlare);
  // Fine jets hugging the surface, shorter and brighter than the streamers.
  float jets = smoothstep(0.36, 0.74, strands) * exp(-height * 24.0);
  prominence += jets * (0.18 + 0.96 * gate + 0.35 * uActivity);

  vec3 color = mix(uWarm, uHot, 0.35) * (haze + rays) + uWarm * prominence * 2.2;
  float edge = 1.0 - smoothstep(2.6, ${CORONA_EXTENT}.0, r);
  float disc = smoothstep(0.9, 1.01, r);
  gl_FragColor = vec4(color * edge * disc * uGain, 1.0);
}`;

/** What the coolest, the usual and the hottest gas of a star look like. */
export function starColors(state: StarState) {
  const { temperature } = state;
  // Cooler patches are golden on a star like the Sun, and a deeper blue on a hot one.
  const sunny = plateau(3500, 5500, 7000, 9000, temperature);
  const cool = Math.max(temperature * 0.68, Math.min(temperature * (1 - 0.2 * sunny), 11_000));
  // Embers are so bright that the eye, like a camera, sees them nearly white.
  const ember = state.phase === 'shedding' || state.remnant !== null;
  return [
    blackbody(cool, 3.4),
    blackbody(temperature, ember ? 1 : 2.5),
    blackbody(temperature * lerp(1.3, 1.1, sunny), 1.6),
  ] as const;
}

/** The burning star: its surface, and the atmosphere around it. */
export class StarBody {
  readonly group = new Group();
  readonly #surface: ShaderMaterial;
  readonly #corona: ShaderMaterial;
  readonly #sphere: Mesh;
  readonly #halo: Mesh;
  /** Two close stars always show each other the same side. */
  spin = 0;

  constructor(noise: Data3DTexture) {
    const color = () => ({ value: new Color(1, 1, 1) });
    this.#surface = new ShaderMaterial({
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
      uniforms: {
        uNoise: { value: noise },
        uTime: { value: 0 },
        uScale: { value: 6 },
        uChurn: { value: 1.5 },
        uContrast: { value: 1 },
        uSpots: { value: 0 },
        uGain: { value: 1 },
        uSeed: { value: 0 },
        uCool: color(),
        uWarm: color(),
        uHot: color(),
        uCool2: color(),
        uWarm2: color(),
        uHot2: color(),
        uGain2: { value: 1 },
        uFirst: { value: 1 },
        uPair: { value: new Vector4() },
        uWeight: { value: 0 },
        uWhole: { value: 0 },
        uPartner: { value: new Vector4() },
      },
    });
    this.#corona = new ShaderMaterial({
      vertexShader: coronaVertex,
      fragmentShader: coronaFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uNoise: { value: noise },
        uTime: { value: 0 },
        uActivity: { value: 0 },
        uGain: { value: 1 },
        uFlare: { value: 0 },
        uSwollen: { value: 0 },
        uSeed: { value: 0 },
        uWarm: color(),
        uHot: color(),
      },
    });
    this.#sphere = new Mesh(new SphereGeometry(1, 128, 96), this.#surface);
    this.#halo = new Mesh(new PlaneGeometry(CORONA_EXTENT * 2, CORONA_EXTENT * 2), this.#corona);
    this.#halo.renderOrder = 2;
    this.group.add(this.#sphere, this.#halo);
  }

  set wireframe(value: boolean) {
    this.#surface.wireframe = value;
  }

  set seed(seed: number) {
    this.#uniform(this.#surface, 'uSeed').value = seed;
    this.#uniform(this.#corona, 'uSeed').value = seed;
  }

  /**
   * Bends the surface towards a companion, `offset` away. A weight of 0 frees the star.
   * It draws its own `part` of the shared surface, or all of it, or nothing.
   */
  bond(weight: number, offset?: Vector3, partner = 0, part: 'half' | 'whole' | 'nothing' = 'half') {
    this.#sphere.visible = part !== 'nothing';
    const { uWhole, uWeight, uPartner, uPair } = this.#surface.uniforms;
    if (uWeight) uWeight.value = weight;
    if (uWhole) uWhole.value = part === 'whole' ? 1 : 0;
    if (offset) uPartner?.value.set(offset.x, offset.y, offset.z, partner);
    if (weight === 0) uPair?.value.set(0, 0, 0, 0);
    // The bounding sphere knows nothing of the new shape.
    this.#sphere.frustumCulled = weight === 0;
  }

  /**
   * Shares the gas of two stars that touch. `turn` is the angle of the pair, `middle`
   * where one star ends and the other begins, from the first one to the second, and
   * `mixed`, from 0 to 1, how far their gases have wound into each other.
   */
  static blend(
    first: StarBody,
    second: StarBody,
    turn: number,
    middle: number,
    size: number,
    mixed: number,
  ) {
    for (const [star, other] of [
      [first, second],
      [second, first],
    ] as const) {
      const mine = star.#surface.uniforms;
      const theirs = other.#surface.uniforms;
      mine.uPair?.value.set(turn, middle, size, mixed);
      if (mine.uFirst) mine.uFirst.value = star === first ? 1 : 0;
      if (mine.uGain2) mine.uGain2.value = theirs.uGain?.value;
      mine.uCool2?.value.copy(theirs.uCool?.value);
      mine.uWarm2?.value.copy(theirs.uWarm?.value);
      mine.uHot2?.value.copy(theirs.uHot?.value);
    }
  }

  #uniform(material: ShaderMaterial, name: string) {
    return material.uniforms[name] as { value: unknown };
  }

  update(state: StarState, radius: number, flare: number, clock: number, camera: Camera) {
    this.group.visible = state.ignition > 0.02 && radius > 0;
    if (!this.group.visible) return;

    const { temperature, ignition, vitality } = state;
    const swollen = clamp(Math.log10(Math.max(1, state.radius)) / 2.6);
    // Hot stars have smooth, radiative surfaces. Cool ones boil.
    const boil = 1 - clamp((temperature - 5000) / 30_000);
    const tremble = state.implosion > 0 ? Math.sin(clock * 60) * 0.02 * state.implosion : 0;

    this.#sphere.scale.setScalar(radius * (1 + tremble));
    this.#sphere.rotation.y = this.spin + clock * lerp(0.05, 0.012, swollen);
    const surface = this.#surface.uniforms;
    const set = (material: typeof surface, name: string, value: number) => {
      const uniform = material[name];
      if (uniform) uniform.value = value;
    };
    set(surface, 'uTime', clock);
    set(surface, 'uScale', lerp(6.5, 3.6, swollen));
    set(surface, 'uChurn', lerp(1.7, 1.15, swollen));
    set(surface, 'uContrast', state.remnant ? 0.25 : lerp(0.7, 1.1, boil));
    set(surface, 'uSpots', 0.55 * boil * clamp(state.activity * 1.4));
    // A white star has no colour to tell it from the Moon. It needs more light.
    const white = plateau(5500, 7500, 9500, 14_000, temperature);
    const burst = state.remnant ? 3 : state.implosion * 4;
    set(surface, 'uGain', ignition * (0.8 + 0.25 * vitality + 0.35 * white + flare * 1.2 + burst));
    const [cool, warm, hot] = starColors(state);
    surface.uCool?.value.setRGB(...cool);
    surface.uWarm?.value.setRGB(...warm);
    surface.uHot?.value.setRGB(...hot);

    const corona = this.#corona.uniforms;
    // A flat halo through the centre would be smaller than the apparent
    // disc of a sphere, especially when zoomed in. Match its tangent cone.
    const ratio = radius / camera.position.length();
    this.#halo.scale.setScalar(radius / Math.sqrt(Math.max(0.01, 1 - ratio * ratio)));
    this.#halo.quaternion.copy(camera.quaternion);
    set(corona, 'uTime', clock);
    set(corona, 'uActivity', clamp(0.25 * vitality + 0.75 * state.activity));
    set(corona, 'uFlare', flare);
    set(corona, 'uSwollen', swollen);
    set(corona, 'uGain', ignition * (state.remnant ? 1.5 : lerp(0.62, 0.42, swollen)));
    corona.uWarm?.value.setRGB(...blackbody(temperature, 2.3));
    corona.uHot?.value.setRGB(...blackbody(temperature * 1.35, 1.3));
  }

  dispose() {
    this.#sphere.geometry.dispose();
    this.#halo.geometry.dispose();
    this.#surface.dispose();
    this.#corona.dispose();
  }
}
