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
import { BIRTH, type Life, type StarState, timeOfWeek } from '../core/life.ts';
import { clamp, smoothstep } from '../core/physics.ts';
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
    const bundles = Math.min(Math.round(count), limit, Math.ceil(3 * Math.sqrt(count)));
    for (let i = 0; i < bundles; i++) {
      const offset = (i + next()) / bundles;
      result.push({
        at: atWeek
          ? atWeek(week + offset)
          : week === 0
            ? BIRTH - 0.8 * (1 - offset)
            : timeOfWeek(life, week - 1 + offset),
        azimuth: next() * Math.PI * 2,
        slope: next() * 1.8 - 0.9,
        twist: 0.35 + next() * 0.8,
      });
    }
  }
  return result;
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
  load(life: Life, atWeek?: (week: number) => number) {
    this.#atWeek = atWeek;
    const queue = impacts(life, atWeek);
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
  update(
    life: Life,
    state: StarState,
    planets: PlanetView[],
    eye: Group['position'],
    time = state.time,
    surface = displayRadius(state),
  ) {
    const links: number[] = [];
    this.#count = 0;
    const hole = state.remnant === 'black-hole';
    const radius = hole ? holeRadius(state) * 4 : surface;
    const atWeek = this.#atWeek;
    const event = life.events.findLast(
      (e) => e.at <= state.time && (e.kind === 'release' || e.kind === 'nova'),
    );
    const waveAge = event ? (atWeek ? (time - atWeek(event.week)) * 3 : time - event.at) : 10;
    this.#wave.visible = waveAge >= 0 && waveAge < 2;
    this.#wave.scale.setScalar(radius + waveAge * 3);
    this.#wave.material.opacity = 0.8 * (1 - waveAge / 2) ** 2;
    const impactLimit = life.history.totalCommits > 10000 ? 110 : 65;
    let drawn = 0;
    if ((atWeek || time < life.duration) && (!state.remnant || hole))
      for (const m of this.#queue) {
        const t = 1 + (time - m.at) / (atWeek ? 0.58 : 1.15);
        if (t < 0) break;
        if (t > 1.22 || drawn++ >= impactLimit) continue;
        const head = this.#count;
        for (let j = 0; j < 30; j++) {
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
          this.#add(x, d * y, z, fire * front, j === 0 ? 1.8 : 0.35);
        }
      }
    for (const p of planets) {
      const age = atWeek ? (time - atWeek(p.firstWeek)) / 0.7 : (time - p.arrival) / 1.6;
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
