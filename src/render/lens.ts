import {
  type BufferGeometry,
  Color,
  type CubeTexture,
  type Data3DTexture,
  Mesh,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three';
import { DISC_GLSL } from './black-hole.ts';
import type { Rgb } from './direction.ts';
import { NOISE_GLSL } from './noise.ts';
import { screenTriangle } from './soft-layer.ts';

const vertex = /* glsl */ `
varying vec3 vRay;
void main() {
  vec4 far = inverse(projectionMatrix * viewMatrix) * vec4(position.xy, 1.0, 1.0);
  vRay = far.xyz / far.w - cameraPosition;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Every ray of the picture, bent by one black hole or by two, on its way to a
 * disc, to a star, or to what is left of that star.
 *
 * Around a single hole the path is the exact one of `black-hole.ts`. There is no
 * exact one around two: the pulls are added, which is right far from both, and
 * close to either. The star lives in the shader too, because a mesh would hide
 * behind a hole. Its light does not: it goes around, and becomes a ring.
 */
const fragment = /* glsl */ `
#define TAU 6.28318531
${NOISE_GLSL}
uniform samplerCube uSky;
uniform float uTime, uSkyGain, uBound, uSeed, uJet;
/** Each hole: its centre, then its Schwarzschild radius, 0 when there is none. */
uniform vec4 uA, uB;
/** Each disc: how much gas feeds it, then its outer radius. */
uniform vec4 uDiscs;
/** Gas around the pair: inner radius, outer radius, light. */
uniform vec3 uRing;
/** The spiral a star falls along: its azimuth, its distance, radians for each e-fold. */
uniform vec3 uOrbit;
/** The star: half-length ahead and behind, in radians, half-width, half-height. */
uniform vec4 uBody;
/** A ball that holds the star. */
uniform vec4 uPrey;
/** 1 for a star that stays a ball, and can close over the hole. */
uniform float uRound;
/** The stream: angle of its head and of its tail, width, light. */
uniform vec4 uFlow;
uniform vec3 uCool, uWarm, uHot;
varying vec3 vRay;

${DISC_GLSL}

vec3 pull(vec3 d, vec3 v, float size) {
  vec3 h = cross(d, v);
  float r2 = dot(d, d);
  return d * (-1.5 * size * dot(h, h) / (r2 * r2 * sqrt(r2)));
}

vec3 gravity(vec3 p, vec3 v) {
  vec3 sum = pull(p - uA.xyz, v, uA.w);
  if (uB.w > 0.0) sum += pull(p - uB.xyz, v, uB.w);
  return sum;
}

/** How much a distant ray has turned, at s along its path past a hole. */
float bend(float s, float impact) {
  float r2 = impact * impact + s * s;
  return s * (3.0 * impact * impact + 2.0 * s * s) / (2.0 * impact * r2 * sqrt(r2));
}

/** The turn that the marched part of the path, from one distance to another, leaves out. */
vec3 beyond(vec4 hole, vec3 ray, vec2 span) {
  vec3 eye = cameraPosition - hole.xyz;
  float along = dot(eye, ray);
  vec3 closest = eye - ray * along;
  float b = length(closest);
  float impact = b / hole.w;
  float turn = 1.0 / impact - bend(along / hole.w, impact);
  turn -= bend((along + span.y) / hole.w, impact) - bend((along + span.x) / hole.w, impact);
  return -closest / b * clamp(turn, 0.0, 0.5);
}

/** Angle ahead of the star, within half a turn. */
float ahead(vec3 d) {
  return mod(atan(-d.z, d.x) - uOrbit.x + 0.5 * TAU, TAU) - 0.5 * TAU;
}

/** Offset from the spiral at that angle. */
float offset(float r, float angle) {
  return r - uOrbit.y * exp(-angle / uOrbit.z);
}

/** Away from the hole, up, and along the orbit, at the centre of the star. */
mat3 axes() {
  vec3 outward = vec3(cos(uOrbit.x), 0.0, -sin(uOrbit.x));
  return mat3(outward, vec3(0.0, 1.0, 0.0), vec3(outward.z, 0.0, -outward.x));
}

/** Distance to the star, about. \`local\` is where the point would be on a sphere. */
float body(vec3 d, float angle, out vec3 local) {
  float reach = angle > 0.0 ? uBody.x : uBody.y;
  local = vec3(offset(length(d.xz), angle) / uBody.z, d.y / uBody.w, angle / reach);
  float size = min(uBody.w, reach * uOrbit.y);
  if (uRound > 0.0) {
    local = mix(local, (d - uPrey.xyz) * axes() / uBody.zwz, uRound);
    size = mix(size, min(uBody.z, uBody.w), uRound);
  }
  return (length(local) - 1.0) * size;
}

/** Same currents and cells as in star.ts, in fewer lookups. */
vec3 surface(vec3 n, float mu) {
  vec3 p = n * 5.0 + uSeed;
  float t = uTime * 0.05;
  vec3 current = vec3(
    gradientNoise(p * 0.6 + vec3(t, 0.0, 3.1)),
    gradientNoise(p * 0.6 + vec3(7.3, t, 0.0)),
    gradientNoise(p * 0.6 + vec3(0.0, 1.9, t))) - 0.5;
  vec3 q = p + current * 1.5;
  float heat = 0.46 * cells(q + vec3(0.0, t * 1.3, 0.0)) + 0.24 * cells(q * 2.7 - vec3(t * 2.0, 0.0, 0.0))
    + 0.42 * fbm(q * 3.1 + t * 2.0) + 0.16 * pow(ridge(fbm(q * 0.9 - t)), 5.0);
  heat += 0.22 * (cells((p + current) * 7.0) - 0.47);
  vec3 color = mix(uCool, uWarm, smoothstep(0.12, 0.52, heat));
  color = mix(color, uHot, smoothstep(0.5, 0.95, heat));
  float power = mix(0.34, 1.25, smoothstep(0.16, 0.9, heat)) + 1.5 * pow(smoothstep(0.58, 1.0, heat), 2.0);
  float limb = 1.0 - 0.6 * (1.0 - pow(mu, 0.7));
  return color * mix(1.0, power, smoothstep(0.0, 0.45, mu)) * limb + uHot * 0.36 * (1.0 - smoothstep(0.0, 0.23, mu));
}

/** Light for each unit of length in the torn gas, and how much it hides. */
vec4 stream(vec3 d, float angle, out float away) {
  float r = length(d.xz);
  // Several turns pass at the same angle. Take the nearest.
  angle += TAU * floor((uOrbit.z * log(uOrbit.y / r) - angle) / TAU + 0.5);
  vec2 s = vec2(offset(r, angle), angle);
  float width = uFlow.z * clamp(pow(r / uOrbit.y, 0.7), 0.35, 1.7);
  float q = (s.x * s.x + 1.5 * d.y * d.y) / (width * width);
  away = (sqrt(q) - 1.6) * width;
  float window = smoothstep(uFlow.x, uFlow.x - 1.3, s.y) * smoothstep(uFlow.y, uFlow.y + 1.6, s.y);
  if (q > 7.0 || window <= 0.0) return vec4(0.0);
  // The gas runs along the spiral, so its threads do as well.
  vec3 lane = vec3(s.y * 1.5 - uTime * 1.3, vec2(s.x, d.y) / width * 1.5);
  float soft = fbm(lane + 9.0);
  float threads = pow(ridge(fbm(lane * vec3(0.8, 2.3, 2.3) + soft)), 5.0);
  float gas = window * exp(-q * mix(2.2, 0.75, soft)) * (0.16 + 0.5 * soft + 1.9 * threads);
  float cold = smoothstep(0.0, -4.5, s.y);
  float near = 1.0 - smoothstep(2.6, 7.0, r / uA.w);
  vec3 color = mix(uWarm, uHot, clamp(threads * 1.4, 0.0, 1.0));
  color = mix(color, vec3(1.0, 0.3, 0.09), 0.85 * cold);
  color = mix(color, vec3(1.0, 0.63, 0.3), 0.7 * near);
  return vec4(color * gas * uFlow.w * (1.0 + 0.4 * near), gas * 2.4);
}

/** The gas that circles both holes, ploughed into two arms. */
vec4 ring(vec3 hit) {
  float r = length(hit.xz);
  float band = smoothstep(uRing.x, uRing.x * 1.22, r) * (1.0 - smoothstep(uRing.x * 1.25, uRing.y, r));
  if (band <= 0.0) return vec4(0.0);
  float angle = atan(hit.z, hit.x) + uTime * 0.5 / pow(r, 1.5);
  vec3 p = vec3(cos(angle) * r * 1.1, r * 4.5, sin(angle) * r * 1.1);
  float gas = smoothstep(0.32, 0.7, fbm(p)) * (0.65 + 0.35 * sin(2.0 * angle + 5.0 * r));
  vec3 color = mix(vec3(0.8, 0.09, 0.01), vec3(1.0, 0.5, 0.17), gas * uRing.x / r);
  return vec4(color * band * gas * 1.5, band * gas * 0.75) * uRing.z;
}

vec3 trace(vec3 ray) {
  vec2 span = hitSphere(cameraPosition, ray, uBound);
  bool crosses = span.y > max(span.x, 0.0) && span.x < 1e8;
  span = crosses ? vec2(max(span.x, 0.0), span.y) : vec2(0.0);

  vec3 v = ray;
  vec3 light = vec3(0.0);
  float through = 1.0;
  bool captured = crosses;
  bool star = uBody.z > 0.004;
  bool gas = uFlow.w > 0.002;

  if (crosses) {
    vec3 p = cameraPosition + ray * (span.x + 0.2 * uA.w * dither(gl_FragCoord.xy));
    vec3 acceleration = gravity(p, v);
    int images = 0;

    for (int i = 0; i < STEPS; i++) {
      vec3 d = p - uA.xyz;
      float r = length(d) / uA.w;
      if (r < 1.0) break;
      float dt = max((r - 0.7) * 0.22, 0.06) * uA.w;
      if (uB.w > 0.0) {
        float other = length(p - uB.xyz) / uB.w;
        if (other < 1.0) break;
        dt = min(dt, max((other - 0.7) * 0.22, 0.06) * uB.w);
      }
      if (dot(p, p) > uBound * uBound * 1.01 && dot(p, v) > 0.0) { captured = false; break; }

      vec3 local;
      // Angles are slow to compute. Far from the star, a ball around it will do.
      float height = abs(d.y);
      float away = length(d - uPrey.xyz) - uPrey.w;
      bool near = star && away < 1.8 * uBody.w;
      bool level = gas && height < 3.0 * uFlow.z;
      float angle = near || level ? ahead(d) : 0.0;
      bool meets = false;
      if (star) {
        if (near) away = body(d, angle, local);
        dt = min(dt, max(away * (near ? 0.55 : 0.85), 0.14 * uBody.w + 0.012));
        meets = dt > away * 0.9;
        light += through * uWarm * dt * (0.34 * exp(-max(away, 0.0) / (0.13 * uBody.w)) + 0.04 * exp(-max(away, 0.0) / (0.5 * uBody.w)) * smoothstep(1.7, 0.3, away / uBody.w));
      }
      if (gas) {
        away = height - 2.7 * uFlow.z;
        vec4 glow = level ? stream(d, angle, away) : vec4(0.0);
        dt = min(dt, max(away * 0.85, 0.62 * uFlow.z));
        light += through * glow.rgb * dt;
        through *= exp(-glow.a * dt);
      }
      if (uJet > 0.002) {
        // Magnetic fields throw a little of the gas out, along the axis.
        float width = 0.07 + 0.13 * height;
        float beam = exp(-dot(d.xz, d.xz) / (width * width)) * smoothstep(1.5, 5.0, height / uA.w)
          * exp(-height * 0.42) * (1.0 - smoothstep(0.55, 0.95, height / uBound));
        light += through * vec3(0.42, 0.62, 1.0) * beam * uJet * dt
          * (0.5 + 1.1 * fbm(vec3(d.xz * 3.0, height * 1.8 - uTime * 5.0)));
      }

      v += acceleration * dt * 0.5;
      vec3 next = p + v * dt;
      if (meets && body(next - uA.xyz, ahead(next - uA.xyz), local) < 0.0) {
        // Somewhere along this step the ray met the star.
        vec3 outside = p;
        for (int k = 0; k < 6; k++) {
          vec3 middle = 0.5 * (outside + next);
          if (body(middle - uA.xyz, ahead(middle - uA.xyz), local) < 0.0) next = middle;
          else outside = middle;
        }
        body(next - uA.xyz, ahead(next - uA.xyz), local);
        vec3 hit = next - uA.xyz;
        vec3 outward = normalize(vec3(hit.x, 0.0, hit.z));
        vec3 onward = vec3(outward.z, 0.0, -outward.x);
        float reach = (local.z > 0.0 ? uBody.x : uBody.y) * uOrbit.y;
        vec3 n = normalize(outward * local.x / uBody.z + vec3(0.0, local.y / uBody.w, 0.0) + onward * local.z / reach);
        if (uRound > 0.0) n = normalize(mix(n, axes() * normalize(local), uRound));
        light += through * surface(normalize(local), clamp(-dot(n, normalize(v)), 0.0, 1.0));
        through = 0.0;
        break;
      }
      if (p.y * next.y < 0.0) {
        vec3 hit = mix(p, next, p.y / (p.y - next.y));
        vec3 direction = normalize(v);
        // Each half-turn around a hole gives an image about 20 times thinner.
        float share = images++ < 3 ? 1.0 : 0.15;
        vec4 glow = disc((hit - uA.xyz) / uA.w, direction, uDiscs.x, uDiscs.y);
        light += through * glow.rgb * share;
        through *= 1.0 - glow.a;
        if (uB.w > 0.0) {
          glow = disc((hit - uB.xyz) / uB.w, direction, uDiscs.z, uDiscs.w);
          light += through * glow.rgb * share;
          through *= 1.0 - glow.a;
        }
        if (uRing.z > 0.002) {
          glow = ring(hit);
          light += through * glow.rgb * share;
          through *= 1.0 - glow.a;
        }
      }
      if (through < 0.01) break;
      p = next;
      acceleration = gravity(p, v);
      v += acceleration * dt * 0.5;
    }
  }
  if (captured || through < 0.01) return light;
  v = normalize(v) + beyond(uA, ray, span);
  if (uB.w > 0.0) v += beyond(uB, ray, span);
  return light + textureCube(uSky, normalize(v)).rgb * uSkyGain * through;
}

/** Light that circles a hole before it escapes makes a ring thinner than a pixel. */
bool thin(vec4 hole, vec3 ray) {
  return hole.w > 0.0 && abs(length(cross(cameraPosition - hole.xyz, ray)) / hole.w - 2.7) < 0.35;
}

const vec2 SPREAD[4] = vec2[4](
  vec2(0.38, 0.12), vec2(-0.12, 0.38), vec2(-0.38, -0.12), vec2(0.12, -0.38));

void main() {
  vec3 right = dFdx(vRay);
  vec3 up = dFdy(vRay);
  vec3 ray = normalize(vRay);
  int rays = thin(uA, ray) || thin(uB, ray) ? 4 : 1;
  vec3 color = vec3(0.0);
  for (int i = 0; i < rays; i++) {
    vec2 shift = rays > 1 ? SPREAD[i] : vec2(0.0);
    color += trace(normalize(vRay + shift.x * right + shift.y * up));
  }
  gl_FragColor = vec4(color / float(rays), 1.0);
}`;

export interface Hole {
  x: number;
  z: number;
  /** Schwarzschild radius. */
  size: number;
  feed: number;
  /** Outer radius of the disc, in Schwarzschild radii. */
  reach: number;
}

/** A star on its way down, or what a hole has made of it. */
export interface Prey {
  angle: number;
  distance: number;
  winding: number;
  /** Half-lengths along the orbit, in radians. */
  ahead: number;
  behind: number;
  width: number;
  height: number;
  /** 0 for a star bent along its orbit, 1 for a ball. */
  round?: number;
  /** Angles between which the stream runs, its width and its light. */
  head: number;
  tail: number;
  stream: number;
  glow: number;
  colors: readonly [Rgb, Rgb, Rgb];
  seed: number;
}

export interface Lensed {
  clock: number;
  holes: readonly [Hole, Hole?];
  prey?: Prey;
  ring?: readonly [inner: number, outer: number, gain: number];
  jet?: number;
  /** Radius outside of which there is only the sky. */
  bound: number;
}

/** The whole picture, seen through the gravity of one or two black holes. */
export class Lens {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #u = {
    uTime: { value: 0 },
    uBound: { value: 1 },
    uSeed: { value: 0 },
    uJet: { value: 0 },
    uA: { value: new Vector4() },
    uB: { value: new Vector4() },
    uDiscs: { value: new Vector4() },
    uRing: { value: new Vector3() },
    uOrbit: { value: new Vector3() },
    uBody: { value: new Vector4() },
    uPrey: { value: new Vector4() },
    uRound: { value: 0 },
    uFlow: { value: new Vector4() },
    uCool: { value: new Color() },
    uWarm: { value: new Color() },
    uHot: { value: new Color() },
  };

  constructor(noise: Data3DTexture, sky: CubeTexture, steps: number, skyGain: number) {
    this.mesh = new Mesh(
      screenTriangle(),
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        defines: { STEPS: steps },
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uNoise: { value: noise },
          uSky: { value: sky },
          uSkyGain: { value: skyGain },
          ...this.#u,
        },
      }),
    );
    // It draws the sky as well: everything else goes over it.
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }

  update({ clock, holes: [a, b], prey, ring, jet = 0, bound }: Lensed) {
    const u = this.#u;
    u.uTime.value = clock;
    u.uBound.value = bound;
    u.uJet.value = jet;
    u.uA.value.set(a.x, 0, a.z, a.size);
    u.uB.value.set(b?.x ?? 0, 0, b?.z ?? 0, b?.size ?? 0);
    u.uDiscs.value.set(a.feed, a.reach, b?.feed ?? 0, b?.reach ?? 0);
    u.uRing.value.set(...(ring ?? [1, 2, 0]));
    if (!prey) {
      u.uBody.value.set(1, 1, 0, 0);
      u.uFlow.value.set(0, 0, 1, 0);
      return;
    }
    const [cool, warm, hot] = prey.colors;
    u.uSeed.value = prey.seed;
    u.uOrbit.value.set(prey.angle, prey.distance, prey.winding);
    u.uBody.value.set(prey.ahead, prey.behind, prey.width, prey.height);
    u.uPrey.value.set(
      prey.distance * Math.cos(prey.angle),
      0,
      -prey.distance * Math.sin(prey.angle),
      Math.max(prey.width, prey.height, 1.1 * prey.distance * Math.max(prey.ahead, prey.behind)),
    );
    u.uRound.value = prey.round ?? 0;
    u.uFlow.value.set(prey.head, prey.tail, prey.stream, prey.glow);
    u.uCool.value.setRGB(...cool);
    u.uWarm.value.setRGB(...warm);
    u.uHot.value.setRGB(...hot);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
