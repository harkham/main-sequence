/**
 * What a star sounds like. As for the picture, all of it is a function of time: the
 * same second of the same life always asks for the same sound, and jumping anywhere
 * is free. Nothing here makes a noise. See src/audio for the orchestra.
 */

import {
  BIRTH,
  BURN,
  FLASH_AT,
  hasEpilogue,
  type Life,
  type StarState,
  timeOfWeek,
  weekAtTime,
} from './life.ts';
import { clamp, lerp, logLerp, smoothstep } from './physics.ts';
import { FLIGHT, type ProfileStory, RETURN, type Scene, sceneAt, TITLE } from './profile.ts';
import { hash } from './random.ts';
import { replayAt, replayTiming } from './replay.ts';
import { gatherSeconds, NOTICE, scattered } from './stargazers.ts';
import { collisionResult, IMPACT, type Outcome, SEPARATION, TOUCH } from './studio.ts';

/** The mood of a star, which decides on its chords. */
export type Mood = 'cloud' | 'bright' | 'dusk' | 'tense' | 'abyss' | 'ember' | 'glass';

/** Everything that lasts. Levels go from 0 to 1, colours are frequencies in hertz. */
export interface Mix {
  mood: Mood;
  /** Which chord of the mood, when the story decides and not the clock. */
  chord?: number;
  /** Strings, and voices above them. */
  warm: number;
  air: number;
  /** How much of their overtones get through. A hot star is a bright sound. */
  colour: number;
  /** The lowest note. */
  deep: number;
  wind: number;
  gust: number;
  /** The boiling surface of a star. */
  fire: number;
  /** Gas around a black hole. */
  disc: number;
  /** GitHub stars on their way. */
  glitter: number;
  /** A pulsar. */
  pulse: number;
  /** One note for each week with commits. */
  melody: number;
  /** The motif of the repository by itself, when its commits are not known. */
  theme: number;
  /** Notes that come from nowhere, when nothing else happens. */
  chimes: number;
  /** What is left of all of the above, when something louder happens. */
  room: number;
  /** Two bodies that circle each other. */
  pair?: readonly [Body, Body];
}

export interface Body {
  /** A MIDI note, with decimals: it glides. */
  note: number;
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
  /** A MIDI note, for a bell. */
  note?: number;
  /** Speed, and pitch with it. */
  rate?: number;
  pan?: number;
  /** How much of it the space around sends back, 0 to 1. */
  echo?: number;
  /** Seconds of the sound to skip. */
  from?: number;
  /** It leads to something: it stops with the story. */
  tied?: boolean;
}

export const NOTHING: Mix = {
  mood: 'cloud',
  warm: 0,
  air: 0,
  colour: 900,
  deep: 0,
  wind: 0,
  gust: 500,
  fire: 0,
  disc: 0,
  glitter: 0,
  pulse: 0,
  melody: 0,
  theme: 0,
  chimes: 0,
  room: 1,
};

/** How fast the beam of a pulsar turns on screen, in radians a second. */
export const SPIN = 1.1;

/** Seconds of the riser, and those of its last part, see audio/instruments.ts. */
const RISER = 5.7;
/** Seconds the riser needs before the flash when a living star gives way. */
const WARNING = 4;
/** Seconds of the approach of something that flies by, and of the chirp. */
const PASSING = 1.5;
const CHIRP = 6;
/** Seconds for fusion to catch. */
const CATCH = 0.45;

