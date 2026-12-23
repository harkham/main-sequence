import {
  BufferAttribute,
  BufferGeometry,
  Color,
  type Data3DTexture,
  Group,
  Line,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { type Life, type StarState, timeOfWeek } from '../core/life.ts';
import { blackbody, clamp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';
import type { Contributor } from '../core/types.ts';
import { NOISE_GLSL } from './noise.ts';

const SEGMENTS = 256;

const planetVertex = /* glsl */ `
varying vec3 vNormalWorld;
varying vec3 vObject;
varying vec3 vWorld;
void main() {
  vObject = normalize(position);
  vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const planetFragment = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uBase, uAccent, uLight;
uniform float uSeed, uBands, uPower, uHover;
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
  float rim = pow(1.0 - max(dot(normal, toEye), 0.0), 3.0);
  vec3 color = ground * uLight * day * uPower;
  color += mix(uAccent, uLight, 0.5) * rim * (0.05 + day * uPower) * 0.7;
  color += ground * (0.045 + 0.5 * uHover) + rim * uHover;
  gl_FragColor = vec4(color, 1.0);
}`;

const orbitVertex = /* glsl */ `
attribute float along;
varying float vAlong;
void main() {
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const orbitFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uHead, uGain;
varying float vAlong;
void main() {
  // Brightest just behind the planet, like the trail of a long exposure.
  float behind = fract(uHead - vAlong);
  gl_FragColor = vec4(uColor, uGain * (0.10 + 0.75 * pow(1.0 - behind, 5.0)));
}`;

interface Planet {
  contributor: Contributor;
  orbit: Group;
  body: Mesh<SphereGeometry, ShaderMaterial>;
  path: Line<BufferGeometry, ShaderMaterial>;
  radius: number;
  distance: number;
  phase: number;
  speed: number;
  arrival: number;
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
  readonly #sphere = new SphereGeometry(1, 48, 32);
  readonly #circle: BufferGeometry;
  readonly #spot = new Vector3();
  #planets: Planet[] = [];

  constructor(noise: Data3DTexture) {
    this.#noise = noise;
    const position = new Float32Array((SEGMENTS + 1) * 3);
    const along = new Float32Array(SEGMENTS + 1);
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = (i / SEGMENTS) * Math.PI * 2;
      position.set([Math.cos(angle), 0, Math.sin(angle)], i * 3);
      along[i] = i / SEGMENTS;
    }
    this.#circle = new BufferGeometry();
    this.#circle.setAttribute('position', new BufferAttribute(position, 3));
    this.#circle.setAttribute('along', new BufferAttribute(along, 1));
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
          },
        }),
      );
      const path = new Line(
        this.#circle,
        new ShaderMaterial({
          vertexShader: orbitVertex,
          fragmentShader: orbitFragment,
          uniforms: {
            uColor: { value: new Color() },
            uHead: { value: 0 },
            uGain: { value: 0 },
          },
          transparent: true,
          depthWrite: false,
        }),
      );
      path.frustumCulled = false;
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
        arrival: timeOfWeek(life, contributor.firstWeek),
      };
    });
  }

  update(state: StarState, clock: number, hovered: string | null, eye: Vector3) {
    const hole = state.remnant === 'black-hole';
    const light = blackbody(hole ? 4000 : state.temperature, 1.2);
    // A supernova pushes its planets outwards before the light goes out.
    const push = state.remnant ? smoothstep(0, 6, state.ejecta) : 0;
    const flash = state.phase === 'supernova' ? Math.exp(-state.ejecta * 0.9) * 5 : 0;
    const power = (state.remnant ? 0.35 : 0.75 + 0.5 * state.vitality) + flash;

    for (const planet of this.#planets) {
      const { contributor, body, path } = planet;
      const age = state.week - contributor.firstWeek;
      const born = state.phase === 'nebula' ? 0 : smoothstep(-0.01, 1, clamp(age / 6 + 0.02));
      planet.orbit.visible = born > 0.001;
      if (!planet.orbit.visible) continue;

      const gone = state.week > contributor.lastWeek + 26;
      // Beside a black hole they stay out of its disc.
      const distance = planet.distance + push * (hole ? 1.75 : 0.28 * planet.distance);
      const turn = (planet.phase + clock * planet.speed * 0.4) % 1;
      const angle = turn * Math.PI * 2;
      body.position.set(Math.cos(angle) * distance, 0, Math.sin(angle) * distance);
      body.scale.setScalar(planet.radius * born);
      path.scale.setScalar(distance);
      // The hole bends away the light of what is behind it. Without a depth,
      // these planets are covered by its picture, which is drawn later.
      body.material.depthWrite = !hole || body.getWorldPosition(this.#spot).dot(eye) > 0;

      const active = hovered === contributor.login;
      const b = body.material.uniforms;
      b.uLight?.value.setRGB(...light);
      if (b.uPower) b.uPower.value = power * (gone ? 0.45 : 1);
      if (b.uHover) b.uHover.value = active ? 1 : 0;
      const o = path.material.uniforms;
      o.uColor?.value.setRGB(...light);
      if (o.uHead) o.uHead.value = turn;
      if (o.uGain) o.uGain.value = born * (active ? 1.4 : gone ? 0.22 : 0.6);
    }
  }

  views(): PlanetView[] {
    return this.#planets
      .filter((p) => p.orbit.visible)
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
    this.#circle.dispose();
  }
}
