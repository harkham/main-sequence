import {
  AdditiveBlending,
  BackSide,
  Color,
  type Data3DTexture,
  DoubleSide,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
} from 'three';
import { lerp } from '../core/physics.ts';
import { KINDS, type PlanetLook, planetOf, RINGS } from '../core/planet.ts';
import { random } from '../core/random.ts';
import { NOISE_GLSL } from './noise.ts';
import { PLUNGE_GLSL } from './plunge.ts';

const MARKS = 44;

/** The rings, and how much light they stop. Shared with the shadow on the ground. */
const RING_GLSL = /* glsl */ `
/** Inner edge, outer edge, place in the noise, density. No rings when it is 0. */
uniform vec4 uRing;
float ringAt(float r) {
  float across = (r - uRing.x) / max(uRing.y - uRing.x, 1e-3);
  if (uRing.w <= 0.0 || across < 0.0 || across > 1.0) return 0.0;
  float broad = gradientNoise(vec3(r * 9.0, uRing.z, 1.7));
  float fine = gradientNoise(vec3(r * 47.0, uRing.z, 5.3));
  float body = smoothstep(0.24, 0.62, broad) * (0.55 + 0.9 * fine);
  // Two moons keep a lane clear.
  float lanes = smoothstep(0.012, 0.035, abs(across - 0.66)) * smoothstep(0.006, 0.02, abs(across - 0.27));
  float edges = smoothstep(0.0, 0.05, across) * (1.0 - smoothstep(0.93, 1.0, across));
  return clamp(body * lanes * edges, 0.0, 1.0) * uRing.w;
}`;

/**
 * The ground and the clouds of any planet, in its own frame: the poles are on the y
 * axis. The same function draws the small globes around a star and the portraits.
 */
