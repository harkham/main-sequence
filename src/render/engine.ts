import {
  BlendFunction,
  BloomEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import {
  HalfFloatType,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BIRTH, type Life, type StarState } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';
import { hash } from '../core/random.ts';
import { BlackHole, VEIL } from './black-hole.ts';
import { Blast } from './blast.ts';
import {
  blastAt,
  cameraDistance,
  displayRadius,
  flareAt,
  flashAt,
  gasAt,
  holeRadius,
  type Rgb,
  starCentre,
  swarmAround,
} from './direction.ts';
import { Gas } from './gas.ts';
import { languageColor } from './languages.ts';
import { createNoiseTexture } from './noise.ts';
import { Observatory } from './observatory.ts';
import { PlanetSystem, type PlanetView } from './planets.ts';
import type { Feast } from './plunge.ts';
import { Pulsar } from './pulsar.ts';
import { Quality } from './quality.ts';
import { BrightStars, bakeSky, SKY_GAIN } from './sky.ts';
import { StarBody } from './star.ts';
import { Streams } from './streams.ts';
import { Swarm } from './swarm.ts';
import type { Photo, ViewOptions } from './view.ts';

const BLOOM = 0.8;
/** Canvas pixels for each CSS pixel. More would cost frames, and show little. */
const HIGHEST_RATIO = 1.5;

export interface EngineOptions {
  reducedMotion: boolean;
}

export interface ScreenPlanet extends PlanetView {
  x: number;
  y: number;
  /** Radius on the page, in pixels. */
  size: number;
  /** Behind the star. */
  hidden: boolean;
}

/**
 * Draws a state of the simulation. It keeps no memory of what came before,
 * except for the camera and the slow churn of the plasma.
 */
export class Engine {
  readonly #renderer: WebGLRenderer;
  readonly #pass: RenderPass;
  readonly #streams = new Streams();
  readonly #cinema = new PerspectiveCamera(34, 1, 0.1, 500);
  readonly #createObservatory: () => Observatory;
  #observatory?: Observatory;
  readonly #noise = createNoiseTexture();
  readonly #composer: EffectComposer;
  readonly #bloom: BloomEffect;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(34, 1, 0.1, 500);
  readonly #controls: OrbitControls;
  readonly #star: StarBody;
  readonly #gas: Gas;
  readonly #hole: BlackHole;
  readonly #planets: PlanetSystem;
  readonly #pulsar = new Pulsar();
  readonly #blast = new Blast();
  readonly #stars = new BrightStars();
  readonly #swarm: Swarm;
  readonly #disposables: { dispose(): void }[];
  readonly #reducedMotion: boolean;
  readonly #projected = new Vector3();
  #warm = false;

  #life: Life | null = null;
  #seed = 0;
  #tint: Rgb = [1, 1, 1];
  #clock = 0;
  /** The camera of the last frame. */
  #eye = this.#camera;
  #width = 1;
  #height = 1;
  readonly #highestRatio: number;
  readonly #quality = new Quality();
  #distance = 0;
  /** Radii of what hides the gas, and the planets, that are behind it. */
  #solid = 0;
  #veil = 0;
  #zoom = 1;
  #shadow = 0;

  /** On the home page, where nothing counts them yet, the GitHub stars stay in the background. */
  discreet = false;
  #presence = 0;
  /** Login of the contributor whose planet is highlighted. */
  hovered: string | null = null;
  /** What the black hole eats, and how much its disc flares up because of it, 0 to 1. */
  feast: Readonly<Feast & { glow: number }> | undefined;

  constructor(canvas: HTMLCanvasElement, options: EngineOptions) {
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

    const noise = this.#noise;
    const sky = bakeSky(this.#renderer, noise, small ? 1024 : 1536);
    this.#scene.background = sky;
    this.#createObservatory = () => {
      const observatory = new Observatory(noise, sky, small);
      this.#scene.add(observatory.group);
      this.#composer.addPass(observatory.shock.pass, 1);
      this.#disposables.push(observatory);
      return observatory;
    };
    this.#scene.backgroundIntensity = SKY_GAIN;

    this.#star = new StarBody(noise);
    this.#swarm = new Swarm(noise);
    this.#planets = new PlanetSystem(noise);
    this.#hole = new BlackHole(noise, sky, small ? 60 : 80, SKY_GAIN);
    this.#gas = new Gas(noise, small ? 48 : 72);
    this.#scene.add(
      this.#stars.points,
      this.#streams.group,
      this.#swarm.group,
      this.#star.group,
      this.#planets.group,
      this.#hole.mesh,
      this.#gas.layer,
      this.#blast.group,
      this.#pulsar.group,
    );

    this.#camera.position.set(0, 0.19, 1);
    this.#controls = new OrbitControls(this.#camera, canvas);
    this.#controls.enableDamping = true;
    this.#controls.dampingFactor = 0.05;
    this.#controls.enablePan = false;
    this.#controls.enableZoom = false;
    this.#controls.minPolarAngle = 0.35;
    this.#controls.maxPolarAngle = Math.PI - 0.35;
    this.#controls.rotateSpeed = 0.55;
    this.#controls.autoRotate = !options.reducedMotion;
    this.#controls.autoRotateSpeed = 0.18;
    canvas.addEventListener('wheel', this.#onWheel, { passive: false });

    this.#bloom = new BloomEffect({
      mipmapBlur: true,
      intensity: BLOOM,
      radius: 0.78,
      luminanceThreshold: 0.62,
      luminanceSmoothing: 0.35,
    });
    const grain = new NoiseEffect({ blendFunction: BlendFunction.ADD, premultiply: true });
    grain.blendMode.opacity.value = 0.035;
    this.#composer = new EffectComposer(this.#renderer, {
      frameBufferType: HalfFloatType,
      // The finer the pixels, the less each of them needs smoothing.
      multisampling: small ? 0 : this.#highestRatio > 1.25 ? 2 : 4,
    });
    this.#pass = new RenderPass(this.#scene, this.#camera);
    this.#composer.addPass(this.#pass);
    this.#composer.addPass(
      new EffectPass(
        this.#camera,
        this.#bloom,
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }),
        grain,
      ),
    );

    this.#disposables = [
      noise,
      sky,
      this.#star,
      this.#planets,
      this.#hole,
      this.#gas,
      this.#blast,
      this.#pulsar,
      this.#stars,
      this.#streams,
      this.#swarm,
      this.#controls,
      this.#composer,
      this.#renderer,
    ];
  }

  load(life: Life) {
    const same = this.#life?.history.repo === life.history.repo;
    this.#life = life;
    this.#streams.load(life);
    this.#planets.load(life);
    if (same) return;
    this.#seed = (hash(life.history.repo) % 1000) / 10;
    this.#star.seed = this.#seed;
    this.#tint = languageColor(life.history.language);
    this.#zoom = 1;
  }

  resize(width: number, height: number) {
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
    this.#planets.viewport.set(this.#width, this.#height);
    const { aspect } = this.#camera;
    this.#camera.aspect = this.#width / this.#height;
    const wide = this.#camera.aspect > 1;
    const centre = starCentre(this.#width, this.#height);
    this.#camera.setViewOffset(
      this.#width,
      this.#height,
      this.#width / 2 - centre.x,
      this.#height / 2 - centre.y,
      this.#width,
      this.#height,
    );
    this.#camera.updateProjectionMatrix();
    if (aspect > 1 !== wide) this.#distance = 0;
    this.#applyRatio();
  }

  render(state: StarState, delta: number, approach = 1, view: ViewOptions = {}) {
    if (!this.#life) return;
    this.#clock += delta * (this.#reducedMotion ? 0.12 : 1);
    const clock = this.#clock;
    const radius = displayRadius(state);
    const flash = this.#reducedMotion ? 0 : flashAt(state);

    const { special, cinema } = view;
    this.#stars.points.visible = true;
    if (this.#observatory) {
      this.#observatory.group.visible = !!special;
      this.#observatory.shock.pass.enabled = false;
    }
    if (special) {
      if (!this.#observatory) {
        this.#observatory = this.#createObservatory();
        this.#applyRatio();
      }
      const o = this.#observatory;
      o.shock.pass.enabled = false;
      o.draw(
        special,
        this.#width,
        this.#height,
        clock,
        this.#renderer.getPixelRatio(),
        this.#reducedMotion,
      );
      for (const obj of [
        this.#star.group,
        this.#hole.mesh,
        this.#planets.group,
        this.#pulsar.group,
        this.#blast.group,
        this.#streams.group,
        this.#swarm.group,
        this.#gas.layer,
      ])
        obj.visible = false;
      if (o.lensing) this.#stars.points.visible = false;
      if (this.#quality.observe(delta, o.heavy)) this.#applyRatio();
      o.prepare(this.#renderer);
      this.#bloom.intensity = BLOOM + o.flash * 0.7;
      this.#pass.mainCamera = o.camera;
      this.#composer.render(delta);
      return;
    }
    const camera = cinema ? this.#cinema : this.#camera;
    this.#eye = camera;
    if (cinema) {
      const t = this.#reducedMotion ? 0 : state.time;
      const dive = smoothstep(4, 11, t) * (1 - smoothstep(12, 19, t));
      const fly = smoothstep(17, 23, t) * (1 - smoothstep(24, 30, t));
      // Cross the orbital plane between the first two orbits, then pull clear before the flash.
      const pass = (1 - smoothstep(0, 0.55, state.implosion)) * fly;
      const zoom = 1 - (1 - smoothstep(0, 0.55, state.implosion)) * 0.63 * dive - 0.68 * pass;
      camera.aspect = this.#width / this.#height;
      camera.updateProjectionMatrix();
      const distance =
        Math.max(radius * 2.7, cameraDistance(state) * zoom) *
        Math.max(1, Math.min(1.7, 0.9 / camera.aspect));
      const angle = t * 0.15;
      camera.position
        .set(Math.sin(angle), 0.21 + 0.17 * Math.sin(angle * 2.7) - 0.51 * pass, Math.cos(angle))
        .setLength(distance);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
    } else this.#moveCamera(state, delta, flash, approach);
    const wanted = this.discreet ? 0.4 : 1;
    this.#presence = this.#presence ? lerp(wanted, this.#presence, Math.exp(-delta * 2.2)) : wanted;
    const turn = Pulsar.angle(this.#clock, this.#reducedMotion);
    this.#place(state, camera, this.#width / this.#height, this.#presence, turn);
    if (this.#quality.observe(delta, this.#gas.layer.visible)) this.#applyRatio();
    this.#gas.render(this.#renderer, camera);
    this.#composer.render(delta);
    if (!this.#warm) this.#warmUp();
    view.capture?.(this.#renderer.domElement, state);
  }

  /** Takes a picture between two frames. The page does not see it. */
  photograph(state: StarState, { width, height, ratio, middle, done }: Photo) {
    if (!this.#life) return;
    const camera = new PerspectiveCamera(34, width / height, 0.1, 500);
    camera.setViewOffset(width, height, 0, height * (0.5 - middle), width, height);
    // Low over the disc of a black hole, higher over the rings of a star.
    const above = state.remnant === 'black-hole' ? 0.13 : 0.3;
    camera.position
      .set(-0.5, above, -0.87)
      .setLength(cameraDistance(state) * (state.remnant === 'neutron-star' ? 1.05 : 1.28));
    camera.up.set(0.2, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const [pageWidth, pageHeight] = [this.#width, this.#height];
    const { hovered, feast } = this;
    this.hovered = null;
    this.feast = undefined;
    this.#width = width;
    this.#height = height;
    this.#planets.viewport.set(width, height);
    this.#setRatio(ratio, 1);
    if (this.#observatory) this.#observatory.group.visible = false;
    this.#stars.points.visible = true;
    // The beams of a pulsar lie across the picture, clear of the name.
    this.#place(
      state,
      camera,
      width / height,
      1,
      Math.atan2(-camera.position.x, -camera.position.z),
    );
    this.#gas.render(this.#renderer, camera);
    this.#composer.render(0);
    done(this.#renderer.domElement);

    this.hovered = hovered;
    this.feast = feast;
    this.#width = pageWidth;
    this.#height = pageHeight;
    this.#planets.viewport.set(pageWidth, pageHeight);
    this.#applyRatio();
  }

  /** Puts everything where a state of the star wants it, in front of a camera. */
  #place(
    state: StarState,
    camera: PerspectiveCamera,
    aspect: number,
    presence: number,
    turn: number,
  ) {
    const life = this.#life;
    if (!life) return;
    const clock = this.#clock;
    const radius = displayRadius(state);
    const flash = this.#reducedMotion ? 0 : flashAt(state);
    this.#pass.mainCamera = camera;
    this.#planets.group.visible = true;
    this.#streams.group.visible = !this.#reducedMotion;
    this.#star.update(state, radius, flareAt(life, state), clock, camera);
    this.#planets.update(state, clock, this.hovered, camera.position, this.feast);
    if (this.#streams.group.visible) {
      this.#streams.update(life, state, this.#planets.views(), camera.position, clock);
      this.#streams.faceCamera(camera);
    }
    this.#blast.update(blastAt(life, state));
    const hole = state.remnant === 'black-hole' ? holeRadius(state) : 0;
    const feed = state.accretion * (1 + 0.18 * (this.feast?.glow ?? 0));
    this.#hole.update(hole, hole ? smoothstep(1.2, 5, state.ejecta) : 0, feed, clock);
    this.#shadow = hole * 2.6;
    const around = swarmAround(state, radius);
    this.#swarm.update({
      stars: life.history.stars,
      age: state.time - BIRTH,
      radius: around.radius,
      room: Math.min(0.32, 0.55 * aspect) * cameraDistance(state),
      gain: around.left * (1 - 0.9 * flash) * presence,
      clock,
    });
    this.#pulsar.update(
      state.remnant === 'neutron-star' ? smoothstep(1.5, 6, state.ejecta) : 0,
      turn,
    );
    // Nothing must show through the star, nor through the shadow of the hole.
    const body = hole ? hole * 2.55 : radius;
    this.#solid = state.ignition > 0.35 ? body : 0;
    this.#veil = hole ? hole * VEIL : this.#solid;
    this.#gas.update(gasAt(state, this.#tint), this.#solid, this.#seed, clock);
    this.#bloom.intensity = BLOOM + flash * 6;
  }

  /** The sine of the height of the camera above the disc of a black hole: negative from below. */
  get tilt() {
    return this.#camera.position.y / this.#camera.position.length();
  }

  /** How far the beam of a pulsar is on its way, or nothing when it hardly moves. */
  get beam() {
    if (this.#reducedMotion) return undefined;
    return Pulsar.sweep(this.#clock, this.#eye.position);
  }

  /** Radius of the shadow of the black hole on the page, in pixels. */
  get shadow() {
    return (this.#shadow * this.#focal) / this.#camera.position.length();
  }

  /** Pixels covered by one unit, at one unit from the camera. */
  get #focal() {
    return this.#height / 2 / Math.tan((this.#camera.fov * Math.PI) / 360);
  }

  /** Where the planets are on the page, for labels and for the pointer. */
  screenPlanets(): ScreenPlanet[] {
    const focal = this.#focal;
    const eye = this.#camera.position;
    return this.#planets.views().map((planet) => {
      const distance = planet.position.distanceTo(eye);
      // The star is at the origin: how far along the line of sight, and how far beside it?
      const along = eye.dot(this.#projected.copy(eye).sub(planet.position)) / distance;
      const beside = Math.sqrt(Math.max(0, eye.lengthSq() - along * along));
      const p = this.#projected.copy(planet.position).project(this.#camera);
      return {
        ...planet,
        x: ((p.x + 1) / 2) * this.#width,
        y: ((1 - p.y) / 2) * this.#height,
        size: (planet.radius * focal) / distance,
        hidden: along < distance && beside < this.#veil,
      };
    });
  }

  dispose() {
    this.#renderer.domElement.removeEventListener('wheel', this.#onWheel);
    for (const item of this.#disposables) item.dispose();
  }

  /**
   * Compiles in the background what only shows later. A black hole is the longest
   * shader here, and the picture would freeze when it first appears.
   */
  #warmUp() {
    this.#warm = true;
    const target = this.#renderer.getRenderTarget();
    // The colour space of the target is part of the program.
    this.#renderer.setRenderTarget(this.#composer.inputBuffer);
    void this.#renderer.compileAsync(this.#scene, this.#camera).then(() => this.#planets.prime());
    this.#renderer.setRenderTarget(target);
  }

  #moveCamera(state: StarState, delta: number, flash: number, approach: number) {
    const target = cameraDistance(state) * (this.#camera.aspect < 1 ? 1.35 : 1);
    if (approach < 1) this.#distance = target;
    const ease = 1 - Math.exp(-delta * (state.phase === 'supernova' ? 3 : 1.6));
    this.#distance =
      this.#distance === 0 ? target : this.#distance + (target - this.#distance) * ease;
    this.#controls.update(delta);
    this.#camera.position.setLength(this.#distance * this.#zoom * (1 + 3 * (1 - approach) ** 2));
    if (flash > 0.01) {
      this.#camera.rotateX(Math.sin(this.#clock * 47) * flash * 0.008);
      this.#camera.rotateY(Math.cos(this.#clock * 39) * flash * 0.008);
    }
    this.#camera.updateMatrixWorld();
  }

  #onWheel = (event: WheelEvent) => {
    event.preventDefault();
    this.#zoom = clamp(this.#zoom * Math.exp(event.deltaY * 0.0012), 0.45, 2.2);
  };

  #applyRatio() {
    const quality = this.#quality.value;
    this.#setRatio(this.#highestRatio * quality, quality);
  }

  #setRatio(ratio: number, quality: number) {
    this.#renderer.setPixelRatio(ratio);
    this.#composer.setSize(this.#width, this.#height);
    this.#gas.setSize(this.#width * quality, this.#height * quality);
    this.#observatory?.setSize(this.#width * quality, this.#height * quality);
    this.#stars.pixelRatio = ratio;
    this.#blast.pixelRatio = ratio;
  }
}
