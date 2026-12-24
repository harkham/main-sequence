/**
 * What a star sounds like. As for the picture, all of it is a function of time: the
 * same second of the same life always asks for the same sound, and jumping anywhere
 * is free. Nothing here makes a noise. See src/audio for the orchestra.
 */

import { type Duel, FALL } from './duel.ts';
import {
  BIRTH,
  BURN,
  FLASH_AT,
  hasEpilogue,
  INFALL,
  type Life,
  type StarState,
  timeOfWeek,
  weekAtTime,
} from './life.ts';
import { clamp, lerp, logLerp, SUN_TEMPERATURE, smoothstep } from './physics.ts';
import { FLIGHT, type ProfileStory, RETURN, type Scene, sceneAt, TITLE } from './profile.ts';
import { hash } from './random.ts';
import { flashOfLight, replayAt, replayLight, replayTiming } from './replay.ts';
import { gatherSeconds, NOTICE, scattered } from './stargazers.ts';
import {
  collisionResult,
  IMPACT,
  mergedDisc,
  type Outcome,
  SEPARATION,
  TOUCH,
  touchOf,
} from './studio.ts';

/** The continuous sounds in a scene. Filter cutoffs are in hertz. */
export interface Mix {
  /** Temperature and activity set the upper limit of the surface noise. */
  colour: number;
  /** Low oscillations and the relative speed of the stellar sounds. */
  deep: number;
  speed: number;
  wind: number;
  gust: number;
  /** The boiling surface of a star. */
  fire: number;
  /** Gas around a black hole. */
  disc: number;
  /** A pulsar. */
  pulse: number;
  /** What is left of all of the above, when something louder happens. */
  room: number;
  /** Two bodies that circle each other. */
  pair?: readonly [Body, Body];
}

export interface Body {
  speed: number;
  level: number;
  /** From -1, on the left, to 1. */
  pan: number;
}

/** Something that happens once. */
export interface Cue {
  /** Seconds of the story. */
  at: number;
  sound: string;
  level: number;
  /** Speed, and pitch with it. */
  rate?: number;
  pan?: number;
  /** Seconds of the sound to skip. */
  from?: number;
  /** It leads to something: it stops with the story. */
  tied?: boolean;
}

export const NOTHING: Mix = {
  colour: 900,
  deep: 0,
  speed: 1,
  wind: 0,
  gust: 500,
  fire: 0,
  disc: 0,
  pulse: 0,
  room: 1,
};

/** Seconds for a pulsar to turn once, on screen as in the ears: PSR B0329+54. */
export const TURN = 0.7145;

/** Seconds of the riser, and those of its last part, see audio/instruments.ts. */
export const RISER = FLASH_AT;
/** Seconds the riser needs before the flash when a living star gives way. */
const WARNING = 4;
/** Seconds of the approach of something that flies by, and of the chirp. */
export const PASSING = 1.5;
export const CHIRP = 6;
/** Seconds for fusion to catch. */
const CATCH = 0.45;

/**
 * For solar-like oscillations the frequency of maximum power scales roughly
 * as surface gravity divided by the square root of temperature. Use this as
 * a proxy across the simulation and compress decades of change into an audible
 * range. The mass and radius are already in solar units.
 */
function surfaceSpeed({ mass, radius, temperature }: StarState) {
  const gravity = mass / radius ** 2;
  const relative = gravity * Math.sqrt(SUN_TEMPERATURE / temperature);
  return clamp(1.5 * relative ** 0.1, 0.64, 2);
}

