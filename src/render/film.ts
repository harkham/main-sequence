import {
  BlendFunction,
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import {
  HalfFloatType,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { type FirstLight, isSparse, type Life, SPARK, type StarState } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { type ProfileStory, RETURN, type Scene as Visit } from '../core/profile.ts';
import { hash } from '../core/random.ts';
import { flashOfLight, replayAt, replayLight, replayTiming } from '../core/replay.ts';
import { FREE, NOTICE } from '../core/stargazers.ts';
import { BlackHole } from './black-hole.ts';
import { Blast } from './blast.ts';
import {
  blastAt,
  flareAt,
  flashAt,
  gasAt,
  holeRadius,
  starCentre,
  swarmAround,
} from './direction.ts';
import { Galaxy } from './galaxy.ts';
import { Gas } from './gas.ts';
import { chart, FIELD_OF_VIEW, plotJourney } from './journey.ts';
import { languageColor } from './languages.ts';
import { createNoiseTexture } from './noise.ts';
import { PlanetSystem } from './planets.ts';
import { replayFeast } from './plunge.ts';
import {
  besideRings,
  blastOf,
  burstOf,
  gasOf,
  type Portrait,
  portraitOf,
  REACH,
  replayRadius,
  starOf,
} from './portrait.ts';
import { Pulsar } from './pulsar.ts';
import { Quality } from './quality.ts';
import { BrightStars, bakeSky, SKY_GAIN } from './sky.ts';
import { StarBody } from './star.ts';
import { Streams } from './streams.ts';
import { type Lean, Swarm } from './swarm.ts';

const HIGHEST_RATIO = 1.5;
const BLOOM = 0.85;

export interface Spot {
  x: number;
  y: number;
  /** Radius on the page, in pixels. */
  size: number;
}

/**
 * The film of an account. One star at a time is drawn in full detail, at the origin
 * of the scene, and the galaxy moves around it. That keeps coordinates small, and
 * lets the film share the star and the gas of the repository view.
 */
export class Film {
  readonly #renderer: WebGLRenderer;
  readonly #composer: EffectComposer;
  readonly #bloom: BloomEffect;
  readonly #fringe: ChromaticAberrationEffect;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 9000);
  readonly #star: StarBody;
  readonly #gas: Gas;
  readonly #planets: PlanetSystem;
  readonly #streams = new Streams();
  readonly #hole: BlackHole;
  readonly #pulsar = new Pulsar();
  readonly #blast = new Blast();
  readonly #stars = new BrightStars();
  readonly #swarm: Swarm;
  readonly #galaxy: Galaxy;
  readonly #quality = new Quality();
  readonly #highestRatio: number;
  readonly #disposables: { dispose(): void }[];
  readonly #reducedMotion: boolean;

  readonly #story: ProfileStory;
  readonly #positions: Map<string, Vector3>;
  readonly #portraits: ReturnType<typeof portraitOf>[];
  readonly #poseAt: ReturnType<typeof plotJourney>;
  /** The rings of each star open towards the camera halfway through its visit. */
  readonly #leans: Lean[];
  readonly #origin = new Vector3();
  readonly #velocity = new Vector3();
  readonly #projected = new Vector3();
  /** Repositories whose commits are known. The others only have a portrait. */
  lives: ReadonlyMap<string, Life> = new Map();
  #life: Life | undefined;
  #light: FirstLight | null = null;
  #radius = 1;
  #active = 0;
  #clock = 0;
  #width = 1;
  #height = 1;

  constructor(
    canvas: HTMLCanvasElement,
    story: ProfileStory,
    owner: string,
    options: { reducedMotion: boolean },
  ) {
    this.#story = story;
    this.#reducedMotion = options.reducedMotion;
    this.#renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      stencil: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    this.#renderer.toneMapping = NoToneMapping;
    const small = Math.min(window.innerWidth, window.innerHeight) < 600;
    this.#highestRatio = Math.min(window.devicePixelRatio, HIGHEST_RATIO);

    const latest = Math.max(
      0,
      ...story.births.map(({ project }) => project.pushedAt ?? project.createdAt ?? 0),
    );
    this.#portraits = story.scenes.map(({ project }, i) =>
      portraitOf(project, latest, languageColor(project.language), i),
    );
    const { positions, turn } = chart(story, owner);
    this.#positions = positions;
    const at = (repo: string) => positions.get(repo) ?? new Vector3();
    const route = story.scenes.map(({ project }) => at(project.repo));
    this.#poseAt = plotJourney(
      story,
      this.#portraits.map(({ range }, i) => ({
        range,
        // A margin, because the near side of the rings looks larger.
        reach: (story.scenes[i]?.project.stars ?? 0) > FREE ? REACH * 1.1 : 0,
        position: route[i] ?? new Vector3(),
      })),
    );
    this.#leans = story.scenes.map(({ time, leave }, i) => {
      const { x, y, z } = this.#poseAt((time + leave) / 2, 1.6).position.sub(route[i] ?? at(''));
      return { open: y < 0 ? -0.42 : 0.42, side: i % 2 ? -0.3 : 0.3, turn: Math.atan2(x, z) };
    });

    const noise = createNoiseTexture();
    const sky = bakeSky(this.#renderer, noise, 1024);
    this.#scene.background = sky;
    this.#scene.backgroundIntensity = SKY_GAIN * 0.7;
    this.#star = new StarBody(noise);
    this.#swarm = new Swarm(noise);
    this.#planets = new PlanetSystem(noise);
    this.#hole = new BlackHole(noise, sky, small ? 60 : 80, SKY_GAIN * 0.7);
    this.#gas = new Gas(noise, small ? 44 : 64);
    const [first, second] = [...story.languages].sort((a, b) => b[1] - a[1]);
    this.#galaxy = new Galaxy(
      noise,
      {
        seed: hash(owner.toLowerCase()),
        turn,
        inner: languageColor(first?.[0] ?? null),
        outer: second ? languageColor(second[0]) : [0.2, 0.32, 0.62],
        route,
        beacons: story.births.map(({ project, time }) => ({
          position: at(project.repo),
          tint: languageColor(project.language),
          birth: time,
          size: 7 + Math.min(6, Math.log10(1 + project.stars) * 1.6),
        })),
      },
      small ? 34_000 : 62_000,
    );
    this.#scene.add(
      this.#stars.points,
      this.#galaxy.glow,
      this.#galaxy.group,
      this.#star.group,
      this.#planets.group,
      this.#streams.group,
      this.#swarm.group,
      this.#hole.mesh,
      this.#pulsar.group,
      this.#gas.layer,
      this.#blast.group,
      this.#galaxy.streaks,
    );

    this.#bloom = new BloomEffect({
      mipmapBlur: true,
      intensity: BLOOM,
      radius: 0.8,
      luminanceThreshold: 0.6,
      luminanceSmoothing: 0.35,
    });
    this.#fringe = new ChromaticAberrationEffect({
      offset: new Vector2(),
      radialModulation: true,
      modulationOffset: 0.12,
    });
    const grain = new NoiseEffect({ blendFunction: BlendFunction.ADD, premultiply: true });
    grain.blendMode.opacity.value = 0.035;
    this.#composer = new EffectComposer(this.#renderer, {
      frameBufferType: HalfFloatType,
      multisampling: small ? 0 : 2,
    });
    this.#composer.addPass(new RenderPass(this.#scene, this.#camera));
    this.#composer.addPass(
      new EffectPass(
        this.#camera,
        this.#fringe,
        this.#bloom,
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
        new VignetteEffect({ offset: 0.28, darkness: 0.62 }),
        grain,
      ),
    );
    this.#disposables = [
      noise,
      sky,
      this.#star,
      this.#planets,
      this.#streams,
      this.#hole,
      this.#pulsar,
      this.#gas,
      this.#blast,
      this.#stars,
      this.#swarm,
      this.#galaxy,
      this.#composer,
      this.#renderer,
    ];
  }

  resize(width: number, height: number) {
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
    this.#planets.viewport.set(this.#width, this.#height);
    this.#camera.aspect = this.#width / this.#height;
    this.#applyRatio();
  }

  /** Compiles every shader, so that the film does not stumble on its first star. */
  warmUp() {
    const scene = this.#story.scenes[0];
    if (scene) this.render(scene.time + 0.4, 0);
    this.render(0, 0);
  }

  render(time: number, delta: number) {
    this.#clock += delta * (this.#reducedMotion ? 0.12 : 1);
    const clock = this.#clock;
    const { aspect } = this.#camera;
    const pose = this.#poseAt(time, aspect, this.#reducedMotion ? 0 : clock * 0.012);
    const before = this.#poseAt(Math.max(0, time - 1 / 60), aspect);
    this.#velocity
      .copy(pose.position)
      .sub(before.position)
      // The drift of the last shot is not a flight.
      .multiplyScalar(time < this.#story.finale + RETURN * 0.9 ? 60 : 0);
    this.#active = pose.active;
    const scene = this.#story.scenes[pose.active];
    const look = this.#portraits[pose.active];
    this.#origin.copy(
      (scene && this.#positions.get(scene.project.repo)) ?? this.#origin.set(0, 0, 0),
    );

    const camera = this.#camera;
    camera.position.copy(pose.position).sub(this.#origin);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.#projected.copy(pose.target).sub(this.#origin));
    camera.rotateZ(pose.roll);
    camera.fov = pose.fov;
    const age = scene ? time - scene.time : -9;
    const life = scene && this.lives.get(scene.project.repo);
    const state = scene && life && replayAt(scene, life, time);
    // Open the frame with the blast, then hand the lens back to the flight.
    if (scene && state?.remnant === 'black-hole') {
      camera.fov +=
        14 *
        smoothstep(0, 5, state.ejecta) *
        (1 - smoothstep(scene.leave, scene.leave + 0.9, time));
    }
    const flash = state ? 0.8 * flashAt(state) : 0;
    const light = scene && life ? replayLight(scene, life) : undefined;
    // Seconds since the star lit up: as the camera arrives, or at the fifth commit.
    const lit = light ? age - flashOfLight(light) : light === null ? -Infinity : age;
    const burst = scene && !this.#reducedMotion ? Math.max(burstOf(lit), flash) : 0;
    if (burst > 0.02) {
      camera.rotateX(Math.sin(clock * 47) * burst * 0.004);
      camera.rotateY(Math.cos(clock * 39) * burst * 0.004);
    }
    const centre = starCentre(this.#width, this.#height);
    camera.setViewOffset(
      this.#width,
      this.#height,
      (this.#width / 2 - centre.x) * pose.aside,
      (this.#height / 2 - centre.y) * pose.aside,
      this.#width,
      this.#height,
    );
    camera.updateMatrixWorld();

    const distance = camera.position.length();
    const near = distance < 95;
    this.#star.group.visible = near;
    this.#blast.group.visible = false;
    this.#planets.group.visible = near && !!state;
    this.#streams.group.visible = near && !!state && !this.#reducedMotion;
    this.#hole.mesh.visible = false;
    this.#pulsar.group.visible = false;
    if (look && near) {
      this.#star.seed = look.seed;
      const stars = scene?.project.stars ?? 0;
      let around = { radius: look.radius, left: 1 };
      if (scene && life && state) {
        this.#replay(scene, life, state, look, age, lit, burst);
        around = swarmAround(state, this.#radiusOf(state, stars));
      } else {
        this.#radius = look.radius;
        this.#star.update(starOf(look, age), look.radius, burst * 1.3, clock, camera);
        this.#blast.update(blastOf(look, age));
        this.#gas.update(gasOf(look, age), age > -0.2 ? look.radius : 0, look.seed, clock);
      }
      this.#swarm.update({
        stars,
        age: age - NOTICE,
        radius: around.radius,
        room: Math.min(REACH, 0.4 * look.range),
        thinnest: this.#narrow ? 0.2 : 0.45,
        lean: this.#leans[pose.active],
        gain: around.left * (1 - 0.9 * flash) * (1 - smoothstep(45, 90, distance)),
        clock,
      });
    } else {
      this.#swarm.group.visible = false;
      this.#gas.update(null, 0, 0, clock);
    }

    // The bright stars are the sky: they stay as far away wherever we go.
    this.#stars.points.position.copy(camera.position);
    this.#galaxy.update({
      time,
      clock,
      origin: this.#origin,
      eye: pose.position,
      velocity: this.#velocity,
      camera,
      focal: this.#focal,
      wide: pose.wide,
      lensed: this.#hole.mesh.visible,
      complete: smoothstep(this.#story.finale + 1.5, this.#story.finale + RETURN + 0.8, time),
    });
    const rush = this.#reducedMotion ? 0 : clamp(this.#velocity.length() / 160) * (1 - pose.wide);
    this.#fringe.offset.set(0.0035 * rush, 0.0022 * rush);
    this.#bloom.intensity = BLOOM + burst * 1.7;
    const heavy = this.#gas.layer.visible || this.#galaxy.glow.visible;
    if (delta > 0 && this.#quality.observe(delta, heavy)) this.#applyRatio();

    this.#galaxy.render(this.#renderer, camera);
    this.#gas.render(this.#renderer, camera);
    this.#composer.render(delta);
  }

  /** The star at one moment of its life, as in the view of a repository. */
  #replay(
    scene: Visit,
    life: Life,
    state: StarState,
    portrait: Portrait,
    age: number,
    lit: number,
    burst: number,
  ) {
    const clock = this.#clock;
    const camera = this.#camera;
    if (this.#life !== life) {
      this.#life = life;
      this.#planets.load(life);
      this.#light = replayLight(scene, life);
      if (!this.#reducedMotion)
        this.#streams.load(life, replayTiming(scene, life).atWeek, this.#light);
    }
    const radius = this.#radiusOf(state, scene.project.stars);
    const now = { ...portrait, radius, temperature: state.temperature, archived: false };
    const over = state.ejecta >= 0;
    const hole = state.remnant === 'black-hole' ? holeRadius(state) : 0;
    this.#radius = hole ? hole * 2.6 : radius;
    this.#star.update(state, radius, flareAt(life, state) + burst, clock, camera);
    this.#planets.update(state, clock, null, camera.position, replayFeast(life, state));
    if (this.#streams.group.visible) {
      this.#streams.update(life, state, this.#planets.views(), camera.position, clock, age, radius);
      this.#streams.faceCamera(camera);
    }
    this.#blast.update(blastAt(life, state) ?? (lit < 1.4 ? blastOf(now, lit) : null));
    this.#hole.update(hole, hole ? smoothstep(1.2, 5, state.ejecta) : 0, state.accretion, clock);
    this.#pulsar.update(
      state.remnant === 'neutron-star' ? smoothstep(1.5, 6, state.ejecta) : 0,
      Pulsar.angle(clock, this.#reducedMotion),
    );
    const solid = hole ? hole * 2.55 : state.ignition > 0.35 ? radius : 0;
    // While it waits for commits, the cloud tightens with each of them.
    const waiting = lerp(-1.3, -0.7, clamp(state.formation / SPARK));
    const gas = over
      ? gasAt(state, portrait.tint)
      : gasOf(now, isSparse(this.#light) ? Math.max(lit, waiting) : lit);
    this.#gas.update(gas, solid, portrait.seed, clock);
  }

  /** On an upright screen, the rings decide how far the camera stands. */
  get #narrow() {
    return this.#width < this.#height;
  }

  #radiusOf(state: StarState, stars: number) {
    const radius = replayRadius(state);
    return this.#narrow && stars > FREE ? besideRings(radius) : radius;
  }

  /** How far the beam of a pulsar is on its way, or nothing when it hardly moves. */
  get beam() {
    return this.#reducedMotion ? undefined : Pulsar.sweep(this.#clock, this.#camera.position);
  }

  /** Where a repository is on the page, or null when it is out of the frame. */
  locate(repo: string): Spot | null {
    const position = this.#positions.get(repo);
    if (!position) return null;
    const p = this.#projected.copy(position).sub(this.#origin);
    const distance = p.distanceTo(this.#camera.position);
    p.project(this.#camera);
    if (p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
    const active = this.#story.scenes[this.#active]?.project.repo === repo;
    const radius = active ? this.#radius : 0;
    return {
      x: ((p.x + 1) / 2) * this.#width,
      y: ((1 - p.y) / 2) * this.#height,
      size: 5 + (radius * this.#focal) / distance,
    };
  }

  dispose() {
    for (const item of this.#disposables) item.dispose();
  }

  /** Pixels covered by one unit, at one unit from the camera. */
  get #focal() {
    return this.#height / 2 / Math.tan((this.#camera.fov * Math.PI) / 360);
  }

  #applyRatio() {
    const quality = this.#quality.value;
    const ratio = this.#highestRatio * quality;
    this.#renderer.setPixelRatio(ratio);
    this.#composer.setSize(this.#width, this.#height);
    this.#gas.setSize(this.#width * quality, this.#height * quality);
    this.#galaxy.setSize(this.#width, this.#height, quality, ratio);
    this.#stars.pixelRatio = ratio;
    this.#blast.pixelRatio = ratio;
  }
}
