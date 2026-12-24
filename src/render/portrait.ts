/** What the star of a repository looks like, from what its public listing says. */

import { BIRTH, type StarState } from '../core/life.ts';
import { blackbody, clamp, lerp, logLerp, smoothstep } from '../core/physics.ts';
import { hash, random } from '../core/random.ts';
import type { Project } from '../github/explore.ts';
import type { BlastProfile } from './blast.ts';
import { displayRadius, type GasProfile, type Rgb } from './direction.ts';

const DAY = 86_400_000;
/** Colours that sit well beside any language: sulphur, hydrogen, oxygen, argon. */
const GASES: Rgb[] = [
  [1, 0.3, 0.05],
  [0.86, 0.07, 0.13],
  [0.04, 0.48, 0.5],
  [0.46, 0.12, 0.86],
];

export interface Portrait {
  seed: number;
  /** Kelvin, and scene units. */
  temperature: number;
  radius: number;
  /** How close the camera comes. */
  range: number;
  archived: boolean;
  /** 0 to 1: how recently someone pushed. */
  vigour: number;
  tint: Rgb;
  accent: Rgb;
}

/**
 * The same grammar as in the life of a repository: work keeps a star hot and blue,
 * silence makes it cool and swell, and an archive leaves a white dwarf. `latest` is
 * the newest push of the account.
 */
export function portraitOf(project: Project, latest: number, tint: Rgb, index: number): Portrait {
  const seed = hash(project.repo);
  const next = random(seed);
  const { pushedAt, createdAt, stars, archived } = project;
  const active = pushedAt ?? createdAt;
  const idle = active === null ? 400 : Math.max(0, latest - active) / DAY;
  const age = clamp(Math.log1p(idle) / Math.log1p(900));
  const span = Math.max(0, (pushedAt ?? 0) - (createdAt ?? 0)) / DAY;
  const work = clamp(Math.log1p(span) / 8 + Math.log10(1 + stars) / 8);
  const radius = archived ? 0.42 : lerp(1.05, 1.75, 0.55 * work + 0.6 * age * age + 0.2 * next());
  return {
    seed: (seed % 1000) / 10,
    temperature: archived
      ? 28_000
      : logLerp(21_000, 3300, clamp(age ** 0.85 + (next() - 0.5) * 0.14)),
    radius,
    // Close-ups and wide shots take turns.
    range: [7.2, 6.2, 7.8][index % 3] ?? 7,
    archived,
    vigour: 1 - age,
    tint,
    accent: GASES[(seed >>> 4) % GASES.length] ?? [1, 0.3, 0.05],
  };
}

/** The size of a star whose life is known. The film likes them a little larger. */
export const replayRadius = (state: StarState) => Math.min(2.5, displayRadius(state) * 1.3);

/** How far from the centre the rings of a star may go in the film. */
export const REACH = 2.9;

/** The biggest giants are drawn smaller where their rings would not fit across the screen. */
export const besideRings = (radius: number) =>
  radius < 1.4 ? radius : 1.4 + 0.45 * (radius - 1.4);

/** `age` is the number of seconds since the star lit up. */
export function starOf(look: Portrait, age: number): StarState {
  const ignition = smoothstep(-0.35, 0.35, age);
  return {
    time: age,
    week: 0,
    phase: look.archived ? 'remnant' : 'burning',
    mass: 1,
    temperature: look.temperature,
    radius: look.temperature < 4200 ? 60 : 1,
    luminosity: 1,
    vitality: 0.3 * look.vigour,
    activity: 0.45 + 0.5 * look.vigour,
    commits: 0,
    formation: BIRTH + age,
    cloud: 0,
    ignition,
    implosion: 0,
    ejecta: -1,
    remnant: look.archived ? 'white-dwarf' : null,
    accretion: 0,
  };
}

/** The light of the ignition, which fades within a couple of seconds. */
export const burstOf = (age: number) =>
  smoothstep(-0.25, 0.08, age) * Math.exp(-Math.max(0, age) * 1.7);

export function gasOf(look: Portrait, age: number): GasProfile {
  const lit = smoothstep(-0.2, 1.1, age);
  const glow = blackbody(look.temperature, 1.6);
  if (look.archived)
    return {
      bound: 6.4,
      radius: 3.3 + 0.05 * age,
      thickness: 0.95,
      density: 0.95,
      shell: 1,
      filaments: 0.55,
      dust: 0.15,
      sorting: 0.85,
      cavity: 0,
      scale: 0.75,
      light: 0.12 + burstOf(age),
      inner: look.tint,
      outer: look.accent,
      glow,
    };
  // Keep the grains visible during the dive, then light up the surrounding gas.
  const fall = smoothstep(-1.3, -0.15, age) * (1 - lit);
  return {
    bound: 7.6 - 4.1 * fall,
    radius: 0,
    thickness: 1,
    // The light of the star blows a bubble in the cloud that made it.
    density: lerp(0.24, 0.4, lit) * lerp(1, 0.4, smoothstep(0.8, 4.2, age)),
    shell: 0,
    filaments: 0.8,
    dust: 0.9,
    sorting: 0,
    scale: (0.58 + (look.seed % 7) * 0.03) * (1 + fall),
    cavity: look.radius * lerp(0.2, 2.2, lit),
    light: 0.35 + 0.75 * lit + 3.2 * burstOf(age),
    inner: look.tint.map((c) => c * 2) as unknown as Rgb,
    outer: look.accent,
    glow,
  };
}

export function blastOf(look: Portrait, age: number): BlastProfile | null {
  if (age < 0 || age > 1.3) return null;
  return {
    age,
    start: look.radius * 0.98,
    reach: 3.4,
    drag: 0.9,
    // Its embers are gone before the GitHub stars arrive: nobody should count them.
    gain: 1.5 * (1 - smoothstep(0.45, 1.25, age)),
    share: 0.8,
    shock: 1.1,
    shockSpeed: 6,
    hot: blackbody(look.temperature * 1.3, 1),
    warm: look.tint.map((c) => c * 1.6) as unknown as Rgb,
    cold: look.accent,
  };
}
