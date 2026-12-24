import { AdditiveBlending, ConeGeometry, DoubleSide, Group, Mesh, ShaderMaterial } from 'three';
import { SPIN } from '../core/score.ts';

const LENGTH = 11;

const vertex = /* glsl */ `
varying float vAlong;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  vAlong = 1.0 - uv.y;
  vNormalView = normalize(normalMatrix * normal);
  vec4 view = modelViewMatrix * vec4(position, 1.0);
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

/** Two beams from the magnetic poles, which do not line up with the spin. */
export class Pulsar {
  readonly group = new Group();
  readonly #axis = new Group();
  readonly #geometry: ConeGeometry;
  readonly #material: ShaderMaterial;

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
    const north = new Mesh(this.#geometry, this.#material);
    const south = new Mesh(this.#geometry, this.#material);
    south.rotation.x = Math.PI;
    for (const beam of [north, south]) {
      beam.renderOrder = 6;
      beam.frustumCulled = false;
    }
    this.#axis.add(north, south);
    this.#axis.rotation.z = 0.62;
    this.group.add(this.#axis);
    this.group.rotation.x = 0.25;
  }

  /** Angle between the beams and the axis of the spin. */
  set tilt(angle: number) {
    this.#axis.rotation.z = angle;
    this.group.rotation.x = 0.4 * angle;
  }

  update(gain: number, clock: number) {
    this.group.visible = gain > 0.001;
    if (!this.group.visible) return;
    this.group.rotation.y = clock * SPIN;
    const { uGain } = this.#material.uniforms;
    if (uGain) uGain.value = gain;
  }

  /**
   * How far a beam is on its way to the next sweep over a camera, from 0 to 1. Two
   * beams make a sweep every half turn.
   */
  static sweep(clock: number, camera: { x: number; z: number }) {
    const half = clock * SPIN - Math.PI / 2 - Math.atan2(camera.x, camera.z);
    return (((half / Math.PI) % 1) + 1) % 1;
  }

  dispose() {
    this.#geometry.dispose();
    this.#material.dispose();
  }
}