/** What the simulated star contributes to the mix at this instant. */
export function starMix(state: StarState): Mix {
  const { cloud, ignition, implosion, ejecta, remnant, accretion } = state;
  if (remnant === 'black-hole') {
    const after = smoothstep(0.9, 5, ejecta);
    return {
      ...NOTHING,
      // The disc supplies the sound. As the gas drains, the bass dies with it.
      deep: 0.16 * after * accretion,
      disc: 0.55 * after * accretion,
      speed: clamp((10 / state.mass) ** 0.25, 0.65, 1.2),
    };
  }
  if (remnant === 'neutron-star') {
    return {
      ...NOTHING,
      pulse: smoothstep(1.5, 6, ejecta),
    };
  }
  // A white dwarf: the wind drops, and what is left is small, high and far away.
  const bare = ejecta < 0 ? 0 : smoothstep(0.5, 5, ejecta);
  const heat = clamp(Math.log(state.temperature / 2800) / Math.log(40_000 / 2800));
  const burning = ignition * (1 - bare);
  const infall = cloud * smoothstep(INFALL, BIRTH, state.formation) * (1 - ignition);
  const swelling = state.phase === 'swelling' || state.phase === 'implosion';
  return {
    ...NOTHING,
    colour:
      lerp(logLerp(420, 3600, heat ** 0.8), 2600, bare) *
      lerp(0.6, 1, ignition) *
      lerp(1, 0.6 + 2.2 * state.activity, burning),
    deep: 0.4 * infall + (0.13 + 0.08 * state.activity) * burning + 0.045 * bare,
    speed: surfaceSpeed(state),
    wind:
      0.22 * cloud * (1 - 0.7 * ignition) +
      0.33 * infall +
      (ejecta >= 0 ? 0.24 * Math.exp(-ejecta / 5) : 0),
    gust: 420 + 500 * ignition,
    // The surface of a giant is so wide that it boils slowly, and is heard more. Every
    // busy week stirs it.
    fire:
      burning *
      lerp(0.54, 0.39, heat) *
      (swelling ? 1.2 : lerp(0.59, 0.36, heat) + 1.25 * state.activity),
    // The core takes everything with it, then there is only the blast.
    room: 1 - 0.97 * smoothstep(0, 0.8, implosion),
  };
}

/** The moment of the supernova, on the clock of the life, or null when there is none. */
export function flashOf(life: Life) {
  if (life.collapse) return life.collapse.at;
  return hasEpilogue(life) && life.fate !== 'white-dwarf' ? BIRTH + BURN + FLASH_AT : null;
}

/**
 * The crowd of GitHub stars comes in with a wind that rises. Each ring closes on a
 * soft blow, heavier than the last, and so does the crowd itself.
 */
export function crowdCues(stars: number, start: number): Cue[] {
  if (stars <= 0) return [];
  const seconds = gatherSeconds(stars);
  const after = (count: number) => (seconds * Math.log(1 + count)) / Math.log(1 + stars);
  const rings = [1e3, 1e4, 1e5, 1e6].filter((count) => seconds - after(count) > 0.3);
  return [...rings, stars].map((count) => {
    const weight = clamp(Math.log10(1 + count) / 6);
    return {
      at: start + after(count),
      sound: 'land',
      level: 0.06 + 0.3 * weight ** 1.5,
      rate: 1.7 - 0.9 * weight,
    };
  });
}

/** The wind of that crowd, until the last one lands. */
function crowdWind(mix: Mix, stars: number, age: number): Mix {
  const seconds = gatherSeconds(stars);
  if (stars <= 0 || age <= 0 || age > seconds + 1) return mix;
  const crowd = clamp(Math.log10(1 + stars) / 5);
  const wind =
    0.34 * crowd * smoothstep(0, seconds, age) * (1 - smoothstep(0, 0.35, age - seconds));
  return {
    ...mix,
    wind: Math.max(mix.wind, wind),
    gust: Math.max(mix.gust, logLerp(320, 320 + 1500 * crowd, clamp(age / seconds))),
  };
}