const WORLD_GLSL = /* glsl */ `
${NOISE_GLSL}
${RING_GLSL}
uniform int uKind;
uniform float uSeed, uClock;
/** Four colours, then four numbers from 0 to 1. Each family reads them its own way. */
uniform vec3 uTint[4];
uniform vec4 uForm;
/** Colour of the light in the air, and how thick it is. */
uniform vec4 uAir;
/** Craters, storms or lakes: a direction, and a radius. The largest come first. */
uniform vec4 uMarks[${MARKS}];

struct Ground {
  vec3 color;
  /** Light of its own, by day and by night. */
  vec3 glow;
  /** Light that only shows at night. */
  vec3 night;
  /** In radii of the planet. */
  float height;
  float shine;
  /** How much the edge of the disc darkens: a deep air has no hard ground. */
  float depth;
  vec4 cloud;
};

/** 1 when a pixel can show the finest detail, 0 when it would only shimmer. */
float keen;

vec2 texel(vec3 p) { return textureLod(uNoise, p, 0.0).bg; }

/**
 * Noise through a cubic spline: up close, the grid of a stretched texture shows in the
 * slopes. Eight lookups, because the hardware already blends the texels two by two.
 * In a loop, or a compiler copies them to each of the places that call this.
 */
vec2 spread(vec3 p) {
  vec3 q = p * 8.0 - 0.5;
  vec3 i = floor(q), f = q - i, r = 1.0 - f;
  vec3 a = r * r * r / 6.0, d = f * f * f / 6.0;
  vec3 b = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f);
  vec3 low = a + b, high = 1.0 - low;
  vec3 from = (i - 0.5 + b / low) / 64.0, to = (i + 1.5 + d / high) / 64.0;
  vec2 sum = vec2(0.0);
  for (int k = 0; k < 8; k++) {
    vec3 side = vec3(k & 1, (k >> 1) & 1, k >> 2);
    vec3 weight = mix(low, high, side);
    sum += weight.x * weight.y * weight.z * texel(mix(from, to, side));
  }
  return sum;
}
/** Gradient noise. The spline flattens its peaks a little. */
float spline(vec3 p) { return 0.5 + 1.12 * (spread(p).x - 0.5); }
/** Distance to the closest of a few points in each cell. */
float pits(vec3 p) { return 1.0 - spread(p).y; }

/** Out of line with the grid, so that two octaves never share an axis. */
const mat3 ASKEW = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

float smoothNoise(vec3 p) {
  return 0.8 * spline(p) + 0.2 * texel(ASKEW * p * 0.514 + 0.64).x;
}

/** Turns the ground around a mark, like cream in a cup. */
vec3 swirl(vec3 p, vec4 mark, float turn) {
  float d = distance(p, mark.xyz) / mark.w;
  if (d > 3.0) return p;
  float a = turn * exp(-d * d);
  return p * cos(a) + cross(mark.xyz, p) * sin(a) + mark.xyz * dot(mark.xyz, p) * (1.0 - cos(a));
}

float relief(vec3 p) {
  vec3 q = p + 1.3 * smoothNoise(p * 1.65);
  vec3 fine = ASKEW * q * 3.7;
  return 0.8 * spline(q) + 0.2 * spline(fine) + 0.05 * keen * (ridge(texel(ASKEW * fine * 0.325).x) - 0.7);
}

/** The same, worn down by wind or by time. */
float hills(vec3 p) {
  return 0.86 * spline(p + 0.8 * smoothNoise(p * 1.3)) + 0.14 * spline(ASKEW * p * 4.3);
}

/** Height of a crater at d radii from its centre, in crater radii. */
float bowl(float d) {
  return d < 1.0 ? mix(-0.34, 0.2, smoothstep(0.45, 1.0, d)) : 0.2 * exp(-(d - 1.0) * 5.0);
}

/** Clouds that thicken and roll up around a few cyclones. */
float weather(vec3 p, float cover) {
  for (int i = 0; i < 4; i++) {
    float d = distance(p, uMarks[i].xyz) / uMarks[i].w;
    // Its eye is clear.
    cover += 0.13 * exp(-d * d) - 0.3 * exp(-90.0 * d * d);
    p = swirl(p, uMarks[i], 3.6);
  }
  vec3 q = p * vec3(1.7, 3.0, 1.7) + uSeed * 1.7 + vec3(0.011 * uClock, 0.0, 0.004 * uClock);
  float n = smoothNoise(q + 1.1 * smoothNoise(q * 1.4)) + 0.3 * (texel(ASKEW * q * 0.4125).x - 0.5);
  n += 0.16 * keen * (fbm(q.zxy * 7.1) - 0.5);
  return smoothstep(0.6 - cover, 0.84 - cover, n);
}

void wet(vec3 p, inout Ground g) {
  bool ocean = uKind == 1;
  float h = relief(p * (ocean ? 2.3 : 1.9) + uSeed);
  float sea = ocean ? mix(0.6, 0.66, uForm.x) : mix(0.47, 0.55, uForm.x);
  float land = smoothstep(sea, sea + 0.008, h);
  float shallow = smoothstep(sea - (ocean ? 0.2 : 0.11), sea, h);
  vec3 water = mix(uTint[0], uTint[1], shallow * shallow * shallow);
  float dry = fbm(p * 1.7 + uSeed + 31.0) + 0.5 * (0.5 - abs(abs(p.y) - 0.35));
  vec3 ground = ocean ? uTint[2] : mix(uTint[2], uTint[3], smoothstep(0.52, 0.72, dry));
  ground = mix(ground * 0.62, ground * 1.12, smoothstep(sea, sea + 0.13, h));
  ground = mix(uTint[ocean ? 2 : 3] * 1.15, ground, smoothstep(sea, sea + 0.022, h));
  float high = smoothstep(sea + 0.17, sea + 0.21, h + 0.1 * p.y * p.y);
  ground = mix(ground, vec3(0.86, 0.9, 0.95), high);
  // Frost reaches further on land than on water.
  float cap = mix(0.74, 1.12, uForm.y);
  float frost = smoothstep(cap, cap + 0.03, abs(p.y) + 0.7 * (h - 0.5) + 0.05 * land);
  g.color = mix(mix(water, ground, land), vec3(0.82, 0.88, 0.94), frost);
  g.height = 0.15 * max(h - sea, 0.0) * land + 0.004 * frost;
  g.shine = (1.0 - land) * (1.0 - frost);
  float cover = ocean ? mix(0.03, 0.13, uForm.z) : mix(0.0, 0.1, uForm.z);
  g.cloud = vec4(vec3(0.93, 0.96, 1.0), weather(p, cover));
  if (!ocean) {
    // Someone lives there.
    float town = smoothstep(0.5, 0.62, fbm(p * 4.0 + uSeed + 57.0)) * land * (1.0 - frost) * (1.0 - high);
    float lamps = smoothstep(0.62, 0.86, cells(p * 34.0)) * keen + 0.13 * (1.0 - keen);
    g.night = vec3(1.0, 0.62, 0.25) * town * lamps * 1.5;
  }
}

/** Belts and zones, sheared by the wind. Returns their tone, around 0.5. */
float belts(vec3 p, float count, float rough, out float lat) {
  vec3 q = vec3(p.x * 1.9, p.y * 4.6, p.z * 1.9) + uSeed;
  q.xz += 0.01 * uClock;
  float large = smoothNoise(q + 1.6 * smoothNoise(q * 1.3 + 7.0)) - 0.5;
  float small = fbm(vec3(p.x * 5.0, p.y * 17.0, p.z * 5.0) + uSeed + 2.6 * large) - 0.5;
  lat = p.y + rough * (0.2 * large + 0.1 * keen * small);
  float wide = gradientNoise(vec3(uSeed, lat * count, 2.1));
  float narrow = gradientNoise(vec3(uSeed + 3.7, lat * count * 2.9, 6.3));
  return 0.5 + 1.25 * (wide - 0.5) + 0.75 * (narrow - 0.5) + 0.35 * rough * small;
}

vec2 rotate(vec2 p, float a) {
  return vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a));
}

/** 0 to 1 inside an oval storm, with its rim in \`edge\` and its winding clouds in \`arms\`. */
float storm(vec3 p, vec4 mark, float stretch, out float edge, out float arms) {
  vec3 east = normalize(vec3(mark.z, 0.0, -mark.x));
  vec3 north = cross(mark.xyz, east);
  vec2 at = vec2(dot(p, east) / stretch, dot(p, north)) / mark.w;
  float d = length(at);
  edge = 0.0;
  arms = 0.0;
  if (d > 1.9 || dot(p, mark.xyz) < 0.0) return 0.0;
  // They wind towards the middle.
  arms = spline(vec3(rotate(at, 4.2 * d - 0.03 * uClock) * vec2(1.5, 0.7), uSeed + mark.x)) - 0.5;
  edge = smoothstep(0.42, 0.0, abs(d - 1.16 - 0.35 * arms));
  return smoothstep(1.12, 0.6, d + 0.9 * arms);
}

void giant(vec3 p, inout Ground g) {
  bool hot = uKind == 9, frozen = uKind == 3;
  // The gas has to go around the storms.
  vec3 q = p;
  for (int i = 0; i < 7; i++) q = swirl(q, uMarks[i], i == 0 ? 1.6 : 2.2);
  float lat;
  float count = frozen ? mix(1.6, 3.2, uForm.x) : mix(3.4, 7.5, uForm.x);
  float tone = belts(q, count, frozen ? 0.35 : mix(0.5, 1.15, uForm.z), lat);
  if (frozen) tone = mix(0.5, tone, 0.62);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.24, 0.5, tone));
  g.color = mix(g.color, uTint[2], smoothstep(0.47, 0.76, tone));
  // Threads of cloud, drawn out along the belts.
  float threads = fbm(vec3(q.x * 2.1, lat * 27.0, q.z * 2.1) + uSeed);
  g.color *= 0.84 + 0.32 * mix(0.5, threads, keen);
  g.color = mix(g.color, uTint[frozen ? 1 : 0] * 0.8, 0.55 * smoothstep(0.72, 0.98, abs(p.y)));
  if (frozen) {
    float cirrus = smoothstep(0.6, 0.74, fbm(vec3(q.x * 1.6, q.y * 15.0, q.z * 1.6) + uSeed + 11.0));
    g.color = mix(g.color, vec3(0.92, 0.97, 1.0), 0.55 * cirrus * keen);
  }
  float edge, arms;
  if (uForm.y > 0.3) {
    float eye = storm(p, uMarks[0], 1.75, edge, arms);
    // On a cold giant, white clouds pile up along one side of the hollow.
    vec3 rim = frozen ? vec3(0.92, 0.97, 1.0) : uTint[2] * 1.06;
    g.color = mix(g.color, uTint[3] * (1.0 + 2.2 * arms), (frozen ? 0.6 : 0.85) * eye);
    g.color = mix(g.color, rim, edge * (frozen ? 0.7 * smoothstep(0.0, 0.8, (uMarks[0].y - p.y) / uMarks[0].w) : 0.6));
  }
  for (int i = 1; i < 7 && !frozen; i++) {
    float eye = storm(p, uMarks[i], 1.35, edge, arms);
    vec3 pearl = hot ? uTint[1] : mix(uTint[2], vec3(1.0), 0.3);
    g.color = mix(g.color, uTint[hot ? 0 : 1] * 0.8, 0.5 * edge);
    g.color = mix(g.color, pearl * (0.95 + 1.6 * arms), 0.8 * eye);
  }
  g.depth = 1.0;
  if (hot) {
    // The heat below shows between the belts.
    float gap = smoothstep(0.5, 0.2, tone) * (0.35 + 1.3 * smoothstep(0.42, 0.7, threads));
    g.glow = mix(uTint[3] * vec3(0.5, 0.22, 0.2), uTint[3] * 1.5, gap * gap) * gap;
  }
}

void lava(vec3 p, inout Ground g) {
  vec3 q = p * 1.7 + uSeed;
  float warp = smoothNoise(q * 1.3 + 9.0);
  float h = hills(q * 1.4);
  float rift = pow(ridge(smoothNoise(q * 1.15 + warp * 1.1)), 26.0);
  float crack = pow(ridge(fbm(q * 3.1 + warp * 2.0)), 20.0) * keen;
  float lake = 0.0;
  for (int i = 0; i < 7; i++)
    lake = max(lake, smoothstep(1.0, 0.8, distance(p, uMarks[i].xyz) / uMarks[i].w + 1.6 * (warp - 0.5)));
  // A skin forms on the lakes, and tears where it flows.
  float tears = pow(ridge(spline(ASKEW * p * 5.5 + uSeed + 1.6 * warp + vec3(0.02 * uClock, 0.0, 0.0))), 7.0);
  float heat = clamp(max(max(rift, 0.75 * crack * smoothstep(0.4, 0.6, warp)), lake * (0.24 + 0.7 * tears)), 0.0, 1.0);
  heat *= mix(0.55, 1.1, uForm.x);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.42, 0.66, h));
  g.glow = mix(uTint[2] * 1.5, uTint[3] * 1.9, smoothstep(0.45, 1.0, heat)) * smoothstep(0.05, 0.6, heat);
  // The ground around it glows dimly.
  g.glow += uTint[2] * 0.12 * pow(ridge(smoothNoise(q * 1.15 + warp * 1.1)), 6.0);
  g.height = 0.16 * h - 0.02 * heat;
  g.shine = 0.1;
}

void desert(vec3 p, inout Ground g) {
  vec3 q = p * 1.8 + uSeed;
  float h = relief(q);
  float plains = smoothNoise(p * 1.25 + uSeed + 23.0);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.4, 0.53, plains + 0.3 * (h - 0.5)));
  g.color = mix(g.color, uTint[2], smoothstep(0.5, 0.68, h));
  // Layers of rock along the slopes, dunes in the plains.
  g.color *= 0.9 + 0.2 * keen * smoothstep(0.3, 0.7, gradientNoise(vec3(h * 30.0, uSeed, 3.0) + 1.5 * p));
  float dunes = sin(70.0 * p.y + 26.0 * smoothNoise(p * 2.2 + uSeed));
  float sand = smoothstep(0.53, 0.45, h) * keen;
  float canyon = pow(ridge(smoothNoise(p * 1.1 + uSeed + 41.0 + 0.25 * h)), 30.0) * smoothstep(0.35, 0.7, uForm.z);
  g.color *= 1.0 - 0.4 * canyon;
  g.height = 0.115 * h + 0.0016 * dunes * sand - 0.025 * canyon;
  for (int i = 0; i < 5; i++) g.height += 0.45 * uMarks[i].w * bowl(distance(p, uMarks[i].xyz) / uMarks[i].w);
  float cap = mix(0.86, 1.02, uForm.y);
  g.color = mix(g.color, uTint[3], smoothstep(cap, cap + 0.03, abs(p.y) + 0.5 * (h - 0.5)));
  float dust = smoothNoise(p * vec3(1.2, 2.6, 1.2) + uSeed + vec3(0.02 * uClock, 0.0, 0.0));
  g.cloud = vec4(uTint[2] * 1.1, 0.5 * smoothstep(0.56, 0.74, dust));
}

void ice(vec3 p, inout Ground g) {
  vec3 q = p * 1.6 + uSeed;
  float warp = smoothNoise(q * 0.9 + 5.0);
  float h = hills(q);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.36, 0.56, h));
  g.color = mix(g.color, uTint[2], smoothstep(0.52, 0.7, warp + 0.5 * (h - 0.5)));
  // The tides break the shell. Water rises, and leaves its salt along the cracks.
  float wide = pow(ridge(smoothNoise(q * 0.85 + 0.9 * warp)), 40.0);
  float cross = pow(ridge(smoothNoise(q.zxy * 1.25 + 0.7 * warp + 17.0)), 46.0);
  float fine = pow(ridge(fbm(q.yzx * 2.7 + 1.1 * warp + 3.0)), 24.0) * keen;
  float crack = clamp(max(wide, 0.85 * cross) + 0.5 * fine, 0.0, 1.0) * mix(0.55, 1.0, uForm.x);
  float stain = smoothstep(0.5, 0.75, fbm(q * 0.8 + 29.0)) * mix(0.0, 0.45, uForm.y);
  g.color = mix(g.color, uTint[3], clamp(0.85 * crack + stain, 0.0, 0.92));
  g.height = 0.12 * h - 0.012 * crack;
  for (int i = 10; i < 14; i++) g.height += 0.3 * uMarks[i].w * bowl(distance(p, uMarks[i].xyz) / uMarks[i].w);
  g.shine = 0.35;
}

void rock(vec3 p, inout Ground g) {
  float plains = smoothNoise(p * 1.15 + uSeed);
  float h = 0.75 * spline(p * 3.1 + uSeed) + 0.25 * spline(ASKEW * p * 8.7 + uSeed);
  g.height = 0.09 * h + 0.009 * keen * spline(p.zxy * 27.0 + uSeed);
  float young = 0.0;
  for (int i = 0; i < ${MARKS}; i++) {
    vec4 m = uMarks[i];
    float d = distance(p, m.xyz) / m.w;
    if (d > 9.0) continue;
    // The widest are shallow for their size.
    if (d < 3.0) g.height += 0.8 * m.w / (1.0 + 3.0 * m.w) * bowl(d);
    // A few are young enough to keep the dust they threw out.
    if (i > 4 && i < 9) {
      vec3 away = normalize(p - m.xyz * dot(p, m.xyz) + 1e-4);
      float rays = smoothstep(0.42, 0.66, gradientNoise(away * 3.4 + m.xyz * 9.0));
      young = max(young, (smoothstep(1.5, 0.7, d) + rays) * exp(-0.36 * d));
    }
  }
  g.height += 0.017 * bowl(pits(p * 6.0 + uSeed) / 0.4) + 0.007 * keen * bowl(pits(ASKEW * p * 14.0 + uSeed) / 0.42);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.42, 0.54, plains + 0.25 * (h - 0.5)));
  g.color = mix(g.color, uTint[3], 0.35 * smoothstep(0.5, 0.7, fbm(p * 1.4 + uSeed + 13.0)));
  g.color *= 0.8 + 0.4 * h;
  g.color = mix(g.color, uTint[2], clamp(young, 0.0, 0.85));
}

void overcast(vec3 p, inout Ground g) {
  // One wind blows around the whole planet, faster at the equator: the clouds form a V.
  float back = 1.5 * p.y * p.y;
  vec3 q = vec3(p.x * cos(back) - p.z * sin(back), p.y, p.x * sin(back) + p.z * cos(back));
  for (int i = 0; i < 3; i++) q = swirl(q, uMarks[i], 2.2);
  q = q * vec3(1.0, 2.7, 1.0) + uSeed + vec3(0.012 * uClock, 0.0, 0.0);
  float warp = smoothNoise(q * 1.2);
  float n = smoothNoise(q + 2.0 * warp) + 0.12 * keen * (fbm(q * 5.0 + 3.0 * warp) - 0.5);
  g.color = mix(uTint[0], uTint[1], smoothstep(0.34, 0.52, n));
  g.color = mix(g.color, uTint[2], smoothstep(0.5, 0.68, n));
  g.height = 0.05 * n;
  g.depth = 0.8;
}

Ground survey(vec3 p) {
  Ground g = Ground(vec3(0.0), vec3(0.0), vec3(0.0), 0.0, 0.0, 0.0, vec4(0.0));
  if (uKind < 2) wet(p, g);
  else if (uKind == 2 || uKind == 3 || uKind == 9) giant(p, g);
  else if (uKind == 4) lava(p, g);
  else if (uKind == 5) desert(p, g);
  else if (uKind == 6) ice(p, g);
  else if (uKind == 7) rock(p, g);
  else overcast(p, g);
  return g;
}

/**
 * \`p\` is a point of the unit sphere, \`eye\` the direction of the camera and \`sun\` that
 * of the star, all in the frame of the planet. A large star has a soft night.
 */
vec3 shade(vec3 p, vec3 eye, vec3 sun, vec3 light, float softness, float ambient) {
  float pixel = max(length(dFdx(p)), length(dFdy(p)));
  keen = 1.0 - smoothstep(0.004, 0.022, pixel);
  float facing = clamp(dot(p, eye), 0.0, 1.0);
  float high = dot(p, sun);
  float bumped = high;
  vec3 towards = sun - p * high;
  float away = max(0.0036, 1.3 * pixel);
  Ground g;
  // Only the slope towards the star changes the light, so one more look is enough.
  for (int look = 0; look < 2; look++) {
    Ground here = survey(look == 0 ? p : normalize(p + away * normalize(towards)));
    if (look == 0) {
      g = here;
      if (g.depth >= 1.0) break;
    } else {
      float rise = (here.height - g.height) / away;
      bumped = (high - rise * length(towards)) / sqrt(1.0 + rise * rise);
    }
  }
  float soft = smoothstep(-0.18, 0.85, high);
  float day = mix(max(0.0, bumped) * smoothstep(-0.04, 0.12, high), soft * (1.0 + bumped - high), softness);
  float above = mix(max(0.0, high), soft, softness);
  // The rings stand between the ground and the star.
  if (uRing.w > 0.0 && p.y * sun.y < 0.0) {
    vec3 hit = p - sun * (p.y / sun.y);
    float shadow = 1.0 - 0.8 * ringAt(length(hit.xz));
    day *= shadow;
    above *= shadow;
  }
  // Low light crosses more air, and turns red.
  vec3 low = mix(vec3(1.0), vec3(1.0, 0.52, 0.3), 0.75 * min(1.0, uAir.w) * (1.0 - smoothstep(0.0, 0.3, high)) * (1.0 - softness));
  vec3 color = g.color * (ambient + day * light * low);
  color += uAir.rgb * 0.2 * uAir.w * g.shine * pow(clamp(1.0 - facing, 0.0, 1.0), 2.0) * light * above;
  vec3 middle = normalize(sun + eye);
  color += light * low * g.shine * smoothstep(0.0, 0.1, high) * (0.42 * pow(max(0.0, dot(p, middle)), 110.0) + 0.1 * pow(max(0.0, dot(p, middle)), 14.0));
  color += g.glow + g.night * (1.0 - smoothstep(-0.2, 0.06, high));
  color = mix(color, g.cloud.rgb * (ambient + above * light * low), g.cloud.a * 0.94);
  color *= mix(1.0, 0.3 + 0.7 * pow(facing, 0.42), g.depth);
  float rim = pow(1.0 - facing, 3.0);
  color += uAir.rgb * light * low * uAir.w * rim * (0.05 + 0.9 * smoothstep(-0.35, 0.5, high));
  return color;
}`;