/** The sound of a star at one moment of its life. */
export function starMix(state: StarState): Mix {
  const { cloud, ignition, implosion, ejecta, remnant, vitality, accretion } = state;
  if (remnant === 'black-hole') {
    const after = smoothstep(0.9, 5, ejecta);
    return {
      ...NOTHING,
      mood: 'abyss',
      warm: 0.34 * after * (0.35 + 0.65 * accretion),
      air: 0.13 * after * (0.4 + 0.6 * accretion),
      colour: logLerp(260, 1500, accretion),
      deep: 0.52 * after,
      disc: 0.28 * after * accretion,
      gust: 300,
      wind: 0.05 * after,
      melody: 0.75 * smoothstep(4, 7, ejecta) * smoothstep(0.02, 0.2, accretion),
      chimes: after * (1 - smoothstep(0.02, 0.3, accretion)) * 0.5,
    };
  }
  if (remnant === 'neutron-star') {
    const after = smoothstep(1.2, 6, ejecta);
    return {
      ...NOTHING,
      mood: 'ember',
      warm: 0.2 * after,
      air: 0.2 * after,
      colour: 1100,
      deep: 0.2 * after,
      wind: 0.05 * after,
      pulse: smoothstep(1.5, 6, ejecta),
      chimes: 0.35 * smoothstep(5, 9, ejecta),
    };
  }
  // A white dwarf: the wind drops, and what is left rings like glass.
  const bare = ejecta < 0 ? 0 : smoothstep(0.5, 5, ejecta);
  const heat = clamp(Math.log(state.temperature / 2800) / Math.log(40_000 / 2800));
  const burning = ignition * (1 - bare);
  const swelling = state.phase === 'swelling' || state.phase === 'implosion';
  return {
    ...NOTHING,
    mood:
      ejecta >= 0
        ? 'glass'
        : swelling
          ? 'tense'
          : state.phase === 'nebula'
            ? 'cloud'
            : state.phase === 'giant'
              ? 'dusk'
              : 'bright',
    warm: lerp(0.32, 0.4, burning) * lerp(1, 0.45, bare),
    air: lerp(0.1, 0.2, ignition) * lerp(0.55, 1, heat) + 0.1 * bare,
    colour: lerp(logLerp(420, 3600, heat ** 0.8), 2600, bare) * lerp(0.6, 1, ignition),
    deep: swelling ? 0.3 : 0.1 * burning,
    wind: 0.38 * cloud * (1 - 0.7 * ignition) + (ejecta >= 0 ? 0.24 * Math.exp(-ejecta / 5) : 0),
    gust: 420 + 500 * ignition,
    // The surface of a giant is so wide that it boils slowly, and is heard more.
    fire: burning * lerp(0.26, 0.12, heat) * (swelling ? 1.5 : 1),
    melody: ignition * lerp(0.6, 1, vitality) * (1 - implosion) * (ejecta < 0 ? 1 : 0),
    chimes: 0.45 * cloud * (1 - ignition) + 0.8 * bare,
    // The core takes everything with it, then there is only the blast.
    room: 1 - 0.97 * smoothstep(0, 0.8, implosion),
  };
}

/** The moment of the supernova, on the clock of the life, or null when there is none. */
export function flashOf(life: Life) {
  if (life.collapse) return life.collapse.at;
  return hasEpilogue(life) && life.fate !== 'white-dwarf' ? BIRTH + BURN + FLASH_AT : null;
}

/** The notes that count the GitHub stars: 1, 3, 10, 30… each higher than the last. */
const LADDER = [65, 67, 70, 72, 74, 77, 79, 82, 84, 86, 89, 91, 94, 96];

/** The crowd lands: one note each for the first few, then for each step of a ladder. */
export function crowdCues(stars: number, start: number): Cue[] {
  if (stars <= 0) return [];
  const counts =
    stars <= 8
      ? Array.from({ length: stars }, (_, i) => i + 1)
      : [1, 3, 10, 30, 100, 300, 1e3, 3e3, 1e4, 3e4, 1e5, 3e5, 1e6].filter((n) => n <= stars);
  const seconds = gatherSeconds(stars);
  return counts.map((count, i) => {
    // A ring is complete at each tenfold past a hundred.
    const ring = count >= 1000 && Math.log10(count) % 1 === 0;
    return {
      at: start + (seconds * Math.log(1 + count)) / Math.log(1 + stars),
      sound: 'bell',
      note: LADDER[i] ?? 96,
      level: ring ? 0.19 : 0.12,
      pan: 0.7 * Math.sin(i * 2.4),
      echo: 0.7,
    };
  });
}

/** 1 while they land. */
const gathering = (stars: number, age: number) =>
  stars > 8
    ? clamp(Math.log10(stars) / 5) *
      smoothstep(0, 0.4, age) *
      (1 - smoothstep(gatherSeconds(stars), gatherSeconds(stars) + 1.2, age))
    : 0;