/** The whole life of a star in the repository view. */
export function lifeCues(life: Life): Cue[] {
  const cues = crowdCues(life.history.stars, BIRTH);
  const { light } = life;
  if (light) cues.push({ at: light.lit - CATCH, sound: 'ignite', level: 0.5 });
  const flash = flashOf(life);
  for (const { kind, at, strength } of life.events) {
    if (flash !== null && Math.abs(at - flash) < 0.6) continue;
    if (kind === 'release') cues.push({ at, sound: 'wave', level: 0.3 + 0.2 * strength });
    if (kind === 'nova') cues.push({ at, sound: 'nova', level: 0.4 + 0.35 * strength });
    if (kind === 'flare')
      cues.push({ at, sound: 'nova', level: 0.16 + 0.18 * strength, rate: 1.5 });
  }
  // Newcomers bring a planet that flies past us to its orbit. One at a time, after the
  // crowd: those who were there from the start came with the star.
  let free = BIRTH + gatherSeconds(life.history.stars);
  const arrivals = life.history.contributors
    .map(({ firstWeek }) => timeOfWeek(life, firstWeek))
    .sort((a, b) => a - b);
  for (const [i, at] of arrivals.entries()) {
    if (at < free || !light || at < light.lit) continue;
    free = at + 1;
    const rate = 1.25 + 0.3 * ((i * 0.618) % 1);
    const pan = 0.6 * Math.sin(i * 2.4 + 1);
    cues.push({ at: at - PASSING / rate, sound: 'pass', level: 0.17, rate, pan });
  }
  if (flash !== null) {
    const from = life.collapse ? RISER - WARNING : 0;
    cues.push(
      { at: flash - RISER + from, sound: 'riser', level: 0.62, from, tied: true },
      { at: flash, sound: 'boom', level: 0.41 },
    );
  } else if (hasEpilogue(life)) {
    // No explosion: a long breath out.
    const at = BIRTH + BURN + FLASH_AT - 1.2;
    cues.push(
      { at, sound: 'nova', level: 0.3, rate: 0.55 },
      { at: at + 0.4, sound: 'wave', level: 0.22 },
    );
  }
  return cues.sort((a, b) => a.at - b.at);
}

/** The repository view adds the crowd, which the state of a star does not know. */
export function lifeMix(life: Life, state: StarState): Mix {
  const mix = starMix(state);
  return scattered(state.remnant) ? mix : crowdWind(mix, life.history.stars, state.time - BIRTH);
}

// ---- The film of an account

/** 0 to 1: how fast the camera flies. */
export function rushAt(story: ProfileStory, time: number) {
  const { scenes, finale } = story;
  const first = scenes[0];
  if (!first) return 0;
  const arc = (from: number, to: number) => Math.sin(Math.PI * clamp((time - from) / (to - from)));
  if (time < first.arrive) return arc(TITLE, first.arrive) ** 1.5;
  if (time >= finale) return 0.75 * arc(finale, finale + RETURN) ** 1.5;
  const scene = scenes.findLast(({ arrive }) => arrive <= time);
  return scene && time > scene.leave ? arc(scene.leave, scene.leave + FLIGHT) ** 1.2 : 0;
}

/** Without its commits, a star has a portrait: it burns, and that is all we know. */
const PORTRAIT: Mix = {
  ...NOTHING,
  colour: 1500,
  deep: 0.14,
  fire: 0.36,
};

const LEVELS = ['deep', 'wind', 'fire', 'disc', 'pulse'] as const;

export function filmMix(story: ProfileStory, lives: ReadonlyMap<string, Life>, time: number): Mix {
  const { finale, duration } = story;
  const scene = sceneAt(story, time);
  const rush = rushAt(story, time);
  const space: Mix = { ...NOTHING, wind: 0.13 };
  let mix = space;
  if (time >= finale) {
    // The camera pulls back. Let the last wave and the crowd die away.
    const end = 1 - smoothstep(duration - 2.2, duration, time);
    mix = { ...space, wind: space.wind * end };
  } else if (scene) {
    const life = lives.get(scene.project.repo);
    const age = time - scene.time;
    const state = life && replayAt(scene, life, time);
    const near = state ? starMix(state) : PORTRAIT;
    // Leave the star as the camera does.
    const away = smoothstep(scene.leave - 0.2, scene.leave + 0.45, time);
    mix = { ...near };
    for (const key of LEVELS) mix[key] = lerp(near[key], space[key], away);
    mix.colour = lerp(near.colour, space.colour, away);
    mix.speed = lerp(near.speed, space.speed, away);
    if (!scattered(state?.remnant ?? null)) mix = crowdWind(mix, scene.project.stars, age - NOTICE);
  }
  return {
    ...mix,
    wind: Math.max(mix.wind, 0.42 * rush),
    gust: Math.max(mix.gust, lerp(320, 1500, rush)),
  };
}