/** How large the marks of each family are: the largest, the smallest, and how rare the large ones. */
const SIZES: Partial<Record<PlanetLook['kind'], readonly [number, number]>> = {
  terra: [0.24, 0.1],
  ocean: [0.32, 0.12],
  gas: [0.26, 0.035],
  'frozen-giant': [0.24, 0.03],
  ember: [0.2, 0.04],
  lava: [0.34, 0.07],
  desert: [0.26, 0.05],
  ice: [0.3, 0.05],
  rock: [0.36, 0.045],
  cloud: [0.6, 0.3],
};

function marksOf({ kind, seed }: PlanetLook) {
  const next = random(Math.round(seed * 1e6));
  const [large, small] = SIZES[kind] ?? [0.3, 0.05];
  const giant = kind === 'gas' || kind === 'frozen-giant' || kind === 'ember';
  return Array.from({ length: MARKS }, (_, i) => {
    // Storms keep to the middle latitudes. Everything else falls anywhere.
    const side = next() < 0.5 ? -1 : 1;
    const y = giant ? side * lerp(0.2, 0.62, next()) : 2 * next() - 1;
    const angle = 2 * Math.PI * next();
    const across = Math.sqrt(1 - y * y);
    // Beside its great storm, a giant only has small ones.
    const rank = giant ? (i === 0 ? 0 : 0.55 + 0.03 * i) : (i / (MARKS - 1)) ** 0.7;
    const size = large * (small / large) ** Math.min(1, rank);
    return new Vector4(across * Math.cos(angle), y, across * Math.sin(angle), size);
  });
}

