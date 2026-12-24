import {
  Color,
  type Data3DTexture,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import { BIRTH, BURN, type Life, type StarState, timeOfWeek } from '../core/life.ts';
import { blackbody, clamp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';
import type { Contributor } from '../core/types.ts';
import { holeRadius } from './direction.ts';
import { NOISE_GLSL } from './noise.ts';
import { type Feast, fallAt, lastArrival, PLUNGE_GLSL, planetTurn, tideOf } from './plunge.ts';

const SEGMENTS = 256;

/**
 * Planets are too small, and too far, for the real tide to show. The far side of
 * each takes this many times longer to fall than its near side.
 */
const DRAWN_OUT = 2.2;
const STRONGEST_TIDE = 400;

const planetVertex = /* glsl */ `
uniform vec3 uPlace;
uniform float uSize, uTime, uTide;
varying float vFall;
varying vec3 vNormalWorld;
varying vec3 vObject;
varying vec3 vWorld;
${PLUNGE_GLSL}
void main() {
  vObject = normalize(position);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  // The hole is at the centre of the orbit.
  vec3 p = uPlace + position * uSize;
  float far = length(uPlace);
  float from = length(p);
  vec3 fall = plunge(from / far, uTime, uTide, 0.75);
  // Dust would end as thin as a hair. A stream of gas has some pressure.
  vec3 centre = uPlace / far;
  vec3 aim = normalize(centre + (p / from - centre) * pow(max(fall.x, 0.02), -0.25));
  // It winds around the hole the way it was already going.
  float c = cos(fall.y), s = sin(fall.y);
  p = vec3(c * aim.x + s * aim.z, aim.y, c * aim.z - s * aim.x) * from * fall.x;
  vFall = 1.0 - smoothstep(0.7, 0.97, fall.x);
  vec4 world = modelMatrix * vec4((p - uPlace) / uSize, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const planetFragment = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uBase, uAccent, uLight;
uniform float uSeed, uBands, uPower, uHover, uHole, uTime;
varying float vFall;
varying vec3 vNormalWorld;
varying vec3 vObject;
varying vec3 vWorld;
void main() {
  vec3 p = vObject * vec3(2.4, mix(2.4, 7.0, uBands), 2.4) + uSeed;
  float n = fbm(p + fbm(p * 0.8) * 1.4);
  vec3 ground = mix(uBase, uAccent, smoothstep(0.36, 0.64, n));
  vec3 normal = normalize(vNormalWorld);
  vec3 toStar = normalize(-vWorld);
  vec3 toEye = normalize(cameraPosition - vWorld);
  // The star has a size, so the edge of the night is soft.
  float day = smoothstep(-0.18, 0.85, dot(normal, toStar));
  float rim = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 3.0);
  vec3 color = ground * uLight * day * uPower;
  color += mix(uAccent, uLight, 0.5) * rim * (0.05 + day * uPower) * 0.7;
  // A slender crescent of scattered light on the side facing the star.
  float air = smoothstep(-0.4, 0.45, dot(normal, toStar));
  color += mix(uLight, vec3(0.5, 0.78, 1.0), 0.42) * rim * air * uPower;
  color += ground * (0.035 + 0.5 * uHover) + rim * uHover;
  float alpha = 1.0;
  if (uTime > 0.0) {
    // The tide heats what it tears apart, until it glows like the disc.
    float r = length(vWorld) / uHole;
    float heat = vFall * (1.0 - smoothstep(3.0, 9.0, r));
    vec3 fire = mix(vec3(1.0, 0.7, 0.4) * 3.2, vec3(1.0, 0.22, 0.04), smoothstep(2.5, 7.5, r));
    color = mix(color, fire * (0.6 + 0.8 * n), heat);
    // Nothing comes back from the horizon, nor through the picture of the hole.
    float front = dot(normalize(vWorld), normalize(cameraPosition));
    alpha = smoothstep(1.0, 2.4, r) * smoothstep(-0.05, mix(0.0, 0.22, vFall), front);
  }
  gl_FragColor = vec4(color, alpha);
}`;

const orbitVertex = /* glsl */ `
uniform vec2 uViewport;
varying float vAlong, vAcross;
void main() {
  // Bend a ribbon into a circle. Extrude it perpendicular to the projected
  // tangent so its thickness stays constant, even at a grazing angle.
  vAlong = uv.x;
  vAcross = uv.y * 2.0 - 1.0;
  float angle = uv.x * 6.28318530718;
  vec2 p = vec2(cos(angle), -sin(angle));
  mat4 mvp = projectionMatrix * modelViewMatrix;
  vec4 point = mvp * vec4(p.x, 0.0, p.y, 1.0);
  vec4 tangent = mvp * vec4(p.y, 0.0, -p.x, 0.0);
  vec2 delta = (tangent.xy * point.w - point.xy * tangent.w) * uViewport;
  vec2 normal = vec2(-delta.y, delta.x) / max(length(delta), 1e-6);
  point.xy += normal * vAcross * 3.0 * point.w / uViewport;
  gl_Position = point;
}`;
const orbitFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uHead, uGain;
varying float vAlong, vAcross;
void main() {
  // Brightest just behind the planet, like the trail of a long exposure.
  float behind = fract(uHead - vAlong);
  float coverage = exp(-6.0 * vAcross * vAcross);
  gl_FragColor = vec4(uColor, coverage * uGain * (0.10 + 0.75 * pow(1.0 - behind, 5.0)));
}`;

interface Planet {
  contributor: Contributor;
  orbit: Group;
  body: Mesh<SphereGeometry, ShaderMaterial>;
  path: Mesh<PlaneGeometry, ShaderMaterial>;
  radius: number;
  distance: number;
  phase: number;
  speed: number;
  arrival: number;
  /** Place in the queue, once the hole starts to eat. The closest one goes first. */
  turn: number;
  /** 0 to 1: how far it has fallen into the hole. */
  fall: number;
}

export interface PlanetView extends Contributor {
  position: Vector3;
  /** In scene units. */
  radius: number;
  /** Moment of the first commit, in seconds of playback. */
  arrival: number;
}

/** One planet for each of the main contributors, in order of arrival. */
export class PlanetSystem {
  readonly group = new Group();
  readonly #noise: Data3DTexture;
  readonly #sphere = new SphereGeometry(1, 96, 64);
  readonly #ribbon = new PlaneGeometry(1, 1, SEGMENTS, 1);
  readonly viewport = new Vector2(1, 1);
  readonly #spot = new Vector3();
  #planets: Planet[] = [];

  constructor(noise: Data3DTexture) {
    this.#noise = noise;
  }

  load(life: Life) {
    this.#clear();
    const { contributors } = life.history;
    const biggest = Math.max(1, ...contributors.map((c) => c.commits));
    this.#planets = contributors.map((contributor, index) => {
      const next = random(hash(contributor.login));
      const share = contributor.commits / biggest;
      const radius = 0.05 + 0.13 * share ** 0.4;
      const distance = 3.15 + index * 0.52 + next() * 0.12;
      const hue = next();
      const body = new Mesh(
        this.#sphere,
        new ShaderMaterial({
          vertexShader: planetVertex,
          fragmentShader: planetFragment,
          uniforms: {
            uNoise: { value: this.#noise },
            uBase: { value: new Color().setHSL(hue, 0.42, 0.22) },
            uAccent: { value: new Color().setHSL((hue + 0.09) % 1, 0.5, 0.58) },
            uLight: { value: new Color() },
            uSeed: { value: next() * 100 },
            uBands: { value: radius > 0.12 ? 1 : 0 },
            uPower: { value: 1 },
            uHover: { value: 0 },
            uPlace: { value: new Vector3() },
            uSize: { value: 1 },
            uTime: { value: 0 },
            uTide: { value: 1.5 },
            uHole: { value: 1 },
          },
          // The ones that fall are drawn over the hole, and fade.
          transparent: life.collapse !== null,
        }),
      );
      const path = new Mesh(
        this.#ribbon,
        new ShaderMaterial({
          vertexShader: orbitVertex,
          fragmentShader: orbitFragment,
          uniforms: {
            uColor: { value: new Color() },
            uViewport: { value: this.viewport },
            uHead: { value: 0 },
            uGain: { value: 0 },
          },
          transparent: true,
          depthWrite: false,
        }),
      );
      path.frustumCulled = false;
      body.frustumCulled = false;
      const orbit = new Group();
      orbit.rotation.set((next() - 0.5) * 0.16, next() * Math.PI * 2, (next() - 0.5) * 0.16);
      orbit.add(path, body);
      this.group.add(orbit);
      return {
        contributor,
        orbit,
        body,
        path,
        radius,
        distance,
        phase: next(),
        // Kepler's third law. Outer planets take their time.
        speed: 0.42 / distance ** 1.5,
        // Those who were there before the star wait for it.
        arrival: Math.max(timeOfWeek(life, contributor.firstWeek), life.light?.lit ?? 0),
        turn: planetTurn(index, contributors.length),
        fall: 0,
      };
    });
  }

  update(
    state: StarState,
    clock: number,
    hovered: string | null,
    eye: Vector3,
    feast?: Readonly<Feast>,
  ) {
    const hole = state.remnant === 'black-hole' ? holeRadius(state) : 0;
    const light = blackbody(hole ? 4000 : state.temperature, 1.2);
    // A supernova pushes its planets outwards before the light goes out.
    const push = state.remnant ? smoothstep(0, 6, state.ejecta) : 0;
    const flash = state.phase === 'supernova' ? Math.exp(-state.ejecta * 0.9) * 5 : 0;
    const power =
      (state.remnant ? 0.35 + 0.6 * state.accretion : 0.75 + 0.5 * state.vitality) + flash;

    for (const planet of this.#planets) {
      const { contributor, body, path } = planet;
      const age = state.time - planet.arrival;
      const born =
        state.phase === 'nebula'
          ? 0
          : state.time >= BIRTH + BURN
            ? 1
            : smoothstep(-0.01, 1, clamp(age / 1.15 + 0.02));
      planet.fall = hole && feast ? fallAt(feast.eaten, planet.turn, feast.meal) : 0;
      planet.orbit.visible = born > 0.001 && planet.fall < 1;
      if (!planet.orbit.visible) continue;

      const gone = state.week > contributor.lastWeek + 26;
      // Beside a black hole they stay out of its disc.
      const distance = planet.distance + push * (hole ? 5 * hole : 0.28 * planet.distance);
      const turn = (planet.phase + clock * planet.speed * 0.4) % 1;
      // The same way round as the disc of a black hole, which comes from the same cloud.
      const angle = turn * Math.PI * 2;
      body.position.set(Math.cos(angle) * distance, 0, -Math.sin(angle) * distance);
      const size = planet.radius * born;
      body.scale.setScalar(size);
      path.scale.setScalar(distance);
      // The hole bends away the light of what is behind it. Without a depth,
      // these planets are covered by its picture, which is drawn later.
      const falling = planet.fall > 0;
      body.renderOrder = falling ? 2 : 0;
      body.material.depthWrite = falling || !hole || body.getWorldPosition(this.#spot).dot(eye) > 0;

      const active = hovered === contributor.login;
      const b = body.material.uniforms;
      b.uLight?.value.setRGB(...light);
      if (b.uPower) b.uPower.value = power * (gone ? 0.45 : 1);
      if (b.uHover) b.uHover.value = active ? 1 : 0;
      b.uPlace?.value.copy(body.position);
      if (b.uSize) b.uSize.value = size;
      if (b.uHole) b.uHole.value = hole || 1;
      const tide = tideOf(distance - size, distance + size, DRAWN_OUT, STRONGEST_TIDE);
      if (b.uTide) b.uTide.value = tide;
      if (b.uTime) b.uTime.value = planet.fall * lastArrival(1 + size / distance, tide);
      const o = path.material.uniforms;
      o.uColor?.value.setRGB(...light);
      if (o.uHead) o.uHead.value = turn;
      if (o.uGain)
        o.uGain.value =
          born * (active ? 1.4 : gone ? 0.22 : 0.6) * (1 - smoothstep(0, 0.35, planet.fall));
    }
  }

  /** The planets that are still in one piece. */
  views(): PlanetView[] {
    return this.#planets
      .filter((p) => p.orbit.visible && p.fall === 0)
      .map(({ contributor, body, arrival, radius }) => ({
        ...contributor,
        arrival,
        radius,
        position: body.getWorldPosition(new Vector3()),
      }));
  }

  #clear() {
    for (const { orbit, body, path } of this.#planets) {
      body.material.dispose();
      path.material.dispose();
      this.group.remove(orbit);
    }
    this.#planets = [];
  }

  dispose() {
    this.#clear();
    this.#sphere.dispose();
    this.#ribbon.dispose();
  }
}
