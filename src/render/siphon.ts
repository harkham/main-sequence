import {
  AdditiveBlending,
  Color,
  type Data3DTexture,
  DoubleSide,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Vector3,
  Vector4,
} from 'three';
import type { Rgb } from './direction.ts';
import { NOISE_GLSL } from './noise.ts';

const fragment = /* glsl */ `
#define TAU 6.28318531
${NOISE_GLSL}
/** Azimuth of the star that loses its gas, its distance, radians for each e-fold, its radius. */
uniform vec4 uFrom;
/** Radius of the star that takes the gas, seconds, light. */
uniform float uTo, uTime, uGain;
uniform vec3 uWarm, uHot, uGlow;
varying vec2 vPlace;

void main() {
  float r = length(vPlace);
  if (r < uTo * 0.6 || r > uFrom.y * 1.25) discard;
  float angle = mod(atan(-vPlace.y, vPlace.x) - uFrom.x + 0.25 * TAU, TAU) - 0.25 * TAU;
  // The gas leaves through the point that faces the other star, and falls ahead of it.
  float land = uFrom.z * log(uFrom.y / (uTo * 1.04));
  vec3 light = vec3(0.0);
  // Two turns at most pass at the same angle.
  for (int turn = 0; turn < 2; turn++) {
    float along = angle + float(turn) * TAU;
    float path = uFrom.y * exp(-along / uFrom.z);
    float fall = clamp(along / land, 0.0, 1.0);
    // Wide where it leaves, thin on its way, and it spreads again as it lands.
    float width = mix(0.62 * uFrom.w, 0.17 * uTo + 0.05, smoothstep(0.0, 0.55, fall));
    float q = (r - path) / width;
    float window = smoothstep(-0.32, 0.0, along) * (1.0 - smoothstep(land - 0.1, land + 0.9, along));
    if (abs(q) > 2.6 || window <= 0.0) continue;
    vec3 lane = vec3(along * 1.7 - uTime * 1.5, q * 1.3, uTime * 0.1 + float(turn) * 5.0);
    float soft = fbm(lane + 9.0);
    float threads = pow(ridge(fbm(lane * vec3(0.7, 2.4, 1.0) + soft * 1.2)), 5.0);
    float gas = window * exp(-q * q * mix(2.4, 0.8, soft)) * (0.12 + 0.55 * soft * soft + 1.7 * threads);
    // It heats up as it falls, and once more where it hits the surface.
    vec3 color = mix(uWarm, uHot, clamp(threads + 0.5 * fall, 0.0, 1.0));
    float hit = exp(-7.0 * abs(along - land)) ;
    light += gas * mix(color, uGlow, 0.7 * hit) * (0.75 + 0.7 * fall + 2.2 * hit);
  }
  gl_FragColor = vec4(light * uGain, 1.0);
}`;

/** Gas that the heavier of two stars pulls off the other one. */
export class Siphon {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  readonly #u = {
    uFrom: { value: new Vector4() },
    uTo: { value: 1 },
    uTime: { value: 0 },
    uGain: { value: 0 },
    uWarm: { value: new Color() },
    uHot: { value: new Color() },
    uGlow: { value: new Color() },
  };

  constructor(noise: Data3DTexture) {
    const geometry = new PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: { uNoise: { value: noise }, ...this.#u },
        vertexShader: /* glsl */ `
varying vec2 vPlace;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPlace = world.xz - modelMatrix[3].xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
        fragmentShader: fragment,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  update(view: {
    /** The star that takes the gas, and its radius. */
    at: Vector3;
    size: number;
    /** The one that loses it, seen from the other. */
    angle: number;
    distance: number;
    radius: number;
    gain: number;
    time: number;
    colors: readonly [Rgb, Rgb, Rgb];
    /** The colour of the surface that it lands on. */
    glow: Rgb;
  }) {
    this.mesh.visible = view.gain > 0.004;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(view.at);
    this.mesh.scale.setScalar(view.distance * 1.25);
    const u = this.#u;
    u.uFrom.value.set(view.angle, view.distance, 1.5, view.radius);
    u.uTo.value = view.size;
    u.uTime.value = view.time;
    u.uGain.value = view.gain;
    u.uWarm.value.setRGB(...view.colors[1]);
    u.uHot.value.setRGB(...view.colors[2]);
    u.uGlow.value.setRGB(...view.glow);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