/** What a shader needs to draw this planet, and nothing about its size. */
export class PlanetSkin {
  readonly uniforms = {
    uNoise: { value: null as Data3DTexture | null },
    uKind: { value: 0 },
    uSeed: { value: 0 },
    uClock: { value: 0 },
    uTint: { value: Array.from({ length: 4 }, () => new Color()) },
    uForm: { value: new Vector4() },
    uAir: { value: new Vector4() },
    uMarks: { value: Array.from({ length: MARKS }, () => new Vector4(0, 1, 0, 0.01)) },
    uRing: { value: new Vector4() },
    uRingColor: { value: new Color() },
    /** From the frame of the mesh to that of the planet. */
    uPoles: { value: new Matrix3() },
    /** Both in the frame of the planet. */
    uSun: { value: new Vector3(0, 0, 1) },
    uEye: { value: new Vector3(0, 0, 9) },
  };
  /** From the frame of the planet to that of the mesh. */
  readonly pose = new Matrix4();
  readonly #turn = new Matrix4();
  #login = '';
  look = planetOf('');

  constructor(noise: Data3DTexture) {
    this.uniforms.uNoise.value = noise;
  }

  wear(login: string) {
    if (login === this.#login) return;
    this.#login = login;
    const look = planetOf(login);
    this.look = look;
    const u = this.uniforms;
    u.uKind.value = KINDS.indexOf(look.kind);
    u.uSeed.value = look.seed;
    for (const [i, color] of look.colors.entries()) u.uTint.value[i]?.set(color);
    u.uForm.value.set(...look.form);
    const air = new Color(look.air.color);
    u.uAir.value.set(air.r, air.g, air.b, look.air.depth);
    u.uMarks.value = marksOf(look);
    const { rings } = look;
    u.uRing.value.set(rings?.inner ?? 1, rings?.outer ?? 1, look.seed * 0.37, rings?.density ?? 0);
    if (rings) u.uRingColor.value.set(rings.color);
  }

  /** `sun` and `eye` are where the star and the camera are, in the frame of the mesh. */
  turn(clock: number, sun: Vector3, eye: Vector3) {
    const { look, uniforms: u } = this;
    this.pose
      .makeRotationZ(look.roll)
      .multiply(this.#turn.makeRotationX(look.lean))
      .multiply(this.#turn.makeRotationY(clock * look.spin));
    // The inverse of a rotation is its transpose.
    u.uPoles.value.setFromMatrix4(this.pose).transpose();
    u.uSun.value.copy(sun).normalize().applyMatrix3(u.uPoles.value);
    u.uEye.value.copy(eye).applyMatrix3(u.uPoles.value);
    u.uClock.value = clock * 8;
  }
}

/** A flat ring in the plane of the equator, to add to the mesh of the globe. */
export class PlanetRing {
  static readonly geometry = new RingGeometry(1.2, RINGS, 160, 1).rotateX(-Math.PI / 2);
  readonly mesh: Mesh<RingGeometry, ShaderMaterial>;
  readonly #skin: PlanetSkin;

  /** `light` multiplies its colour, and `gain` its opacity. */
  constructor(skin: PlanetSkin, light: { value: Color }, gain: { value: number }) {
    this.#skin = skin;
    const { uNoise, uRing, uRingColor, uSun, uEye } = skin.uniforms;
    this.mesh = new Mesh(
      PlanetRing.geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: { uNoise, uRing, uRingColor, uSun, uEye, uLight: light, uGain: gain },
        vertexShader: /* glsl */ `
varying vec3 vPlace;
void main() {
  vPlace = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: /* glsl */ `
${NOISE_GLSL}
${RING_GLSL}
uniform vec3 uSun, uEye, uLight, uRingColor;
uniform float uGain;
varying vec3 vPlace;
void main() {
  float density = ringAt(length(vPlace));
  // The planet hides the star from a part of them.
  float along = dot(vPlace, uSun);
  float aside = length(vPlace - uSun * along);
  float lit = along > 0.0 ? 1.0 : smoothstep(0.96, 1.06, aside);
  // Seen from the side the star does not light, only what goes through shows.
  float through = uSun.y * uEye.y > 0.0 ? 1.0 : 0.6;
  vec3 forward = normalize(vPlace - uEye);
  float scatter = 1.0 + 0.9 * pow(max(0.0, dot(forward, uSun)), 6.0);
  gl_FragColor = vec4(uRingColor * uLight * 0.72 * (0.09 + lit * through * scatter), density * uGain);
}`,
      }),
    );
    this.mesh.matrixAutoUpdate = false;
  }

  update() {
    this.mesh.visible = this.#skin.look.rings !== null;
    this.mesh.matrix.copy(this.#skin.pose);
  }

  dispose() {
    this.mesh.material.dispose();
  }
}

const globeVertex = /* glsl */ `
uniform vec3 uPlace;
uniform float uSize, uTime, uTide;
varying float vFall;
uniform mat3 uPoles;
varying vec3 vPoint;
varying vec3 vWorld;
${PLUNGE_GLSL}
void main() {
  vPoint = uPoles * position;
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

const globeFragment = /* glsl */ `
${WORLD_GLSL}
uniform vec3 uLight, uEye, uSun;
uniform float uHover, uHole, uTime, uSoftness, uAmbient;
varying float vFall;
varying vec3 vPoint;
varying vec3 vWorld;
void main() {
  vec3 p = normalize(vPoint);
  vec3 toEye = normalize(uEye - p);
  vec3 color = shade(p, toEye, uSun, uLight, uSoftness, uAmbient + 0.5 * uHover);
  color += uHover * pow(1.0 - clamp(dot(p, toEye), 0.0, 1.0), 3.0);
  float alpha = 1.0;
  if (uTime > 0.0) {
    // The tide heats what it tears apart, until it glows like the disc.
    float r = length(vWorld) / uHole;
    float heat = vFall * (1.0 - smoothstep(3.0, 9.0, r));
    vec3 fire = mix(vec3(1.0, 0.7, 0.4) * 3.2, vec3(1.0, 0.22, 0.04), smoothstep(2.5, 7.5, r));
    color = mix(color, fire * (0.6 + 0.8 * fbm(p * 2.4 + uSeed)), heat);
    // Nothing comes back from the horizon, nor through the picture of the hole.
    float front = dot(normalize(vWorld), normalize(cameraPosition));
    alpha = smoothstep(1.0, 2.4, r) * smoothstep(-0.05, mix(0.0, 0.22, vFall), front);
  }
  gl_FragColor = vec4(color, alpha);
}`;

/**
 * The globe of a planet, near or far. One program draws them all: it is a long one, and
 * the picture would freeze if the portraits needed their own.
 */
export const globeMaterial = (
  skin: PlanetSkin,
  light: { value: Color },
  { softness, ambient }: { softness: number; ambient: number },
) =>
  new ShaderMaterial({
    vertexShader: globeVertex,
    fragmentShader: globeFragment,
    uniforms: {
      ...skin.uniforms,
      uLight: light,
      uSoftness: { value: softness },
      uAmbient: { value: ambient },
      uHover: { value: 0 },
      /** Where it is from the hole that pulls it, and its radius. */
      uPlace: { value: new Vector3(0, 0, -9) },
      uSize: { value: 1 },
      /** 0 when it is not falling. */
      uTime: { value: 0 },
      uTide: { value: 1.5 },
      uHole: { value: 1 },
    },
  });

const haloVertex = /* glsl */ `
uniform mat3 uPoles;
varying vec3 vPoint;
void main() {
  vPoint = uPoles * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** The air that shows past the edge of the disc. */
const haloFragment = /* glsl */ `
uniform vec3 uEye, uSun, uLight;
uniform vec4 uAir;
varying vec3 vPoint;
void main() {
  vec3 ray = normalize(vPoint - uEye);
  float along = -dot(uEye, ray);
  vec3 closest = uEye + ray * along;
  float height = (length(closest) - 1.0) / 0.075;
  float air = exp(-3.2 * max(height, 0.0)) * (1.0 - smoothstep(0.7, 1.0, height));
  float day = smoothstep(-0.35, 0.6, dot(normalize(closest), uSun));
  gl_FragColor = vec4(uAir.rgb * uLight * uAir.w * air * day * 0.75, 1.0);
}`;

/** The side the light of a portrait comes from. */
const LIGHT = new Vector3(-0.8, 0.42, 0.5).normalize();

/** One planet from up close, for the parade of the contributors. */
export class PlanetPortrait {
  readonly group = new Group();
  readonly #skin: PlanetSkin;
  readonly #light = { value: new Color() };
  readonly #opaque = { value: 1 };
  readonly #globe: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #halo: Mesh<SphereGeometry, ShaderMaterial>;
  readonly #ring: PlanetRing;
  readonly #eye = new Vector3();

  constructor(noise: Data3DTexture) {
    this.#skin = new PlanetSkin(noise);
    const uniforms = { ...this.#skin.uniforms, uLight: this.#light };
    this.#globe = new Mesh(
      new SphereGeometry(1, 128, 96),
      globeMaterial(this.#skin, this.#light, { softness: 0, ambient: 0.018 }),
    );
    this.#halo = new Mesh(
      new SphereGeometry(1.075, 96, 64),
      new ShaderMaterial({
        vertexShader: haloVertex,
        fragmentShader: haloFragment,
        uniforms,
        side: BackSide,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.#ring = new PlanetRing(this.#skin, this.#light, this.#opaque);
    this.group.add(this.#globe, this.#halo, this.#ring.mesh);
  }

  /** `size` is 1 for the busiest contributor. The group must already face the camera. */
  draw(login: string, size: number, clock: number, light: number, camera: Vector3) {
    this.#skin.wear(login);
    this.group.scale.setScalar(size);
    this.group.updateMatrixWorld();
    this.#skin.turn(clock, LIGHT, this.group.worldToLocal(this.#eye.copy(camera)));
    this.#light.value.setScalar(1.25 * light);
    this.#opaque.value = 1;
    this.#ring.update();
  }

  dispose() {
    for (const { geometry, material } of [this.#globe, this.#halo]) {
      geometry.dispose();
      material.dispose();
    }
    this.#ring.dispose();
  }
}