export function filmCues(story: ProfileStory, lives: ReadonlyMap<string, Life>): Cue[] {
  const { scenes, births, finale, stars } = story;
  const cues: Cue[] = [];
  const first = scenes[0];
  if (first) cues.push({ at: TITLE - 0.4, sound: 'wave', level: 0.24 });
  for (const [i, scene] of scenes.entries()) {
    const side = i % 2 ? 1 : -1;
    // No two fly-bys are quite the same.
    const rate = 0.88 + 0.26 * ((i * 0.618) % 1);
    const life = lives.get(scene.project.repo);
    const light = life && replayLight(scene, life);
    // Too few commits, and nothing lights up. Without them, it is a portrait: it burns.
    const lit = light ? flashOfLight(light) : 0;
    if (light !== null) cues.push({ at: scene.time + lit - CATCH, sound: 'ignite', level: 0.55 });
    cues.push(
      ...crowdCues(scene.project.stars, scene.time + NOTICE),
      // The camera brushes past the star as it leaves for the next one.
      {
        at: scene.leave + 0.42 - PASSING / rate,
        sound: 'pass',
        level: 0.6,
        rate,
        pan: side * 0.3,
      },
    );
    if (life) cues.push(...replayCues(scene, life));
  }
  // The other repositories light up along the way.
  const visited = new Set<Scene['project']>(scenes.map(({ project }) => project));
  for (const [i, { project, time }] of births.entries()) {
    if (visited.has(project)) continue;
    // Small and far away: a puff, not a blast.
    const rate = 1.6 + 0.1 * (hash(project.repo) % 8);
    const pan = 0.8 * Math.sin(i * 2.4);
    cues.push({ at: time - CATCH / rate, sound: 'ignite', level: 0.1, rate, pan });
  }
  if (first) {
    // The sums appear: a last count, for all the stars of the account together.
    const sums = finale + RETURN * 0.6;
    cues.push({ at: sums, sound: 'wave', level: 0.42 }, ...crowdCues(stars, sums + 0.2));
  }
  return cues.sort((a, b) => a.at - b.at);
}

/** The events of a life that goes by in six seconds, on the clock of the film. */
function replayCues(scene: Scene, life: Life): Cue[] {
  const timing = replayTiming(scene, life);
  const at = (time: number) =>
    time <= BIRTH + BURN
      ? scene.time + timing.atWeek(weekAtTime(life, time))
      : scene.time +
        lerp(timing.burnEnd, timing.end, (time - BIRTH - BURN) / (life.duration - BIRTH - BURN));
  const cues: Cue[] = [];
  const flash = flashOf(life);
  let last = -9;
  for (const event of life.events) {
    if (event.kind !== 'release' && event.kind !== 'nova') continue;
    const when = at(event.at);
    // They come thick and fast: leave room between two of them.
    if (when - last < 0.7 || (flash !== null && Math.abs(when - at(flash)) < 1)) continue;
    last = when;
    cues.push({
      at: when,
      sound: event.kind === 'nova' ? 'nova' : 'wave',
      level: 0.16 + 0.14 * event.strength,
      rate: event.kind === 'nova' ? 1.3 : 1,
    });
  }
  if (flash !== null) {
    const when = at(flash);
    const lead = Math.min(1.15, when - scene.time);
    cues.push(
      { at: when - lead, sound: 'riser', level: 0.55, from: RISER - lead, tied: true },
      { at: when, sound: 'boom', level: 0.41 },
    );
  } else if (hasEpilogue(life))
    cues.push({ at: at(BIRTH + BURN + 4.5), sound: 'nova', level: 0.2, rate: 0.7 });
  return cues;
}

// ---- When two projects collide

/** Where a pair is: how far apart, and where each one is across the picture, -1 to 1. */
export interface Orbit {
  separation: number;
  sides: readonly [number, number];
}

