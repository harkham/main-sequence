import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Points,
  RingGeometry,
  ShaderMaterial,
} from 'three';
import {
  BIRTH,
  type FirstLight,
  INFALL,
  isSparse,
  type Life,
  landingAt,
  type StarState,
  timeOfWeek,
} from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';
import { displayRadius, holeRadius } from './direction.ts';
import type { PlanetView } from './planets.ts';

const capacity = 5400;
interface Impact {
  at: number;
  azimuth: number;
  slope: number;
  twist: number;
}

/** Compress a busy week into bundles, bounded by its share of screen time. */
export function impacts(life: Life, atWeek?: (week: number) => number) {
  const next = random(hash(life.history.repo));
  const result: Impact[] = [];
  const limit = Math.ceil(2300 / life.endWeek);
  for (const [week, count] of life.tracks.commits.entries()) {
    if (!count) continue;
    const forming = week === 0 && !atWeek;
    const bundles = forming
      ? Math.min(Math.round(count), 36)
      : Math.min(Math.round(count), limit, Math.ceil(3 * Math.sqrt(count)));
    // Distributing undated commits can leave a fractional week. An individual
    // grain lands exactly when the running count rounds up to the next integer.
    const arrivals = bundles === Math.round(count) ? count : bundles;
    for (let i = 0; i < bundles; i++) {
      const offset = (i + next()) / bundles;
      result.push({
        at: atWeek
          ? atWeek(week + offset)
          : week === 0
            ? landingAt((i + 0.5) / arrivals)
            : timeOfWeek(life, week - 1 + offset),
        azimuth: next() * Math.PI * 2,
        slope: next() * 1.8 - 0.9,
        twist: 0.35 + next() * 0.8,
      });
    }
  }
  return result;
}

/** A few diffuse strands of gas, with faster outer grains that stay in orbit. */
function dustOf(life: Life) {
  const next = random(hash(`${life.history.repo}/dust`));
  const tilt = next() * Math.PI * 2;
  return Array.from({ length: 2800 }, (_, i) => {
    const r = Math.sqrt(next());
    const spread = next() + next() + next() - 1.5;
    return {
      azimuth: tilt + ((i % 3) * Math.PI * 2) / 3 - 2.8 * r + spread * (i % 4 ? 0.32 : 3),
      slope: (next() + next() - 1) * 0.74,
      twist: 0.95 + next() * 0.1,
      distance: 0.45 + 4.25 * r,
      at: landingAt(0.88 * r + 0.12 * next()),
      orbit: next() < 0.16,
      size: 0.6 + next() ** 3,
    };
  });
}