/** The whole life of a star in the repository view. */
export function lifeCues(life: Life): Cue[] {
  const cues: Cue[] = [
    { at: BIRTH - CATCH, sound: 'ignite', level: 0.5, echo: 0.4 },
    ...crowdCues(life.history.stars, BIRTH),
  ];
  const flash = flashOf(life);
  for (const { kind, at, strength } of life.events) {
    if (flash !== null && Math.abs(at - flash) < 0.6) continue;
    if (kind === 'release')
      cues.push({ at, sound: 'gong', level: 0.3 + 0.2 * strength, echo: 0.6 });
    if (kind === 'nova') cues.push({ at, sound: 'nova', level: 0.4 + 0.35 * strength, echo: 0.6 });
    if (kind === 'flare')
      cues.push({ at, sound: 'nova', level: 0.16 + 0.18 * strength, rate: 1.5, echo: 0.6 });
  }
  // Newcomers bow in with two notes, each at its own place around the star.
  for (const [i, { firstWeek }] of life.history.contributors.entries()) {
    const at = Math.max(BIRTH + 0.6, timeOfWeek(life, firstWeek));
    const pan = 0.8 * Math.sin(i * 2.4 + 1);
    const note = [58, 62, 65, 60, 67][i % 5] ?? 58;
    cues.push(
      { at, sound: 'bell', note, level: 0.2, pan, echo: 0.9 },
      { at: at + 0.18, sound: 'bell', note: note + 7, level: 0.13, pan, echo: 0.9 },
    );
  }
  if (flash !== null) {
    const from = life.collapse ? RISER - WARNING : 0;
    cues.push(
      { at: flash - RISER + from, sound: 'riser', level: 0.62, from, echo: 0.2, tied: true },
      { at: flash, sound: 'boom', level: 0.85, echo: 0.5 },
    );
  } else if (hasEpilogue(life)) {
    // No explosion: a long breath out.
    const at = BIRTH + BURN + FLASH_AT - 1.2;
    cues.push(
      { at, sound: 'nova', level: 0.3, rate: 0.55, echo: 0.9 },
      { at: at + 0.4, sound: 'gong', level: 0.22, rate: 1, echo: 0.9 },
    );
  }
  return cues.sort((a, b) => a.at - b.at);
}

/** The repository view adds the crowd, which the state of a star does not know. */
export function lifeMix(life: Life, state: StarState): Mix {
  const mix = starMix(state);
  const { stars } = life.history;
  if (scattered(state.remnant)) return mix;
  const landing = gathering(stars, state.time - BIRTH);
  // One thing at a time: the crowd first, then the tune.
  return { ...mix, glitter: 0.34 * landing, melody: mix.melody * (1 - 0.8 * landing) };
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
  mood: 'bright',
  warm: 0.36,
  air: 0.17,
  colour: 1500,
  deep: 0.08,
  fire: 0.15,
  theme: 0.8,
  chimes: 0.3,
};

const LEVELS = [
  'warm',
  'air',
  'deep',
  'wind',
  'fire',
  'disc',
  'glitter',
  'pulse',
  'melody',
  'theme',
  'chimes',
] as const;