/** Two stars in orbit, before, during and after their fall. */
export function pairMix(
  [a, b]: readonly [StarState, StarState],
  { separation, sides }: Orbit,
  collision: number | null,
  forced?: Outcome,
): Mix {
  const { end, body } = collisionResult(a, b, forced);
  const close = clamp(1 - separation / SEPARATION);
  // Compress the rise in orbital frequency as the separation shrinks.
  const approach = (SEPARATION / Math.max(separation, 0.55)) ** 0.4;
  const voice = (state: StarState, side: number): Body => ({
    speed: (state.remnant === 'black-hole' ? 0.7 : 1) * approach,
    level: 0.12 + 0.28 * close,
    pan: clamp(1.6 * side, -0.9, 0.9),
  });
  const time = collision ?? 0;
  const age = time - IMPACT;
  const holes = a.remnant === 'black-hole' || b.remnant === 'black-hole';
  if (collision === null || age < 0) {
    const tension = collision === null ? 0 : smoothstep(1, TOUCH, time);
    const calm = holes
      ? starMix({ ...body, remnant: 'black-hole', ejecta: 99, accretion: 0.4 })
      : PORTRAIT;
    const gone = collision === null ? 0 : smoothstep(IMPACT - 0.8, IMPACT - 0.16, time);
    return {
      ...calm,
      colour: calm.colour * (1 + tension),
      pair: [voice(a, sides[0]), voice(b, sides[1])],
      room: 1 - 0.97 * gone,
    };
  }
  // The chirp dies away before the new disc begins to glow.
  if (end === 'Black hole merger') {
    return starMix({ ...body, ejecta: 99, accretion: mergedDisc(time) });
  }
  if (end === 'Stellar merger') {
    const star = starMix({ ...body, phase: 'burning', ejecta: -1 });
    return {
      ...star,
      wind: 0.4 * Math.exp(-age / 2.5),
      fire: Math.min(1, star.fire * (1 + 2 * Math.exp(-age / 3))),
      room: smoothstep(-0.1, 2, age),
    };
  }
  const left = starMix({ ...body, ejecta: end === 'Kilonova' ? age * 1.2 : age + 1 });
  return {
    ...left,
    wind: Math.max(left.wind, 0.3 * Math.exp(-age / 3)),
    room: smoothstep(end === 'Tidal disruption' ? -2 : 0.2, 2.5, age),
  };
}

export function clashCues(end: Outcome): Cue[] {
  const riser: Cue = {
    at: IMPACT - RISER,
    sound: 'riser',
    level: 0.6,
    tied: true,
  };
  switch (end) {
    case 'Black hole merger':
      return [{ at: IMPACT - CHIRP, sound: 'chirp', level: 0.43, tied: true }];
    case 'Tidal disruption':
      return [
        { at: 3.2, sound: 'plunge', level: 0.4, rate: 0.36, tied: true },
        { at: TOUCH - 0.8, sound: 'pass', level: 0.7, rate: 0.7 },
        { at: IMPACT, sound: 'nova', level: 0.75, rate: 0.6 },
        { at: IMPACT + 0.7, sound: 'plunge', level: 0.5, rate: 0.6, pan: 0.4 },
        { at: IMPACT + 3, sound: 'plunge', level: 0.36, rate: 0.75, pan: -0.4 },
      ];
    case 'Kilonova':
      return [
        riser,
        { at: IMPACT, sound: 'boom', level: 0.36, rate: 1.2 },
        { at: IMPACT + 0.03, sound: 'wave', level: 0.3, rate: 1.5 },
        // The two jets break through at the poles.
        { at: IMPACT + 1.5 - PASSING / 1.4, sound: 'pass', level: 0.42, rate: 1.4, pan: -0.5 },
        { at: IMPACT + 1.7 - PASSING / 1.6, sound: 'pass', level: 0.42, rate: 1.6, pan: 0.5 },
      ];
    case 'Core collapse':
      return [riser, { at: IMPACT, sound: 'boom', level: 0.41 }];
    default:
      return [
        { ...riser, level: 0.45 },
        { at: touchOf(end) - 0.3, sound: 'ignite', level: 0.5, rate: 0.7 },
        { at: IMPACT, sound: 'boom', level: 0.34, rate: 0.85 },
        { at: IMPACT + 1.6, sound: 'ignite', level: 0.7 },
      ];
  }
}

/** Each change of leader is a gust of gas. Then comes the collision, with its own sounds. */
export function duelCues({ upsets, end }: Pick<Duel, 'upsets' | 'end'>): Cue[] {
  return [
    ...upsets.map(({ at, side }) => ({
      at,
      sound: 'wave',
      level: 0.3,
      rate: 0.8,
      pan: side ? 0.3 : -0.3,
    })),
    ...clashCues(end).map((cue) => ({ ...cue, at: cue.at + FALL })),
  ].sort((a, b) => a.at - b.at);
}

/** Between two views, and in front of the maps: only space. */
export function driftMix(speed = 0): Mix {
  return {
    ...NOTHING,
    wind: 0.12 + 0.4 * speed,
    gust: lerp(300, 1700, speed),
  };
}