/** One point cloud for the heads and dust, plus indexed lines for uninterrupted wakes. */
export class Streams {
  readonly group = new Group();
  readonly #positions = new BufferAttribute(new Float32Array(capacity * 3), 3);
  readonly #heat = new BufferAttribute(new Float32Array(capacity * 2), 2);
  readonly #particles = new Points(
    new BufferGeometry(),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `attribute vec2 heat;
  varying float glow;
  void main(){
   vec4 p=modelViewMatrix*vec4(position,1.);
   gl_Position=projectionMatrix*p;
   gl_PointSize=clamp(heat.y*48./max(.1,-p.z),1.,15.);
   glow=heat.x;
  }`,
      fragmentShader: `varying float glow;
  void main(){
   vec2 q=gl_PointCoord*2.-1.;
   float r=dot(q,q);
   vec3 tint=mix(vec3(.32,.54,1.),vec3(1.,.36,.055),smoothstep(.2,.8,glow));
   gl_FragColor=vec4(tint+vec3(1.,.9,.7)*pow(glow,5.)*2.,glow*exp(-4.*r));
  }`,
    }),
  );
  readonly #wave = new Mesh(
    new RingGeometry(0.988, 1, 160),
    new MeshBasicMaterial({
      color: 0x9fe5ff,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  readonly #tails = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({
      transparent: true,
      vertexColors: true,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  );
  readonly #tint = new BufferAttribute(new Float32Array(capacity * 3), 3);
  #queue: Impact[] = [];
  #dust: ReturnType<typeof dustOf> = [];
  #seeds: Impact[] = [];
  /** The commits of a cloud too thin to shine. Each stays in sight until the star lights up. */
  #embers: Impact[] = [];
  #light: FirstLight | null = null;
  #atWeek?: (week: number) => number;
  #count = 0;
  constructor() {
    this.#particles.geometry
      .setAttribute('position', this.#positions)
      .setAttribute('heat', this.#heat);
    this.#particles.frustumCulled = false;
    this.#particles.renderOrder = 3;
    this.#tails.geometry.setIndex(new BufferAttribute(new Uint16Array(capacity * 2), 1));
    this.#tails.frustumCulled = false;
    this.#tails.renderOrder = 3;
    this.#tails.geometry
      .setAttribute('position', this.#positions)
      .setAttribute('color', this.#tint);
    this.group.add(this.#wave, this.#particles, this.#tails);
  }
  /** The film has its own clock: where it puts each week, and the first light. */
  load(life: Life, atWeek?: (week: number) => number, light = life.light) {
    this.#atWeek = atWeek;
    this.#light = light;
    const queue = impacts(life, atWeek);
    this.#dust = dustOf(life);
    this.#embers = isSparse(light)
      ? queue.splice(0, light ? queue.findLastIndex((m) => m.at <= light.at) + 1 : queue.length)
      : [];
    // Account visits already count week zero after the GitHub stars have gathered.
    this.#seeds =
      atWeek || isSparse(light)
        ? []
        : queue.splice(0, queue.findLastIndex((m) => m.at < BIRTH) + 1);
    // Keep a representative sample when decades of commits pass in five seconds.
    const stride = atWeek ? Math.ceil(queue.length / 420) : 1;
    this.#queue = stride > 1 ? queue.filter((_, i) => i % stride === 0) : queue;
  }
  #add(x: number, y: number, z: number, heat: number, size: number) {
    if (this.#count >= capacity) return;
    this.#positions.setXYZ(this.#count, x, y, z);
    this.#tint.setXYZ(this.#count, heat, heat * 0.58, heat * 0.26);
    this.#heat.setXY(this.#count++, heat, size);
  }
  /** Tilt the disc into the sky. Grains settle into its plane as they spiral in. */
  #grain(
    m: Impact,
    time: number,
    distance: number,
    size: number,
    heat: number,
    orbit: boolean,
    drift: number,
  ) {
    const fall = clamp((time - INFALL) / (m.at - INFALL));
    const flatten = smoothstep(0, 0.62, fall);
    const spin = drift + 2.8 * fall ** 2 + 2.8 * Math.max(0, time - m.at);
    const r = distance * (1 - (orbit ? 0.54 : 0.97) * fall ** 1.6);
    const h = distance * m.slope * (1 - 0.94 * flatten);
    this.#tilted(m.azimuth + spin * m.twist, r, h, heat, size);
  }
  /** A place in the disc of the cloud, `h` above its plane. */
  #tilted(angle: number, r: number, h: number, heat: number, size: number) {
    const x = r * Math.cos(angle);
    const z = -r * Math.sin(angle);
    const y = 0.89 * h - 0.46 * z;
    this.#add(0.96 * x - 0.28 * y, 0.28 * x + 0.96 * y, 0.46 * h + 0.89 * z, heat, size);
  }
  #form(time: number, drift: number, links: number[]) {
    const fade = 1 - smoothstep(BIRTH - 0.3, BIRTH + 0.8, time);
    if (fade <= 0) return;
    // Few commits, little dust: more of it shows as they arrive.
    const share = isSparse(this.#light) ? lerp(0.25, 1.07, smoothstep(0.4, 1.5, time)) : 2;
    for (const [i, m] of this.#dust.entries()) {
      const rank = i / this.#dust.length;
      const shown = 1 - smoothstep(share - 0.07, share, rank);
      if (!shown) break;
      const left = m.orbit ? fade : 1 - smoothstep(m.at, m.at + 0.12, time);
      if (left <= 0) continue;
      const heat = lerp(0.32, 0.88, smoothstep(INFALL, m.at, time));
      this.#grain(
        m,
        time,
        m.distance,
        m.size,
        shown * heat * Math.min(1.13, m.size) * left,
        m.orbit,
        drift,
      );
    }
    // The bright heads carry the first commits. Sample the same path a little
    // earlier for their wakes, so even a backwards seek leaves the right trail.
    const tail = smoothstep(INFALL, INFALL + 0.5, time);
    for (const m of this.#seeds) {
      const head = this.#count;
      for (let j = 0; j < 16; j++) {
        const t = time - j * 0.004;
        if (t >= m.at) continue;
        const glow = j ? 0.75 * tail * (1 - j / 16) : 1;
        if (!glow) break;
        if (this.#count > head) links.push(this.#count - 1, this.#count);
        this.#grain(m, t, 1.9 + 2.1 * m.twist, j ? 0.8 : 2.4, glow, false, drift);
      }
    }
  }
  /** Commits that come in one by one, and wait together for the fifth. */
  #wait(time: number, drift: number, links: number[]) {
    const light = this.#light;
    for (const m of this.#embers) {
      const head = this.#count;
      const orbit = 0.7 + 1.1 * m.twist;
      for (let j = 0; j < 16; j++) {
        const t = time - j * 0.012;
        const come = 1 + (t - m.at) / 1.3;
        const fall = light ? clamp((t - light.at) / Math.max(0.02, light.lit - light.at - 0.1)) : 0;
        if (come <= 0 || fall >= 1) continue;
        const near = clamp(come);
        const r = lerp(6.5, orbit, 1 - (1 - near) ** 2) * (1 - 0.97 * fall ** 1.6);
        const h = 0.5 * r * m.slope * (1 - 0.9 * fall);
        // The wake fades once the grain has found its place.
        const moving = Math.max(1 - smoothstep(0.7, 1.15, come), smoothstep(0, 0.2, fall));
        const glow = smoothstep(0, 0.3, near) * (j ? 0.75 * moving * (1 - j / 16) : 1);
        if (!glow) continue;
        if (this.#count > head) links.push(this.#count - 1, this.#count);
        const angle = m.azimuth + m.twist * (2 * drift + 1.6 * near ** 2 + 4 * fall ** 2);
        this.#tilted(angle, r, h, glow, j ? 0.8 : 2.8);
      }
    }
  }
  update(
    life: Life,
    state: StarState,
    planets: PlanetView[],
    eye: Group['position'],
    clock: number,
    time = state.time,
    surface = displayRadius(state),
  ) {
    const links: number[] = [];
    this.#count = 0;
    const hole = state.remnant === 'black-hole';
    const radius = hole ? holeRadius(state) * 4 : surface;
    const atWeek = this.#atWeek;
    // A cloud can wait for years. It keeps turning, even when the playback is over.
    const drift = 0.07 * state.formation + 0.08 * clock;
    this.#form(state.formation, drift, links);
    this.#wait(time, drift, links);
    const event = life.events.findLast(
      (e) => e.at <= state.time && (e.kind === 'release' || e.kind === 'nova'),
    );
    const waveAge = event ? (atWeek ? (time - atWeek(event.week)) * 3 : time - event.at) : 10;
    this.#wave.visible = waveAge >= 0 && waveAge < 2;
    this.#wave.scale.setScalar(radius + waveAge * 3);
    this.#wave.material.opacity = 0.8 * (1 - waveAge / 2) ** 2;
    const impactLimit = life.history.totalCommits > 10000 ? 110 : 65;
    let drawn = 0;
    const light =
      atWeek && !isSparse(this.#light) ? 1 : smoothstep(BIRTH - 0.2, BIRTH + 0.3, state.formation);
    if (light && (atWeek || time < life.duration) && (!state.remnant || hole))
      for (const m of this.#queue) {
        const t = 1 + (time - m.at) / (atWeek ? 0.58 : 1.15);
        if (t < 0) break;
        if (t > 1.22 || drawn++ >= impactLimit) continue;
        const head = this.#count;
        for (let j = 0; j < 30 && this.#count < capacity; j++) {
          const u = t - j * 0.0075;
          if (u < 0 || u > 1) continue;
          const d = radius + 6 * (1 - u ** 1.65);
          const theta = m.azimuth + (hole ? 3.9 : 0.45) * m.twist * u ** 2;
          const y = m.slope * (hole ? 1 - u : 1);
          const r = d * Math.sqrt(1 - y * y);
          const fire =
            (1 - j / 30) ** 1.5 * smoothstep(0, 0.25, u) * (hole ? 1 - smoothstep(0.82, 1, u) : 1);
          const x = r * Math.cos(theta),
            z = -r * Math.sin(theta);
          const front = hole
            ? smoothstep(-0.05, 0.2, (x * eye.x + d * y * eye.y + z * eye.z) / (d * eye.length()))
            : 1;
          if (this.#count > head) links.push(this.#count - 1, this.#count);
          this.#add(x, d * y, z, fire * front * light, j === 0 ? 1.8 : 0.35);
        }
      }
    for (const p of planets) {
      const born = atWeek && Math.max(atWeek(p.firstWeek), this.#light?.lit ?? 0);
      const age = born !== undefined ? (time - born) / 0.7 : (time - p.arrival) / 1.6;
      if (age > 1 || age < 0) continue;
      for (let j = 0; j < 64; j++) {
        const a = 2.4 * j + age * 7;
        const r = p.radius * (1 + (1 - age) * (2 + (j % 7) * 0.5));
        this.#add(
          p.position.x + Math.cos(a) * r,
          p.position.y + Math.sin(j) * r * 0.35,
          p.position.z + Math.sin(a) * r,
          0.48 * clamp(1 - age),
          0.8,
        );
      }
    }
    const index = this.#tails.geometry.index;
    if (index) {
      index.array.set(links);
      index.needsUpdate = true;
    }
    this.#tails.geometry.setDrawRange(0, links.length);
    this.#tint.needsUpdate = true;
    this.#particles.geometry.setDrawRange(0, this.#count);
    this.#positions.needsUpdate = this.#heat.needsUpdate = true;
  }
  faceCamera(camera: { quaternion: Group['quaternion'] }) {
    this.#wave.quaternion.copy(camera.quaternion);
  }
  dispose() {
    for (const o of [this.#particles, this.#wave, this.#tails]) {
      o.geometry.dispose();
      o.material.dispose();
    }
  }
}
