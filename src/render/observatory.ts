import {
  AdditiveBlending,
  Color,
  type CubeTexture,
  type Data3DTexture,
  DoubleSide,
  Group,
  Mesh,
  PerspectiveCamera,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { podium, portraitSize, RINGS, standAt } from '../core/carousel.ts';
import { type DuelFrame, duelOrbit, FALL, growth } from '../core/duel.ts';
import type { StarState } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';
import { gatherSeconds, scattered } from '../core/stargazers.ts';
import {
  collisionResult,
  envelope,
  IMPACT,
  inspiral,
  type Motion,
  mergedDisc,
  type Outcome,
  orbit,
  TOUCH,
  touchOf,
} from '../core/studio.ts';
import type { Contributor } from '../core/types.ts';
import {
  Arms,
  burst,
  Fireball,
  MEMORY,
  ShockLens,
  Spray,
  Streaks,
  TRAIL,
  Wave,
} from './collision.ts';
import { displayRadius, holeRadius, type Rgb, swarmAround } from './direction.ts';
import { Lens } from './lens.ts';
import { NOISE_GLSL } from './noise.ts';
import { Pulsar } from './pulsar.ts';
import { Siphon } from './siphon.ts';
import { SKY_GAIN } from './sky.ts';
import { StarBody, starColors } from './star.ts';
import { type Lean, Swarm } from './swarm.ts';
import type { SpecialView } from './view.ts';

/** Black holes are drawn smaller here, to leave some room for their discs. */
const horizon = (state: StarState) => holeRadius(state) * 0.75;

function extent(state: StarState) {
  return state.remnant === 'black-hole'
    ? horizon(state) * 2.6
    : clamp(displayRadius(state) * 0.74, 0.19, 1.14);
}

interface Size {
  /** Radius of what the eye sees, with the inner disc of a hole. */
  extent: number;
  /** What a duel makes of its usual size. */
  grown: number;
}

/** A point of the orbital plane. The camera never sees it from below. */
const place = (distance: number, angle: number, target = new Vector3()) =>
  target.set(distance * Math.cos(angle), 0, -distance * Math.sin(angle));

const between = (a: Rgb, b: Rgb): Rgb => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

const worldVertex = `
varying vec3 vPoint;
varying vec3 vNormal;
void main(){
 vPoint=position;
 vNormal=normalMatrix*normal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const worldFragment = `
${NOISE_GLSL}
uniform float uSeed, uGain;
uniform vec3 uLand;
varying vec3 vPoint;
varying vec3 vNormal;
float relief(vec3 p){
 return fbm(p+fbm(p*1.65)*1.3)+.09*ridge(fbm(p*9.));
}
void main(){
 vec3 p=vPoint*2.7+uSeed;
 float h=relief(p);
 float land=smoothstep(.525,.54,h);
 vec3 sea=mix(vec3(.006,.026,.076),vec3(.04,.44,.53),smoothstep(.38,.54,h));
 vec3 ground=mix(vec3(.85,.65,.36),uLand,smoothstep(.53,.57,h));
 ground=mix(ground,vec3(.9,.94,1.),smoothstep(.64,.74,h+.16*pow(abs(vPoint.y),5.)));
 vec3 n=normalize(vNormal);
 vec3 light=normalize(vec3(-.85,.45,.32));
 float sun=dot(n,light);
 float slope=clamp((dFdx(h)-dFdy(h))*12.,-.38,.38)*land;
 vec3 colour=mix(sea,ground,land)*(.055+max(0.,sun+slope));
 float cloud=smoothstep(.58,.73,fbm(p*vec3(2.,5.,2.)+h));
 colour+=cloud*max(.025,sun);
 colour+=(1.-land)*pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),75.);
 colour+=vec3(.21,.56,1.)*pow(1.-max(0.,n.z),3.)*(.25+smoothstep(-.4,.4,sun));
 gl_FragColor=vec4(colour*uGain,1.);
}`;

class World {
  readonly group = new Group();
  readonly seed = { value: 0 };
  readonly land = { value: new Color() };
  readonly gain = { value: 1 };
  readonly globe: Mesh<SphereGeometry, ShaderMaterial>;
  readonly rings = new Mesh(
    new RingGeometry(1.25, RINGS, 192),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      vertexShader: worldVertex,
      uniforms: { uGain: this.gain },
      fragmentShader: `uniform float uGain;
   varying vec3 vPoint;
   void main(){
    float r=length(vPoint);
    float bands=.3+.3*sin(105.*r)+.18*cos(407.*r)+.16*sin(24.*r);
    float gap=smoothstep(.014,.028,abs(r-1.6));
    gl_FragColor=vec4(vec3(.87,.75,.56),max(0.,bands)*gap*smoothstep(1.25,1.39,r)*(1.-smoothstep(1.72,1.92,r))*uGain);
   }`,
    }),
  );
  constructor(noise: Data3DTexture) {
    this.globe = new Mesh(
      new SphereGeometry(1, 128, 96),
      new ShaderMaterial({
        vertexShader: worldVertex,
        fragmentShader: worldFragment,
        uniforms: {
          uNoise: { value: noise },
          uSeed: this.seed,
          uLand: this.land,
          uGain: this.gain,
        },
      }),
    );
    this.group.add(this.globe, this.rings);
  }
  /** `size` is 1 for the busiest contributor. */
  draw(p: Contributor, size: number, spin: number, light: number) {
    this.gain.value = light;
    const next = random(hash(p.login));
    next();
    this.land.value.setHSL(next(), 0.54, 0.29);
    this.seed.value = next() * 100;
    this.rings.rotation.set(1.33, 0, 0);
    this.group.rotateZ(next() * 0.85 - 0.4);
    this.globe.rotation.y = spin;
    this.group.scale.setScalar(size);
  }
  dispose() {
    for (const mesh of [this.globe, this.rings]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

/** As many as can be in sight at once, on the way from one to the next. */
const WORLDS = 4;

/** Height of the camera above the orbit, in radians. */
const ABOVE = 0.583;
/** Heights of the picture that a length of 1 takes up, at a distance of 1. */
const ZOOM = 1.64;
/** Where the words of a duel begin, in heights from the top. */
const WORDS = 0.66;
/** The rings of the two repositories mirror each other. */
const LEANS: readonly [Lean, Lean] = [
  { open: 0.3, side: 0.34, turn: 0 },
  { open: 0.3, side: -0.34, turn: 0 },
];

/** An independent camera keeps the visitor's original orbit intact. */
export class Observatory {
  readonly group = new Group();
  readonly camera = new PerspectiveCamera(34, 1, 0.05, 500);
  readonly #a: StarBody;
  readonly #b: StarBody;
  /** The GitHub stars of each repository. The first one also draws those of the result. */
  readonly #swarms: readonly [Swarm, Swarm];
  readonly #worlds: readonly World[];
  readonly #lens: Lens;
  readonly #fireball: Fireball;
  readonly #streaks = new Streaks();
  readonly #wave: Wave;
  readonly #spray = new Spray();
  readonly #arms: Arms;
  readonly #siphon: Siphon;
  readonly #pulsar = new Pulsar();
  readonly shock = new ShockLens();
  readonly #first = new Vector3();
  readonly #second = new Vector3();
  readonly #offset = new Vector3();
  /** The path of the last duel, which takes a while to compute. */
  #course?: { key: object; at: (film: number) => Motion };
  /** Shaders compile when they are first drawn. Do it before the explosion needs them. */
  #cold = true;

  flash = 0;

  constructor(noise: Data3DTexture, sky: CubeTexture, small: boolean) {
    this.#a = new StarBody(noise);
    this.#b = new StarBody(noise);
    this.#swarms = [new Swarm(noise), new Swarm(noise)];
    this.#worlds = Array.from({ length: WORLDS }, () => new World(noise));
    this.#lens = new Lens(noise, sky, small ? 90 : 120, SKY_GAIN);
    this.#fireball = new Fireball(noise, small ? 44 : 64);
    this.#wave = new Wave(noise);
    this.#arms = new Arms(noise, this.#spray);
    this.#siphon = new Siphon(noise);
    // Jets leave along the axis of the orbit, or nearly.
    this.#pulsar.tilt = 0.11;
    this.group.add(
      this.#lens.mesh,
      this.#a.group,
      this.#b.group,
      ...this.#swarms.map(({ group }) => group),
      ...this.#worlds.map(({ group }) => group),
      this.#fireball.layer,
      this.#streaks.mesh,
      this.#wave.mesh,
      this.#spray.points,
      this.#arms.mesh,
      this.#siphon.mesh,
      this.#pulsar.group,
    );
  }

  /** The sky is already part of the picture, bent. */
  get lensing() {
    return this.#lens.mesh.visible;
  }

  /** Something costs much more than usual. */
  get heavy() {
    return this.#lens.mesh.visible || this.#fireball.layer.visible;
  }

  setSize(width: number, height: number) {
    this.#fireball.setSize(width, height);
  }

  /** Must run before the main scene is drawn. */
  prepare(renderer: WebGLRenderer) {
    this.#fireball.render(renderer, this.camera);
  }

  draw(view: SpecialView, w: number, h: number, clock: number, ratio: number, reduced: boolean) {
    for (const item of [
      this.#lens.mesh,
      this.#a.group,
      this.#b.group,
      ...this.#swarms.map(({ group }) => group),
      this.#fireball.layer,
      this.#streaks.mesh,
      this.#wave.mesh,
      this.#spray.points,
      this.#arms.mesh,
      this.#siphon.mesh,
      this.#pulsar.group,
    ])
      item.visible = false;
    for (const { group } of this.#worlds) group.visible = false;
    this.flash = 0;
    if (view.kind === 'planets') this.#parade(view, w, h, clock, reduced);
    else this.#pair(view, w, h, ratio, reduced);
  }

  /** The contributors go by in front of the camera, which turns a little to follow them. */
  #parade(
    { people, position, age }: Extract<SpecialView, { kind: 'planets' }>,
    w: number,
    h: number,
    clock: number,
    reduced: boolean,
  ) {
    const { camera } = this;
    this.#aim(w, h, reduced ? 0 : -0.07 * position, 0, 1, 0);
    // At this distance, the largest planet has the radius of the podium.
    const unit = podium(w, h).radius;
    const distance = h / 2 / Math.tan((camera.fov * Math.PI) / 360) / unit;
    const approach = 2.6 * distance * (1 - smoothstep(0, 1.9, age));
    const most = Math.max(1, ...people.map((c) => c.commits));
    for (const [index, person] of people.entries()) {
      const turn = index - position;
      const { x, y, away, light } = standAt(turn, w, h);
      const world = this.#worlds[index % WORLDS];
      if (!world || light <= 0) continue;
      const { group } = world;
      group.visible = true;
      group.position.set(((x - w / 2) / unit) * away, ((h / 2 - y) / unit) * away, 0);
      group.position.z = -distance * away - approach;
      camera.localToWorld(group.position);
      group.quaternion.copy(camera.quaternion);
      world.draw(person, portraitSize(person.commits, most), clock * 0.13 + 0.8 * turn, light);
    }
  }

  #aim(w: number, h: number, yaw: number, above: number, range: number, shift: number) {
    const { camera } = this;
    camera.position
      .set(Math.sin(yaw) * Math.cos(above), Math.sin(above), Math.cos(yaw) * Math.cos(above))
      .multiplyScalar(range);
    camera.lookAt(0, 0, 0);
    camera.setViewOffset(w, h, 0, h * shift, w, h);
    camera.updateMatrixWorld();
  }

  #pair(
    view: Extract<SpecialView, { kind: 'binary' }>,
    w: number,
    h: number,
    ratio: number,
    reduced: boolean,
  ) {
    const {
      states: [a, b],
      seconds,
      collision,
      repos,
      duel,
    } = view;
    const frame = duel?.frame;
    /** Seconds since the fall began. A duel starts long before it. */
    const film = frame ? frame.film : (collision ?? 0);
    const time = Math.max(0, film);
    const calm = collision === null;
    const { end, body } = collisionResult(a, b, duel?.plan.end);
    const age = time - IMPACT;
    const after = Math.max(0, age);
    const gravity = end === 'Black hole merger';
    const tidal = end === 'Tidal disruption';
    const kilo = end === 'Kilonova';
    const core = end === 'Core collapse';
    /** The first body is the hole, when only one of them is. */
    const leads = a.remnant === 'black-hole';
    const hunted = leads !== (b.remnant === 'black-hole');
    const seed = hash(repos.join('')) % 100;
    const clock = seconds + time;

    // A slow turn around the pair, low over the orbit when they meet.
    const yaw = (t: number) => 0.34 * Math.sin(0.3 * t) + 0.035 * Math.max(0, t - IMPACT);
    const sizes = this.#sizes(a, b, frame);
    // A torn star passes in front, where its stream shows best.
    const aim = yaw(TOUCH) - 2.35 - (leads ? Math.PI : 0);
    const touch = touchOf(end);
    let at: (t: number) => Motion;
    if (duel) {
      if (this.#course?.key !== duel.plan) {
        const lead = 2 * (duel.plan.shares.at(-1) ?? 0.5) - 1;
        const last = this.#sizes(a, b, { lead });
        const contact = last[0].extent + last[1].extent;
        this.#course = { key: duel.plan, at: duelOrbit(duel.plan, contact, aim) };
      }
      at = this.#course.at;
    } else {
      const contact = extent(a) + extent(b);
      at = tidal
        ? (t) => orbit(a.mass, b.mass, seconds, t, contact, aim, 2 * Math.PI)
        : (t) => inspiral(a.mass, b.mass, seconds + Math.min(0, t), t, contact, touch);
    }
    const now = at(film);
    const { angle, separation, plunge } = now;

    const inwards = smoothstep(0, 6.8, time);
    const retreat = smoothstep(-0.05, gravity ? 7 : 5, age);
    const tall = Math.max(1, h / w);
    const wide = 15.6 + 4.8 * smoothstep(0.72, 1.1, h / w);
    const near = gravity ? 10.6 : kilo ? 5.4 : tidal ? 9.6 : 9.4;
    const far = gravity ? 10.6 : tidal ? 11.6 : 17.8;
    const narrow = Math.max(1, tall * 0.83);
    // A duel is seen from closer: the stars are all there is to watch for half a minute.
    const start = wide * tall * (frame ? lerp(0.93, 1, smoothstep(0.72, 1.1, h / w)) : 1);
    const range = calm
      ? wide * tall
      : lerp(lerp(start, near * narrow, inwards), far * narrow, retreat);
    const rest = tidal || gravity ? 0.34 : frame ? 0.4 : ABOVE;
    const low = gravity ? 0.17 : tidal ? 0.5 : 0.36;
    const last = gravity ? 0.26 : tidal ? 0.24 : 0.2;
    const sway = frame && !reduced ? 0.09 * Math.sin(0.21 * film) * (1 - inwards) : 0;
    const raised = lerp(lerp(rest, low, inwards), last, retreat) + sway;
    // The words of a duel take more room below the stars.
    const shift = frame
      ? 0.125
      : h > w
        ? 0.045
        : calm
          ? 0.09
          : lerp(0.09, 0.1, smoothstep(0, 1.3, time));
    // The star that loses swings far in front. Seen from lower down, it stays clear of the words.
    let above = raised;
    if (frame) {
      const bottom = (angle: number) =>
        Math.max(
          ...[now.left, now.right].map((side, i) => {
            const reach = Math.abs(side) * Math.sin(angle) + sizes[i ? 1 : 0].extent;
            return 0.5 - shift + (ZOOM * reach) / (range - Math.abs(side) * Math.cos(angle));
          }),
        );
      let clear = Math.min(0.18, raised);
      for (let i = 0; i < 16 && bottom(above) > WORDS - 0.03; i++) {
        const middle = (clear + above) / 2;
        if (bottom(middle) > WORDS - 0.03) above = middle;
        else clear = middle;
      }
      above = lerp(above, raised, inwards);
    }
    this.#aim(w, h, calm ? 0 : yaw(reduced && frame ? time : film), above, range, shift);

    const peak = smoothstep(-0.4, 0, age) * Math.exp(-after * 4.2);
    this.flash = reduced ? 0 : peak * (gravity ? 0.2 : tidal ? 0.7 : core ? 1.2 : kilo ? 0.7 : 0.9);
    if (age > 0 && !gravity && !reduced) {
      const shake = (tidal ? 0.004 : 0.011) * Math.exp(-after * 1.9);
      this.camera.rotateX(Math.sin(time * 51) * shake);
      this.camera.rotateY(Math.cos(time * 43) * shake);
      this.camera.updateMatrixWorld();
    }

    const first = place(now.left, angle, this.#first);
    const second = place(now.right, angle, this.#second);
    const side = (position: Vector3) => this.#offset.copy(position).project(this.camera).x;
    view.orbit = { separation, sides: [side(first), side(second)] };
    if (gravity) this.#merge(a, b, body, sizes, time, clock, separation, plunge);
    else if (tidal || (hunted && age < 0))
      this.#tear(
        leads ? a : b,
        leads ? b : a,
        body,
        leads ? sizes : [sizes[1], sizes[0]],
        time,
        clock,
        now,
        leads,
        repos[leads ? 1 : 0],
        frame && {
          pour:
            Math.max(0, (leads ? 1 : -1) * frame.lead) * smoothstep(-FALL + 0.5, -FALL + 3, film),
          heat: frame.heat[leads ? 0 : 1],
          eaten: !tidal,
        },
      );
    else if (age < 0) this.#touch(a, b, sizes, time, clock, now, touch, peak, repos, frame?.heat);
    else this.#explode(end, body, age, clock, h, seed, yaw(time), angle);

    // The rings would only hide what the stars do to each other. They leave early in a duel.
    this.#crowd(
      [a, b],
      sizes,
      body,
      view.stars,
      frame ? Math.max(film + FALL - 1.5, 0) : time,
      age,
      clock,
    );
    if (frame && !hunted && !gravity && age < 0) this.#drain([a, b], sizes, frame, now, clock);
    if (frame?.upset && film < 0) {
      const { side, age: since } = frame.upset;
      const [, tint] = starColors(side ? b : a);
      const light = (side ? b : a).remnant === 'black-hole' ? ([1, 0.6, 0.3] as const) : tint;
      this.#wave.update(
        sizes[side].extent * (1 + 2.4 * since ** 0.8),
        1.5 * smoothstep(0, 0.15, since) * Math.exp(-since * 1.7),
        seed + side,
        light,
      );
      this.#wave.mesh.position.copy(side ? second : first);
    }
    if (calm || frame) {
      const depths = [first, second].map((position) => this.camera.position.distanceTo(position));
      for (const [index, position] of [first, second].entries()) {
        const distance = depths[index] ?? 1;
        const p = this.#offset.copy(position).project(this.camera);
        const size = (sizes[index ? 1 : 0].extent * h * ZOOM) / distance;
        const x = clamp(((1 + p.x) * w) / 2, 50, w - 50);
        const y = ((1 - p.y) * h) / 2;
        if (calm) view.place(index, x, y + size + 9, 1);
        else {
          // Under the star in front, over the one behind: no name lands on the other star.
          const near = clamp(((depths[1 - index] ?? 1) - distance) / 1.1, -1, 1);
          const gap = near > 0 ? near * (size + 9) : near * (size + 9) - 26;
          const top = Math.min(y + gap, WORDS * h - 28);
          view.place(index, x, top, smoothstep(0.3, 0.75, Math.abs(near)));
        }
      }
    }
    if (!calm) {
      if (!gravity && !tidal && !(hunted && age < 0)) {
        const [, warm, hot] = starColors(a.temperature > b.temperature ? a : b);
        this.#remember(at, film, touch, sizes[0].extent, sizes[1].extent, duel ? 0.3 : 0);
        const cold: Rgb = kilo ? [0.32, 0.36, 1.3] : [1.1, 0.42, 0.14];
        const rise = duel ? 1 : smoothstep(0.8, 3, time);
        this.#arms.update(
          film,
          (kilo ? 1.1 : 0.8) * rise * Math.exp(-after * 1.5),
          starColors(a)[1],
          starColors(b)[1],
          cold,
        );
        this.#spray.update(
          rise * Math.exp(-after * 0.6) * (kilo ? 1.5 : 1),
          (17 * ratio * h) / 700,
          between(warm, hot),
          cold,
        );
      }
      if (!reduced) {
        // Waves leave with twice the angle of the orbit, so they quicken with it.
        const strain = gravity
          ? 0.017 * smoothstep(1, 7.6, time) ** 2 * Math.exp(-after * 0.85)
          : 0;
        const phase = -2 * angle - 9 * after;
        // Nothing can shine from inside a horizon.
        const flash = gravity || tidal ? 0 : this.flash;
        this.shock.update(this.camera, gravity ? -1 : age, flash, strain, phase);
      }
    }
    if (this.#cold) this.#warm(seed);
  }

  /** In a duel, the star that leads swells, and the other one shrinks. */
  #sizes(a: StarState, b: StarState, duel?: Pick<DuelFrame, 'lead'>): readonly [Size, Size] {
    const own = [extent(a), extent(b)] as const;
    if (!duel)
      return [
        { extent: own[0], grown: 1 },
        { extent: own[1], grown: 1 },
      ];
    // Burning stars start nearly even: how large they look must tell who pulls harder.
    const even = a.remnant || b.remnant ? 0 : 0.88;
    const middle = Math.sqrt(own[0] * own[1]);
    const size = (mine: number, lead: number): Size => {
      const grown = growth(lead);
      return { extent: mine * (middle / mine) ** even * grown, grown };
    };
    return [size(own[0], duel.lead), size(own[1], -duel.lead)];
  }

  /** The star that leads pulls gas off the other one. */
  #drain(
    pair: readonly [StarState, StarState],
    sizes: readonly [Size, Size],
    { lead, film }: DuelFrame,
    { angle, separation }: Motion,
    clock: number,
  ) {
    const taker = lead >= 0 ? 0 : 1;
    const giver = taker ? 0 : 1;
    const opening = smoothstep(-FALL + 0.5, -FALL + 3, film);
    this.#siphon.update({
      at: taker ? this.#second : this.#first,
      size: sizes[taker].extent,
      angle: angle + (taker ? 0 : Math.PI),
      distance: separation,
      radius: sizes[giver].extent,
      gain: 2 * smoothstep(0.01, 0.22, Math.abs(lead)) * opening * (1 - smoothstep(4.4, 5.6, film)),
      time: clock,
      colors: starColors(pair[giver]),
      glow: starColors(pair[taker])[2],
    });
  }

  /**
   * GitHub stars leave one ring after the other before the encounter, and gather
   * again around the star that is left, if there is one.
   */
  #crowd(
    pair: readonly [StarState, StarState],
    sizes: readonly [Size, Size],
    body: StarState,
    stars: readonly [number, number],
    time: number,
    after: number,
    clock: number,
  ) {
    for (const i of [0, 1] as const) {
      const swarm = this.#swarms[i];
      const { radius, left } = swarmAround(pair[i], sizes[i].extent);
      swarm.group.position.copy(i ? this.#second : this.#first);
      swarm.update({
        stars: stars[i],
        // The same arrival as everywhere else, backwards.
        age: lerp(gatherSeconds(stars[i]) + 1, -1, clamp((time - 0.2) / 3)),
        radius,
        room: 0,
        lean: LEANS[i],
        gain: left,
        clock,
      });
    }
    const age = after - 4.5;
    if (age < -1 || scattered(body.remnant)) return;
    const [swarm] = this.#swarms;
    swarm.group.position.set(0, 0, 0);
    swarm.update({
      stars: stars[0] + stars[1],
      age,
      radius: extent(body),
      room: 5,
      clock,
    });
  }

  /** Two stars, then one envelope around two cores, until nothing separates them any more. */
  #touch(
    a: StarState,
    b: StarState,
    sizes: readonly [Size, Size],
    time: number,
    clock: number,
    { angle, separation, left }: Motion,
    touch: number,
    peak: number,
    repos: readonly [string, string],
    flares: readonly [number, number] = [0, 0],
  ) {
    const { weights, neck } = envelope(sizes[0].extent, sizes[1].extent, separation);
    const mixed = smoothstep(touch - 0.5, IMPACT - 0.4, time);
    const heat = 0.2 * smoothstep(2, touch, time) - 0.1 * mixed + peak * 1.6;
    const from = [this.#first, this.#second] as const;
    for (const i of [0, 1] as const) {
      const star = i ? this.#b : this.#a;
      const state = i ? b : a;
      const size = sizes[i].extent;
      star.group.visible = true;
      star.group.position.copy(from[i]);
      star.group.updateMatrixWorld();
      star.seed = (hash(repos[i]) % 1000) / 10;
      const towards = this.#offset.copy(from[1 - i] as Vector3).sub(from[i]);
      const leads = (i === 0) === weights[0] >= weights[1];
      const part = mixed < 0.75 || neck < 1.2 ? 'half' : leads ? 'whole' : 'nothing';
      star.bond(weights[i], towards, weights[1 - i], part);
      star.spin = angle;
      star.update(state, size, heat + 0.75 * flares[i], clock, this.camera);
    }
    const middle = left - separation / (1 + Math.sqrt(weights[1] / weights[0]));
    StarBody.blend(this.#a, this.#b, angle, middle, weights[0] + weights[1], mixed);
  }

  #explode(
    end: Outcome,
    body: StarState,
    age: number,
    clock: number,
    h: number,
    seed: number,
    yaw: number,
    turn: number,
  ) {
    const hole = body.remnant === 'black-hole';
    const size = hole ? horizon(body) : extent(body);
    if (hole) {
      const radius = size * smoothstep(0, 0.7, age);
      this.#lens.mesh.visible = true;
      this.#lens.update({
        clock,
        holes: [{ x: 0, z: 0, size: radius + 1e-3, feed: smoothstep(1.2, 6, age), reach: 9 }],
        bound: 14 * size,
      });
    } else {
      const star = this.#a;
      star.group.visible = true;
      star.group.position.set(0, 0, 0);
      star.bond(0);
      // It inherits the spin of the pair, and loses it to the gas around.
      star.spin = turn + 7 * (1 - Math.exp(-age * 0.8));
      // Falling into each other heated the gas. It swells, then settles.
      const swell = body.remnant ? 0 : 0.4 * Math.exp(-age * 0.9);
      star.update(body, size * (1 + swell), 1.4 * Math.exp(-age * 0.8), clock, this.camera);
    }
    const fire = burst(end, age);
    this.#fireball.update(fire, hole ? size * 2.45 : size, seed, age);
    this.#streaks.mesh.visible = true;
    this.#streaks.update(end, age, 0.611 / h);
    const kilo = end === 'Kilonova';
    this.#wave.mesh.position.set(0, 0, 0);
    this.#wave.update(
      0.4 + 3.1 * age ** 0.85,
      2.2 * smoothstep(0.02, 0.2, age) * Math.exp(-age * 0.95),
      seed,
      kilo ? [1, 0.66, 0.2] : [1, 0.5, 0.24],
      yaw,
      0.8 * (fire?.radius ?? 0),
    );
    if (kilo) {
      const gain = smoothstep(0.25, 1, age) * (1.2 + 2.6 * Math.exp(-age * 0.5));
      this.#pulsar.update(gain, age * 0.385);
    }
  }

  /** A star that comes too close to a hole is pulled into a thread. */
  #tear(
    hole: StarState,
    star: StarState,
    body: StarState,
    [taker, giver]: readonly [Size, Size],
    time: number,
    clock: number,
    now: Motion,
    leads: boolean,
    prey: string,
    /** In a duel: how much gas already falls, how busy the hole is, and whether it loses. */
    duel?: { pour: number; heat: number; eaten: boolean },
  ) {
    const age = Math.max(0, time - IMPACT);
    const at = leads ? this.#first : this.#second;
    const size = lerp(horizon(hole) * taker.grown, horizon(body), smoothstep(7, 11, time));
    const radius = giver.extent;
    const eaten = duel?.eaten ?? false;
    const early = smoothstep(0.02, 0.6, duel?.pour ?? 0) * 0.8;
    const pour = eaten
      ? early * (1 - smoothstep(2, 5, time))
      : Math.max(early, smoothstep(1.4, 6, time));
    const rip = eaten ? 0 : smoothstep(4.4, 7.9, time);
    const gone = smoothstep(9.5, 16.5, time);
    const { winding, path } = now;
    // The spiral ends where the disc does, next to the hole.
    const end = winding * Math.log(path / (2.5 * size));
    const half = Math.min(0.5, radius / path);
    // The passage clears the disc. Then half of the star comes back, and lights it again.
    const calm = 1 - 0.76 * smoothstep(0.5, 4.8, time);
    const surge =
      0.95 * smoothstep(7.4, 12.5, time) + 0.3 * smoothstep(7.4, 9, time) * Math.exp(-age * 0.4);
    const tail = -(0.3 + 2.6 * rip + 2.2 * smoothstep(7, 11, time));
    this.#lens.mesh.visible = true;
    this.#lens.update({
      clock,
      holes: [
        {
          x: at.x,
          z: at.z,
          size,
          feed: (duel ? 0.25 + 0.75 * duel.heat : hole.accretion) * calm + surge,
          reach: lerp(9, 6.6, 1 - calm) + 3.4 * surge,
        },
      ],
      prey: {
        angle: now.angle + (leads ? Math.PI : 0) + 0.16 * age,
        distance: path,
        winding,
        ahead: half * (1 + 1.7 * rip + 0.25 * pour),
        behind: half * (1 + 1.4 * rip),
        width: radius * (1 + 0.24 * pour) * (1 - rip) ** 0.8,
        height: radius * (1 - 0.1 * pour) * (1 - rip) ** 0.8,
        // The hole sinks into a star that swallows it, down to its centre.
        round: eaten ? smoothstep(0, 3, time) : 0,
        head: end * pour,
        tail: lerp(tail, end, gone),
        stream: radius * (0.12 + 0.13 * rip),
        glow: 3.1 * pour * (0.75 + 0.25 * rip) * (1 - smoothstep(14.5, 17, time)),
        colors: starColors(star),
        seed: (hash(prey) % 1000) / 10,
      },
      jet: 1.7 * smoothstep(8.2, 10, time) * (1 - 0.45 * smoothstep(12, 18, time)),
      bound: Math.max(14 * size + at.length(), path + 2.2 * radius, 3.6),
    });
  }

  #merge(
    a: StarState,
    b: StarState,
    body: StarState,
    sizes: readonly [Size, Size],
    time: number,
    clock: number,
    separation: number,
    plunge: number,
  ) {
    const age = Math.max(0, time - IMPACT);
    const large = a.mass >= b.mass;
    const [big, small] = large ? [a, b] : [b, a];
    const [p, q] = large ? [this.#first, this.#second] : [this.#second, this.#first];
    const [grown, shrunk] = large
      ? [sizes[0].grown, sizes[1].grown]
      : [sizes[1].grown, sizes[0].grown];
    const total = horizon(body);
    // The new horizon rings like a bell before it settles.
    const bell = 1 + 0.07 * Math.sin(age * 19) * Math.exp(-age * 2.4);
    const size = lerp(horizon(big) * grown, total, plunge) * bell;
    const smaller = horizon(small) * shrunk;
    // Each hole can only keep the gas that it pulls more than the other does.
    const share = (r: number) =>
      Math.min(9, (0.66 * separation * Math.sqrt(r / (size + smaller))) / r);
    const settled = mergedDisc(time);
    const inner = Math.max(1.35 * separation + 0.35, 3.1 * total);
    this.#lens.mesh.visible = true;
    this.#lens.update({
      clock,
      holes: [
        {
          x: p.x,
          z: p.z,
          size,
          feed: age > 0 ? settled : big.accretion,
          reach: age > 0 ? 9 : share(size),
        },
        time < IMPACT - 0.02
          ? { x: q.x, z: q.z, size: smaller, feed: small.accretion, reach: share(smaller) }
          : undefined,
      ],
      ring: [
        inner,
        Math.min(6.2, inner * 2),
        smoothstep(2.2, 6, time) * (1 - smoothstep(10, 13, time)),
      ],
      bound: Math.max(14 * size + p.length(), 14 * smaller + q.length(), 6.3),
    });
  }

  /** Where the outer sides of both stars were, for the gas that left them. */
  #remember(
    at: (t: number) => Motion,
    time: number,
    touch: number,
    a: number,
    b: number,
    /** How much they lose before they come close. */
    leak: number,
  ) {
    for (let i = 0; i < MEMORY; i++) {
      const t = time - (TRAIL * i) / (MEMORY - 1);
      const then = at(t);
      this.#spray.past[i]?.set(then.angle, then.left + a, b - then.right, time - t);
      this.#spray.flow[i] =
        t > IMPACT
          ? 0
          : Math.max(leak, smoothstep(0.6, touch, t) * (1 + smoothstep(touch, IMPACT, t)));
    }
  }

  #warm(seed: number) {
    this.#cold = false;
    if (!this.#lens.mesh.visible) {
      this.#lens.mesh.visible = true;
      this.#lens.update({
        clock: 0,
        holes: [{ x: 0, z: 0, size: 1e-3, feed: 0, reach: 9 }],
        bound: 0.05,
      });
    }
    const idle = burst('Core collapse', 0.01);
    if (idle) this.#fireball.update({ ...idle, density: 0 }, 0.1, seed, 0.01);
    this.#streaks.mesh.visible = true;
    this.#streaks.update('Core collapse', 0, 0);
    this.#wave.update(0.01, 0.005, seed, [0, 0, 0]);
    this.#spray.update(0.005, 0, [0, 0, 0], [0, 0, 0]);
    this.#arms.update(0, 0.005, [0, 0, 0], [0, 0, 0], [0, 0, 0]);
    this.#pulsar.update(0.0011, 0);
    this.shock.pass.enabled = true;
  }

  dispose() {
    for (const item of [
      this.#a,
      this.#b,
      ...this.#swarms,
      ...this.#worlds,
      this.#lens,
      this.#fireball,
      this.#streaks,
      this.#wave,
      this.#spray,
      this.#arms,
      this.#siphon,
      this.#pulsar,
    ])
      item.dispose();
  }
}
