/**
 * The art direction, as pure functions of the simulated state: how big the star
 * looks, where the camera stands, what the gas does. No WebGL in here, so all of
 * it can be tested and tuned on its own.
 */

import { BIRTH, BURN, type Life, type StarState } from '../core/life.ts';
import { blackbody, clamp, lerp, smoothstep } from '../core/physics.ts';
import { scattered } from '../core/stargazers.ts';
import type { BlastProfile } from './blast.ts';

export type Rgb = readonly [number, number, number];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

/** The colours of real nebulae: ionised oxygen, hydrogen and sulphur. */
const OXYGEN: Rgb = [0.04, 0.44, 0.48];
const HYDROGEN: Rgb = [0.82, 0.08, 0.075];
const SULPHUR: Rgb = [1, 0.34, 0.06];

/**
 * On-screen Schwarzschild radius. The real one is proportional to the mass. The
 * cube root keeps a newborn hole and Linux in the same frame, and still lets both
 * of them grow for as long as commits arrive.
 */
export const holeRadius = ({ mass }: Pick<StarState, 'mass'>) =>
  clamp(0.2 * Math.cbrt(mass / 7), 0.2, 0.8);

/**
 * Real radii span eight orders of magnitude. On screen they are compressed, so
 * that a red dwarf is visible and a supergiant still fits.
 */
export function displayRadius(state: StarState): number {
  if (state.remnant === 'neutron-star') return 0.07;
  if (state.remnant === 'black-hole') return 0;
  const size = 0.6 + 0.62 * Math.log10(1 + state.radius);
  if (state.phase === 'shedding' || state.remnant === 'white-dwarf') {
    // From giant to ember. Even the smallest giant starts at its full size.
    return lerp(0.11, size, clamp(Math.log10(state.radius / 0.0126) / 3.1) ** 1.5);
  }
  return lerp(size, 0.16, state.implosion) * (0.15 + 0.85 * state.ignition);
}

/**
 * GitHub stars circle at a distance from `radius`. A supernova blows them away for
 * good. The gentle end of a small star only pushes them back for a while.
 */
export function swarmAround({ remnant, ejecta, phase }: StarState, surface: number) {
  const blown = Math.max(0, ejecta);
  const lost = scattered(remnant);
  return {
    // In a cloud they keep the room that its star will need.
    radius:
      Math.max(phase === 'nebula' ? 0.7 : 0.35, surface) +
      (lost ? 4 * blown : 1.5 * blown * Math.exp(1 - blown)),
    left: lost ? 1 - smoothstep(0.1, 1.5, blown) : 1,
  };
}

/** Aim clear of the text on the left of wide screens and below a tall sky. */
export function starCentre(width: number, height: number) {
  return width > height
    ? { x: 0.67 * width, y: 0.465 * height }
    : { x: 0.5 * width, y: 0.3 * height };
}

/** Distance of the camera, in scene units. */
export function cameraDistance(state: StarState): number {
  const after = Math.max(0, state.ejecta);
  if (state.phase === 'nebula') return lerp(13.5, 10.8, smoothstep(0, BIRTH, state.formation));
  if (state.phase === 'implosion') return lerp(10.8, 9.6, state.implosion);
  if (state.remnant === 'black-hole') {
    // Step back from the biggest ones, or their planets would hit the camera.
    return lerp(15, 11.2 + 5 * Math.max(0, holeRadius(state) - 0.36), smoothstep(3, 10, after));
  }
  if (state.remnant === 'neutron-star') return lerp(15, 12.4, smoothstep(3, 10, after));
  if (state.ejecta >= 0) return lerp(10.8, 12.6, smoothstep(0, 6, after));
  return 10.8;
}

export interface Outburst {
  /** Seconds since it started. */
  age: number;
  strength: number;
}

/** Extra light from flares and novas, 0 when the star is calm. */
export function flareAt(life: Life, state: StarState): number {
  if (state.remnant) return 0;
  let light = 0;
  for (const { kind, at, strength } of life.events) {
    if (kind !== 'nova' && kind !== 'flare' && kind !== 'ignition') continue;
    const age = state.time - at;
    if (age < -0.25 || age > 4) continue;
    const rise = smoothstep(-0.25, 0.1, age);
    light += rise * Math.exp(-Math.max(0, age) * 1.5) * strength * (kind === 'nova' ? 1.5 : 0.9);
  }
  // The first active week after a long silence reignites the photosphere.
  if (state.time <= BIRTH + BURN) {
    const from = Math.max(26, state.week - (4 * life.endWeek) / BURN);
    for (let w = Math.floor(state.week); w >= from; w--) {
      if (!life.history.commits[w] || life.history.commits[w - 1]) continue;
      let quiet = 1;
      while (quiet < 26 && !life.history.commits[w - quiet - 1]) quiet++;
      if (quiet === 26) {
        const seconds = ((state.week - w) * BURN) / life.endWeek;
        light += smoothstep(0, 0.35, seconds) * Math.exp(-seconds * 0.8);
        break;
      }
    }
  }
  return Math.min(2, light);
}

const NOVA_SECONDS = 4;

/** The nova in progress, if any: a rewrite blows the surface of the star away. */
function novaAt(life: Life, state: StarState): Outburst | null {
  if (state.ejecta >= 0) return null;
  const nova = life.events.findLast(
    ({ kind, at }) => kind === 'nova' && at <= state.time && state.time - at < NOVA_SECONDS,
  );
  return nova ? { age: state.time - nova.at, strength: nova.strength } : null;
}

