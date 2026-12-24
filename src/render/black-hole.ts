import {
  BackSide,
  type CubeTexture,
  type Data3DTexture,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { NOISE_GLSL } from './noise.ts';

/** Everything below is in Schwarzschild radii. */
const EXTENT = 14;
/** The last stable orbit. Any closer, and gas falls straight in. */
const DISC_INNER = 3;
const DISC_OUTER = 9;
/** Light that passes further away than this never crosses the disc. */
const FAR = 9.9;
/** What is behind the hole, and closer than this to it, cannot be seen. */
export const VEIL = 10;

const vertex = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

/**
 * The gas around a hole, where a ray crosses its plane: light, then opacity.
 * Lengths are in Schwarzschild radii. Needs `uTime` and the noise functions.
 */
export const DISC_GLSL = /* glsl */ `
vec4 disc(vec3 hit, vec3 ray, float feed, float outer) {
  float r = length(hit.xz);
  float band = smoothstep(${(DISC_INNER - 0.2).toFixed(1)}, ${(DISC_INNER + 0.4).toFixed(1)}, r) * (1.0 - smoothstep(outer * 0.555, outer, r));
  if (band <= 0.0) return vec4(0.0);

  // Keplerian rotation shears the gas: the inner edge laps the outer one.
  // Two phases cross-fade so that the shear never winds up to infinity.
  float speed = 3.2 / pow(r, 1.5);
  float gas = 0.0;
  for (int k = 0; k < 2; k++) {
    float phase = fract(uTime * 0.05 + 0.5 * float(k));
    float angle = atan(hit.z, hit.x) + speed * (phase - 0.5) * 20.0;
    vec3 p = vec3(cos(angle) * r * 0.5, r * 2.3, sin(angle) * r * 0.5) + 17.0 * float(k);
    gas += fbm(p) * (1.0 - abs(2.0 * phase - 1.0));
  }
  // A starving disc breaks up before it fades.
  gas = smoothstep(0.30, 0.74, gas - 0.16 * (1.0 - feed)) * min(1.0, feed * 2.0);

  // Relativistic beaming: the side that comes towards us is brighter and bluer.
  vec3 orbit = normalize(vec3(hit.z, 0.0, -hit.x));
  float beta = 0.62 / sqrt(max(r - 1.0, 0.6));
  float doppler = sqrt(1.0 - beta * beta) / (1.0 + beta * dot(orbit, ray));
  float redshift = sqrt(max(1.0 - 1.0 / r, 0.0));
  float shift = doppler * redshift;

  float heat = pow(3.3 / r, 1.1) * shift;
  vec3 color = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.56, 0.2), smoothstep(0.15, 0.6, heat));
  color = mix(color, vec3(0.86, 0.92, 1.0), smoothstep(0.75, 1.45, heat));
  float power = pow(shift, 3.0) * pow(3.3 / r, 1.5) * (0.12 + 1.5 * gas);
  float opacity = clamp(band * (0.25 * feed + 0.9 * gas), 0.0, 1.0);
  return vec4(color * power * band * 4.6 * feed, opacity);
}`;

/**
 * Light is followed backwards from the eye along the null geodesics of a
 * Schwarzschild black hole. In these units its path obeys
 *   x'' = -3/2 h² x / r⁵, with h the (constant) angular momentum,
 * which bends the far side of the disc over the shadow, for free.
 *
 * The integrator is a leapfrog. With the same number of steps, Euler's method
 * draws a shadow 30% too small; this one is within 1% of the exact 3√3/2.
 */
const fragment = /* glsl */ `
${NOISE_GLSL}
uniform samplerCube uSky;
uniform float uTime, uRadius, uReveal, uFeed, uSkyGain;
varying vec3 vWorld;

${DISC_GLSL}
vec3 pull(vec3 p, float h2) {
  float r2 = dot(p, p);
  return -1.5 * h2 * p / (r2 * r2 * sqrt(r2));
}

/** How much a distant ray has turned, at s along its path past the hole. */
float bend(float s, float impact) {
  float r2 = impact * impact + s * s;
  return s * (3.0 * impact * impact + 2.0 * s * s) / (2.0 * impact * r2 * sqrt(r2));
}

/** The light that reaches the eye along a ray. */
vec3 trace(vec3 eye, vec3 ray) {
  // Where the ray would pass the hole, if there were no gravity.
  float along = dot(eye, ray);
  vec3 closest = eye - ray * along;
  float impact = length(closest);

  vec3 v = ray;
  vec3 light = vec3(0.0);
  float through = 1.0;
  bool captured = false;

  if (impact > ${FAR}) {
    // Weak gravity has a closed form. The last factor is the second order.
    float end = sqrt(max(${EXTENT * EXTENT}.0 - impact * impact, 0.0));
    float angle = (bend(end, impact) - bend(max(along, -end), impact)) * (1.0 + 1.78 / impact);
    v = ray * cos(angle) - closest / impact * sin(angle);
  } else {
    float start = max(hitSphere(eye, ray, ${EXTENT}.0).x, 0.0);
    vec3 p = eye + ray * (start + 0.2 * dither(gl_FragCoord.xy));
    vec3 momentum = cross(p, v);
    float h2 = dot(momentum, momentum);
    vec3 acceleration = pull(p, h2);
    captured = true;
    // Each half-turn around the hole gives an image about 20 times thinner.
    // From the third one on it is a fraction of a pixel, and so is its light.
    int images = 0;

    for (int i = 0; i < STEPS; i++) {
      float r = length(p);
      if (r < 1.0) break;
      if (r > ${EXTENT}.2 && dot(p, v) > 0.0) { captured = false; break; }
      float dt = clamp((r - 0.7) * 0.22, 0.06, 2.0);
      v += acceleration * dt * 0.5;
      vec3 next = p + v * dt;
      if (p.y * next.y < 0.0) {
        vec4 gas = disc(mix(p, next, p.y / (p.y - next.y)), normalize(v), uFeed, ${DISC_OUTER.toFixed(1)});
        light += through * gas.rgb * (images++ < 2 ? 1.0 : 0.15);
        through *= 1.0 - gas.a;
        if (through < 0.01) break;
      }
      p = next;
      acceleration = pull(p, h2);
      v += acceleration * dt * 0.5;
    }
  }
  vec3 sky = captured ? vec3(0.0) : textureCube(uSky, normalize(v)).rgb * uSkyGain;
  return light * uReveal + sky * through;
}

const vec2 SPREAD[4] = vec2[4](
  vec2(0.38, 0.12), vec2(-0.12, 0.38), vec2(-0.38, -0.12), vec2(0.12, -0.38));

void main() {
  vec3 eye = cameraPosition / uRadius;
  vec3 ray = vWorld - cameraPosition;
  vec3 right = dFdx(vWorld);
  vec3 up = dFdy(vWorld);
  float impact = length(cross(eye, normalize(ray)));

  // Light that circles the hole before it escapes makes a ring thinner than a
  // pixel. Only there, a few more rays keep it from breaking into dots.
  int rays = abs(impact - 2.7) < 0.35 ? 4 : 1;
  vec3 color = vec3(0.0);
  for (int i = 0; i < rays; i++) {
    vec2 shift = rays > 1 ? SPREAD[i] : vec2(0.0);
    color += trace(eye, normalize(ray + shift.x * right + shift.y * up));
  }
  color /= float(rays);

  float seam = 1.0 - smoothstep(${EXTENT}.0 * 0.6, ${EXTENT}.0 * 0.97, impact);
  gl_FragColor = vec4(color, seam * uReveal);
}`;

export class BlackHole {
  readonly mesh: Mesh;
  readonly #material: ShaderMaterial;

  constructor(noise: Data3DTexture, sky: CubeTexture, steps: number, skyGain: number) {
    this.#material = new ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      defines: { STEPS: steps },
      side: BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uNoise: { value: noise },
        uSky: { value: sky },
        uSkyGain: { value: skyGain },
        uTime: { value: 0 },
        uRadius: { value: 1 },
        uReveal: { value: 0 },
        uFeed: { value: 1 },
      },
    });
    this.mesh = new Mesh(new SphereGeometry(EXTENT * 1.01, 48, 32), this.#material);
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }

  /** `feed`, from 0 to 1, is how much gas there is to light the disc. */
  update(radius: number, reveal: number, feed: number, clock: number) {
    this.mesh.visible = reveal > 0.001;
    if (!this.mesh.visible) return;
    this.mesh.scale.setScalar(radius);
    const { uTime, uRadius, uReveal, uFeed } = this.#material.uniforms;
    if (uTime) uTime.value = clock;
    if (uRadius) uRadius.value = radius;
    if (uReveal) uReveal.value = reveal;
    if (uFeed) uFeed.value = feed;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.#material.dispose();
  }
}
