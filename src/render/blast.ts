import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { random } from '../core/random.ts';
import type { Rgb } from './direction.ts';

const COUNT = 9000;
const FINGERS = 170;

const sparkVertex = /* glsl */ `
attribute float speed;
attribute float size;
attribute float slowness;
uniform float uAge, uStart, uReach, uDrag, uGain, uRatio;
uniform vec3 uHot, uWarm, uCold;
varying vec3 vColor;
void main() {
  // Position is a direction. Drag gives r(t) = v (1 - e^-kt) / k.
  float travel = uReach * speed * (1.0 - exp(-uDrag * uAge)) / uDrag;
  vec4 view = modelViewMatrix * vec4(position * (uStart + travel), 1.0);
  float cooling = uAge * mix(1.25, 0.28, slowness);
  vec3 color = mix(uHot, uWarm, smoothstep(0.0, 0.7, cooling));
  color = mix(color, uCold, smoothstep(0.6, 2.6, cooling));
  vColor = color * uGain * exp(-cooling * 0.85) * smoothstep(0.0, 0.04, uAge);
  gl_PointSize = uRatio * mix(1.3, 4.6, size * size * size) * 11.0 / max(-view.z, 1.0);
  gl_Position = projectionMatrix * view;
}`;

const sparkFragment = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vColor * pow(max(1.0 - d, 0.0), 1.6), 1.0);
}`;

const shockVertex = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  vNormalView = normalize(normalMatrix * normal);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`;

const shockFragment = /* glsl */ `
uniform float uGain;
uniform vec3 uColor;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  // A thin bubble is brightest at its edge, where we look along its skin.
  float facing = clamp(abs(dot(normalize(vNormalView), normalize(vToEye))), 0.0, 1.0);
  float rim = pow(1.0 - facing, 5.0) * smoothstep(0.0, 0.12, facing);
  gl_FragColor = vec4(uColor * uGain * (rim * 3.0 + 0.02), 1.0);
}`;

export interface BlastProfile {
  age: number;
  /** Radius the matter leaves from. */
  start: number;
  /** How fast it goes, in units per second. */
  reach: number;
  drag: number;
  gain: number;
  /** 0 to 1: share of the sparks to draw. */
  share: number;
  /** Brightness and speed of the shock wave that runs ahead of the matter. */
  shock: number;
  shockSpeed: number;
  hot: Rgb;
  warm: Rgb;
  cold: Rgb;
}

/** Matter thrown out by a nova or a supernova, behind its shock wave. */
export class Blast {
  readonly group = new Group();
  readonly #sparks: Points<BufferGeometry, ShaderMaterial>;
  readonly #shock: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #spark = {
    uAge: { value: 0 },
    uStart: { value: 0 },
    uReach: { value: 0 },
    uDrag: { value: 1 },
    uGain: { value: 0 },
    uRatio: { value: 1 },
    uHot: { value: new Color() },
    uWarm: { value: new Color() },
    uCold: { value: new Color() },
  };
  readonly #wave = { uGain: { value: 0 }, uColor: { value: new Color() } };

  constructor() {
    const next = random(1054); // The year Chinese astronomers saw the Crab explode.
    const direction = (): [number, number, number] => {
      const z = next() * 2 - 1;
      const angle = next() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      return [r * Math.cos(angle), r * Math.sin(angle), z];
    };
    const fingers = Array.from({ length: FINGERS }, () => ({
      axis: direction(),
      speed: 0.45 + 0.55 * next(),
      spread: 0.02 + 0.07 * next(),
    }));

    const position = new Float32Array(COUNT * 3);
    const speed = new Float32Array(COUNT);
    const size = new Float32Array(COUNT);
    const slowness = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      // Most of the matter leaves in jets, as in the pictures of Cassiopeia A.
      const finger = next() < 0.72 ? fingers[Math.floor(next() * FINGERS)] : undefined;
      const scatter = direction();
      const [x, y, z] = finger
        ? finger.axis.map((c, k) => c + (scatter[k] ?? 0) * finger.spread * next())
        : scatter;
      const length = Math.hypot(x ?? 0, y ?? 0, z ?? 0) || 1;
      position.set([(x ?? 0) / length, (y ?? 0) / length, (z ?? 0) / length], i * 3);
      speed[i] = (finger?.speed ?? 0.7) * (0.25 + 0.75 * next() ** 0.6);
      size[i] = next();
      slowness[i] = next();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('speed', new BufferAttribute(speed, 1));
    geometry.setAttribute('size', new BufferAttribute(size, 1));
    geometry.setAttribute('slowness', new BufferAttribute(slowness, 1));

    const additive = { transparent: true, depthWrite: false, blending: AdditiveBlending };
    this.#sparks = new Points(
      geometry,
      new ShaderMaterial({
        ...additive,
        vertexShader: sparkVertex,
        fragmentShader: sparkFragment,
        uniforms: this.#spark,
      }),
    );
    this.#shock = new Mesh(
      new SphereGeometry(1, 96, 64),
      new ShaderMaterial({
        ...additive,
        vertexShader: shockVertex,
        fragmentShader: shockFragment,
        side: BackSide,
        uniforms: this.#wave,
      }),
    );
    for (const item of [this.#sparks, this.#shock]) {
      item.renderOrder = 5;
      item.frustumCulled = false;
    }
    this.group.add(this.#sparks, this.#shock);
    this.group.visible = false;
  }

  set pixelRatio(ratio: number) {
    this.#spark.uRatio.value = ratio;
  }

  update(profile: BlastProfile | null) {
    this.group.visible = profile !== null;
    if (!profile) return;
    const s = this.#spark;
    s.uAge.value = profile.age;
    s.uStart.value = profile.start;
    s.uReach.value = profile.reach;
    s.uDrag.value = profile.drag;
    s.uGain.value = profile.gain;
    s.uHot.value.setRGB(...profile.hot);
    s.uWarm.value.setRGB(...profile.warm);
    s.uCold.value.setRGB(...profile.cold);
    this.#sparks.geometry.setDrawRange(0, Math.floor(COUNT * profile.share));

    const shock = profile.shock * Math.exp(-profile.age * 2.1);
    this.#shock.visible = shock > 0.004;
    this.#shock.scale.setScalar(profile.start + profile.age * profile.shockSpeed);
    this.#wave.uGain.value = shock;
    this.#wave.uColor.value.setRGB(...profile.hot);
  }

  dispose() {
    this.#sparks.geometry.dispose();
    this.#sparks.material.dispose();
    this.#shock.geometry.dispose();
    this.#shock.material.dispose();
  }
}