export interface GasProfile {
  /** Radius of the ball that contains all the gas. */
  bound: number;
  /** Radius and thickness of the shell. */
  radius: number;
  thickness: number;
  density: number;
  /** 0 for a cloud, 1 for a shell. */
  shell: number;
  /** 0 to 1: how much of the gas is drawn out into threads. */
  filaments: number;
  /** 0 to 1: dark lanes that swallow the light behind them. */
  dust: number;
  /** 0 to 1: how much the colours sort themselves from the centre outwards. */
  sorting: number;
  /** Radius of the bubble that the light of the star keeps clear. */
  cavity: number;
  /** Size of the details: higher is finer. */
  scale: number;
  /** Light the star throws on the gas around it. */
  light: number;
  inner: Rgb;
  outer: Rgb;
  glow: Rgb;
}

/** The gas around the star, if there is any. `tint` is the main language. */
export function gasAt(state: StarState, tint: Rgb): GasProfile | null {
  if (state.cloud > 0) return birthCloud(state, tint);
  // A project can outlive its supernova by years. The smoke does not.
  if (state.ejecta < 0 || state.ejecta > 22) return null;
  return state.phase === 'shedding' || state.remnant === 'white-dwarf'
    ? planetaryNebula(state.ejecta)
    : supernovaRemnant(state.ejecta, state.remnant === 'black-hole');
}

function birthCloud(state: StarState, tint: Rgb): GasProfile {
  const t = state.formation / BIRTH;
  const collapse = smoothstep(0.26, 0.9, t);
  return {
    bound: lerp(5.5, 3.2, collapse),
    radius: 0,
    thickness: 1,
    density: 0.26 * state.cloud,
    shell: 0,
    filaments: 0.7,
    dust: 0.54,
    sorting: 0,
    // The same threads, pulled together as the cloud falls in.
    scale: lerp(0.56, 1, collapse),
    cavity: 1.8 * state.ignition,
    light: 0.04 + 1.8 * collapse ** 3 + 0.8 * state.ignition,
    inner: mix(OXYGEN, tint, 0.38 + 0.35 * collapse),
    outer: mix(HYDROGEN, tint, 0.38),
    glow: blackbody(state.temperature, 1.6),
  };
}

function planetaryNebula(age: number): GasProfile {
  const size = 1.3 + 2.5 * (1 - Math.exp(-age * 0.17));
  return {
    bound: size * 1.5,
    radius: size * 0.82,
    thickness: size * 0.24,
    density: 0.85 * smoothstep(0, 2.5, age),
    shell: 1,
    filaments: 0.4,
    dust: 0.15,
    sorting: 0.9,
    cavity: 0,
    scale: 2.6 / size,
    light: 0.12,
    inner: OXYGEN,
    outer: mix(HYDROGEN, SULPHUR, 0.2),
    glow: [0.35, 0.6, 1],
  };
}

function supernovaRemnant(age: number, hole: boolean): GasProfile {
  // Sedov-Taylor: a blast wave slows down as it sweeps up matter, r ∝ t^0.4.
  const size = 0.35 + 1.12 * age ** 0.4;
  const heat = Math.exp(-age * 1.05);
  // A black hole must stay black, so the gas in front of it clears.
  const clearing =
    (hole ? 0.93 : 0.2) * smoothstep(3.5, 9, age) + 0.07 * Number(hole) * smoothstep(14, 22, age);
  return {
    bound: size * 1.45,
    radius: size,
    thickness: size * 0.2,
    density: lerp(1.25, 3.4, heat) * (1 - clearing),
    shell: 1,
    filaments: 0.97,
    dust: 0.25 * (1 - heat),
    sorting: 0.5,
    cavity: 0,
    scale: 4.6 / size,
    light: heat * 7,
    inner: mix(OXYGEN, [5, 4.4, 3.8], heat),
    outer: mix(mix(HYDROGEN, SULPHUR, 0.55), [6, 2.4, 0.6], heat),
    glow: [1, 0.85, 0.7],
  };
}

/** The flash of a supernova, 0 to 1. */
export const flashAt = (state: StarState) =>
  state.phase === 'supernova' ? Math.exp(-state.ejecta * 2.4) : 0;

/** Matter in flight: the ejecta of a supernova, or the skin of a nova. */
export function blastAt(life: Life, state: StarState): BlastProfile | null {
  if (state.ejecta >= 0) {
    if (life.fate === 'white-dwarf' || state.ejecta > 12) return null;
    return {
      age: state.ejecta,
      start: 0.1,
      reach: 5.2,
      drag: 0.85,
      gain: 2.6,
      share: 1,
      shock: 1.6,
      shockSpeed: 8.5,
      hot: [1, 0.94, 0.86],
      warm: [1, 0.42, 0.1],
      cold: [0.7, 0.06, 0.04],
    };
  }
  const nova = novaAt(life, state);
  if (!nova) return null;
  const { temperature } = state;
  return {
    age: nova.age,
    start: displayRadius(state) * 0.98,
    reach: 1.5 + 1.6 * nova.strength,
    drag: 1.1,
    gain: 0.9 + 0.8 * nova.strength,
    share: 0.35 + 0.4 * nova.strength,
    shock: 0.55 * nova.strength,
    shockSpeed: 3.4,
    hot: blackbody(temperature * 1.3, 1),
    warm: blackbody(temperature, 2),
    cold: blackbody(Math.min(temperature, 3200) * 0.8, 2.4),
  };
}
