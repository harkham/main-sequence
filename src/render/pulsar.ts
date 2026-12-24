import {
  AdditiveBlending,
  ConeGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  ShaderMaterial,
} from 'three';
import { clamp } from '../core/physics.ts';
import { TURN } from '../core/score.ts';

const LENGTH = 11;
/** Radians a second, and for those who asked for less motion. */
const SPIN = (2 * Math.PI) / TURN;
const CALM = 1.1;
/**
 * Between two frames the beam turns by more than its own width. A camera would see it
 * all the way, as a blur. So there are several of them, this far apart at most.
 */
const APART = 0.035;
const COPIES = 12;
/** The longest blur: past that, the picture stalled, or jumped. */
const SHUTTER = 0.5;

const vertex = /* glsl */ `
varying float vAlong;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  vAlong = 1.0 - uv.y;
  vNormalView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vec4 view = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}`;

const fragment = /* glsl */ `
uniform float uGain;
varying float vAlong;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  // Facing the eye means looking through the middle of the beam.
  float facing = clamp(abs(dot(normalize(vNormalView), normalize(vToEye))), 0.0, 1.0);
  float core = pow(facing, 2.4);
  // Interpolation can leave [0, 1] by a hair, and pow() of a negative is NaN.
  float along = clamp(vAlong, 0.0, 1.0);
  float falloff = pow(1.0 - along, 2.2) / (0.12 + along * 2.4);
  vec3 color = mix(vec3(0.72, 0.88, 1.0), vec3(0.22, 0.42, 1.0), smoothstep(0.0, 0.5, along));
  gl_FragColor = vec4(color * core * falloff * uGain, 1.0);
}`;

const place = new Matrix4();
const around = new Matrix4();
const turn = (angle: number) => around.makeRotationY(angle);

/** Two beams from the magnetic poles, which do not line up with the spin. */
export class Pulsar {
  readonly group = new Group();
  readonly #beams: InstancedMesh;
  readonly #geometry: ConeGeometry;
  readonly #material: ShaderMaterial;
  #tilt = 0.62;
  #angle = 0;

  constructor() {
    this.#geometry = new ConeGeometry(0.62, LENGTH, 64, 1, true);
    this.#geometry.translate(0, -LENGTH / 2, 0);
    this.#material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uGain: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    this.#beams = new InstancedMesh(this.#geometry, this.#material, 2 * COPIES);
    this.#beams.renderOrder = 6;
    this.#beams.frustumCulled = false;
    this.group.add(this.#beams);
    this.group.rotation.x = 0.25;
  }

  /** Angle between the beams and the axis of the spin. */
  set tilt(angle: number) {
    this.#tilt = angle;
    this.group.rotation.x = 0.4 * angle;
  }

  /** `angle` is how far it has turned, in radians. */
  update(gain: number, angle: number) {
    const seen = this.group.visible;
    this.group.visible = gain > 0.001;
    const step = angle - this.#angle;
    this.#angle = angle;
    if (!this.group.visible) return;
    this.group.rotation.y = angle % (2 * Math.PI);
    const blur = seen && step > 0 && step < 2 * SHUTTER ? Math.min(step, SHUTTER) : 0;
    const copies = clamp(Math.ceil(blur / APART), 1, COPIES);
    for (let i = 0; i < copies; i++) {
      const back = (-blur * i) / copies;
      this.#beams.setMatrixAt(2 * i, place.makeRotationZ(this.#tilt).premultiply(turn(back)));
      this.#beams.setMatrixAt(
        2 * i + 1,
        place.makeRotationZ(this.#tilt + Math.PI).premultiply(turn(back)),
      );
    }
    this.#beams.count = 2 * copies;
    this.#beams.instanceMatrix.needsUpdate = true;
    const { uGain } = this.#material.uniforms;
    if (uGain) uGain.value = gain / copies;
  }

  /** How far a pulsar has turned at a time of the picture. */
  static angle(clock: number, calm = false) {
    return clock * (calm ? CALM : SPIN);
  }

  /**
   * How far it is on its way to the next sweep over a camera, from 0 to 1. Of its two
   * beams, one points up and the other down: the one on the side of the camera counts.
   */
  static sweep(clock: number, camera: { x: number; y: number; z: number }) {
    const side = camera.y < 0 ? Math.PI : 0;
    const left = Pulsar.angle(clock) - Math.PI / 2 - Math.atan2(camera.x, camera.z) - side;
    return (((left / (2 * Math.PI)) % 1) + 1) % 1;
  }

  dispose() {
    this.#beams.dispose();
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