export function filmMix(story: ProfileStory, lives: ReadonlyMap<string, Life>, time: number): Mix {
  const { scenes, finale, duration } = story;
  const scene = sceneAt(story, time);
  const rush = rushAt(story, time);
  const index = scenes.findLastIndex(({ time: at }) => at <= time);
  // On the way, the chord already is the one of the next star.
  const space: Mix = {
    ...NOTHING,
    mood: time >= finale ? 'bright' : 'cloud',
    chord: time >= finale ? 0 : index + 1,
    warm: 0.3,
    air: 0.16,
    colour: 900,
    deep: 0.12,
    chimes: 0.5,
  };
  let mix = space;
  if (time >= finale) {
    // Everything that was visited comes back in one chord, and the light goes out.
    const open = smoothstep(finale, finale + RETURN * 0.8, time);
    const end = 1 - smoothstep(duration - 2.2, duration, time);
    mix = {
      ...space,
      warm: lerp(0.3, 0.46, open) * lerp(0.35, 1, end),
      air: lerp(0.16, 0.36, open) * lerp(0.35, 1, end),
      colour: lerp(900, 3200, open),
      deep: 0.2,
      glitter: 0.12 * open * end,
      chimes: open,
    };
  } else if (scene) {
    const life = lives.get(scene.project.repo);
    const age = time - scene.time;
    const state = life && replayAt(scene, life, time);
    const near = state ? starMix(state) : { ...PORTRAIT };
    // Six seconds are short for a tune: its motif helps the commits. The ignition first.
    const theme = state ? 0.45 * near.melody : PORTRAIT.theme;
    near.theme = theme * smoothstep(0.3, 1.2, age);
    // Leave the star as the camera does.
    const away = smoothstep(scene.leave - 0.2, scene.leave + 0.45, time);
    mix = { ...near, chord: index };
    for (const key of LEVELS) mix[key] = lerp(near[key], space[key], away);
    mix.colour = lerp(near.colour, space.colour, away);
    if (!scattered(state?.remnant ?? null))
      mix.glitter = 0.36 * gathering(scene.project.stars, age - NOTICE);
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
  if (first) cues.push({ at: TITLE - 0.4, sound: 'gong', level: 0.24, echo: 0.9 });
  for (const [i, scene] of scenes.entries()) {
    const side = i % 2 ? 1 : -1;
    // No two fly-bys are quite the same.
    const rate = 0.88 + 0.26 * ((i * 0.618) % 1);
    cues.push(
      { at: scene.time - CATCH, sound: 'ignite', level: 0.55, echo: 0.5 },
      ...crowdCues(scene.project.stars, scene.time + NOTICE),
      // The camera brushes past the star as it leaves for the next one.
      {
        at: scene.leave + 0.42 - PASSING / rate,
        sound: 'pass',
        level: 0.6,
        rate,
        pan: side * 0.3,
        echo: 0.4,
      },
    );
    const life = lives.get(scene.project.repo);
    if (life) cues.push(...replayCues(scene, life));
  }
  // The other repositories light up along the way.
  const visited = new Set<Scene['project']>(scenes.map(({ project }) => project));
  for (const [i, { project, time }] of births.entries()) {
    if (visited.has(project)) continue;
    const note = LADDER[2 + (hash(project.repo) % 8)] ?? 77;
    cues.push({ at: time, sound: 'bell', note, level: 0.1, pan: Math.sin(i * 2.4), echo: 1 });
  }
  if (first) {
    // The sums appear: a last count, for all the stars of the account together.
    const sums = finale + RETURN * 0.6;
    cues.push({ at: sums, sound: 'gong', level: 0.42, echo: 0.8 }, ...crowdCues(stars, sums + 0.2));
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
      sound: event.kind === 'nova' ? 'nova' : 'gong',
      level: 0.16 + 0.14 * event.strength,
      rate: event.kind === 'nova' ? 1.3 : 1,
      echo: 0.7,
    });
  }
  if (flash !== null) {
    const when = at(flash);
    const lead = Math.min(1.15, when - scene.time);
    cues.push(
      { at: when - lead, sound: 'riser', level: 0.55, from: RISER - lead, echo: 0.2, tied: true },
      { at: when, sound: 'boom', level: 0.68, echo: 0.5 },
    );
  } else if (hasEpilogue(life))
    cues.push({ at: at(BIRTH + BURN + 4.5), sound: 'nova', level: 0.2, rate: 0.7, echo: 0.9 });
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
): Mix {
  const { end, body } = collisionResult(a, b);
  const close = clamp(1 - separation / SEPARATION);
  // The orbit speeds up as it shrinks, as separation^(-3/2). The notes climb with it.
  const climb = 18 * Math.log2(SEPARATION / Math.max(separation, 0.55)) * 0.5;
  const voice = (state: StarState, side: number, base: number): Body => ({
    // A black hole is the low voice, whatever it circles.
    note: (state.remnant === 'black-hole' ? base - 12 : base) + climb,
    level: 0.2 + 0.4 * close,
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
      mood: tension > 0.45 ? (holes ? 'abyss' : 'tense') : calm.mood,
      warm: calm.warm * (1 - 0.2 * tension),
      colour: calm.colour * (1 + tension),
      deep: Math.max(calm.deep, 0.35 * tension),
      melody: 0,
      theme: 0,
      chimes: 0.6 * (1 - tension),
      pair: [voice(a, sides[0], 53), voice(b, sides[1], 46)],
      room: 1 - 0.97 * gone,
    };
  }
  const settled = smoothstep(1, 6, age);
  if (end === 'Stellar merger') {
    const star = starMix({ ...body, phase: 'burning' });
    return {
      ...star,
      warm: star.warm * (0.3 + 0.7 * settled) * 1.15,
      air: star.air * settled * 1.5,
      wind: 0.4 * Math.exp(-age / 2.5),
      fire: star.fire * (1 + 2 * Math.exp(-age / 3)),
      melody: 0,
      chimes: 0.8 * settled,
      room: smoothstep(-0.1, 2, age),
    };
  }
  const left = starMix({ ...body, ejecta: end === 'Kilonova' ? age * 1.2 : age + 1 });
  return {
    ...left,
    // A kilonova forges gold, several times the mass of the Earth.
    glitter: end === 'Kilonova' ? 0.7 * smoothstep(0.3, 1.5, age) * Math.exp(-age / 4) : 0,
    disc: end === 'Black hole merger' ? 0.05 : left.disc,
    wind: Math.max(left.wind, 0.3 * Math.exp(-age / 3)),
    melody: 0,
    chimes: 0.4 * settled,
    room: smoothstep(end === 'Tidal disruption' ? -2 : 0.2, 2.5, age),
  };
}

export function clashCues(end: Outcome): Cue[] {
  const riser: Cue = {
    at: IMPACT - RISER,
    sound: 'riser',
    level: 0.6,
    echo: 0.25,
    tied: true,
  };
  switch (end) {
    case 'Black hole merger':
      return [
        { at: IMPACT - CHIRP, sound: 'chirp', level: 0.72, echo: 0.4, tied: true },
        { at: IMPACT, sound: 'gong', level: 0.75, rate: 0.5, echo: 0.9 },
      ];
    case 'Tidal disruption':
      return [
        { at: 3.2, sound: 'plunge', level: 0.4, rate: 0.36, echo: 0.6, tied: true },
        { at: TOUCH - 0.8, sound: 'pass', level: 0.7, rate: 0.7, echo: 0.5 },
        { at: IMPACT, sound: 'nova', level: 0.75, rate: 0.6, echo: 0.6 },
        { at: IMPACT + 0.7, sound: 'plunge', level: 0.5, rate: 0.6, pan: 0.4, echo: 0.6 },
        { at: IMPACT + 3, sound: 'plunge', level: 0.36, rate: 0.75, pan: -0.4, echo: 0.7 },
      ];
    case 'Kilonova':
      return [
        riser,
        { at: IMPACT, sound: 'boom', level: 0.75, rate: 1.2, echo: 0.55 },
        { at: IMPACT + 0.03, sound: 'gong', level: 0.6, rate: 2, echo: 0.8 },
        // The two jets break through at the poles.
        { at: IMPACT + 1.5 - PASSING, sound: 'pass', level: 0.6, rate: 1.4, pan: -0.5, echo: 0.6 },
        { at: IMPACT + 1.7 - PASSING, sound: 'pass', level: 0.6, rate: 1.6, pan: 0.5, echo: 0.6 },
      ];
    case 'Core collapse':
      return [riser, { at: IMPACT, sound: 'boom', level: 0.85, echo: 0.55 }];
    default:
      return [
        { ...riser, level: 0.45 },
        { at: TOUCH - 0.3, sound: 'ignite', level: 0.5, rate: 0.7, echo: 0.4 },
        { at: IMPACT, sound: 'boom', level: 0.55, rate: 0.85, echo: 0.6 },
        { at: IMPACT + 1.6, sound: 'ignite', level: 0.7, echo: 0.6 },
      ];
  }
}

/** Between two views, and in front of the maps: only space. */
export function driftMix(speed = 0): Mix {
  return {
    ...NOTHING,
    warm: 0.26,
    air: 0.14,
    colour: 800,
    deep: 0.12,
    wind: 0.45 * speed,
    gust: lerp(300, 1700, speed),
    chimes: 0.55,
  };
}
