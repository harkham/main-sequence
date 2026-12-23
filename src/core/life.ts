import { findEvents } from './events.ts';
import {
  BLACK_HOLE_MASS,
  clamp,
  fateOf,
  giantRadius,
  giantTemperature,
  lerp,
  logLerp,
  luminosityOf,
  mainSequenceRadius,
  mainSequenceTemperature,
  massFromCommits,
  remnantBody,
  smoothstep,
} from './physics.ts';
import { type History, type LifeEvent, type Phase, type Remnant, WEEK } from './types.ts';

/** Playback time is measured in seconds, and has up to three acts. */
export const BIRTH = 5;
export const BURN = 36;
export const EPILOGUE = 20;

/** Seconds after the start of the epilogue at which the star lets go. */
const SWELL_END = 4.5;
export const FLASH_AT = 5.7;
/** Seconds the core takes to fall in, and the light of the blast to fade. */
const IMPLOSION = FLASH_AT - SWELL_END;
const BLAST = 4.5;
/** Seconds a star that is too heavy swells before its core gives way. */
const WARNING = 2.8;
/** Seconds after the blast at which the black hole stands clear of the smoke. */
export const CLEAR = 9;
/** What still glows around a black hole that nobody feeds. */
const DORMANT = 0.05;

/** A repository with no commit for a year is considered dead. */
const SILENCE_WEEKS = 52;

export interface Tracks {
  commits: Float64Array;
  cumulative: Float64Array;
  mass: Float64Array;
  /** Recent pace over best sustained pace, 0 to 1. This is the star's fuel. */
  vitality: Float64Array;
  /** Commits of the week over the busiest week, 0 to 1. */
  activity: Float64Array;
}

export interface Life {
  history: History;
  tracks: Tracks;
  events: LifeEvent[];
  /** The week at which the burning act stops: today, or the collapse. */
  endWeek: number;
  /** Whether the repository is really dead. */
  dead: boolean;
  /** Whether the ending is imagined: the repository is alive, but what if? */
  hypothetical: boolean;
  /** How this star ends, or would end if commits stopped now. */
  fate: Remnant;
  /** When it became a black hole, if it did. A project can go on after that. */
  collapse: Collapse | null;
  duration: number;
}

export interface Collapse {
  /** Playback time of the explosion, in seconds. */
  at: number;
  /** The first week that is too heavy. */
  week: number;
  /** Above 1 when today is so close that the blast must hurry, see pace.ts. */
  haste: number;
}

export interface StarState {
  time: number;
  /** Weeks since the first commit, with decimals. It stops with the commits. */
  week: number;
  phase: Phase;
  /** Solar masses, kelvin, solar radii, solar luminosities. */
  mass: number;
  temperature: number;
  radius: number;
  luminosity: number;
  vitality: number;
  activity: number;
  commits: number;
  /** 0 to 1: how much of the birth cloud is still there. */
  cloud: number;
  /** 0 to 1: whether fusion has started. */
  ignition: number;
  /** 0 to 1: the core falling in on itself. */
  implosion: number;
  /** Seconds since the outer layers were ejected, or -1. */
  ejecta: number;
  remnant: Remnant | null;
  /** 0 to 1: how much matter falls into the black hole, and lights its disc. */
  accretion: number;
}

/** How much one step changes an average that forgets half of its past in `halfLife` steps. */
const decay = (halfLife: number) => 1 - 0.5 ** (1 / halfLife);

/** The same, but a plain mean for as long as there is little past to forget. */
const averageRate = (halfLife: number, step: number) => Math.max(decay(halfLife), 1 / (step + 1));

/** Weeks before a pace counts as one the project has sustained. */
const WARM_UP = 12;

/**
 * Importing ten years of history in one go is not a pace anyone sustained. A
 * week counts for at most four times a busy one, the 75th percentile.
 */
function paceCeiling(commits: number[]): number {
  const active = commits.filter((c) => c > 0).sort((a, b) => a - b);
  return 4 * (active[Math.floor(active.length * 0.75)] ?? 1);
}

function buildTracks(history: History, weeks: number): Tracks {
  const commits = new Float64Array(weeks);
  const cumulative = new Float64Array(weeks);
  const mass = new Float64Array(weeks);
  const vitality = new Float64Array(weeks);
  const activity = new Float64Array(weeks);

  const attributed = history.commits.reduce((sum, c) => sum + c, 0);
  // GitHub only dates a part of the commits. Assume that the others kept the same rhythm.
  const scale = attributed > 0 ? Math.max(1, history.totalCommits / attributed) : 1;

  const ceiling = paceCeiling(history.commits) * scale;
  // A busy week can turn a giant back into a normal star. Give it a third of a
  // second on screen, whatever the age of the project.
  const settle = decay(Math.max(0.5, weeks * 0.01));

  let total = 0;
  let recent = 0;
  let sustained = 0;
  let best = 0;
  let busiest = 1;

  for (let w = 0; w < weeks; w++) {
    const c = (history.commits[w] ?? 0) * scale;
    const pace = Math.min(c, ceiling);
    total += c;
    busiest = Math.max(busiest, c);
    recent += (pace - recent) * averageRate(20, w);
    sustained += (pace - sustained) * averageRate(52, w);
    // A few good weeks at the very start are not a record yet.
    if (w >= WARM_UP) best = Math.max(best, sustained);

    const target = clamp(recent / (Math.max(best, sustained) || 1));
    const before = vitality[w - 1] ?? target;
    commits[w] = c;
    cumulative[w] = total;
    mass[w] = massFromCommits(total);
    vitality[w] = before + (target - before) * settle;
  }
  for (let w = 0; w < weeks; w++) activity[w] = (commits[w] ?? 0) / busiest;

  return { commits, cumulative, mass, vitality, activity };
}

function lastActiveWeek(history: History): number {
  return Math.max(
    0,
    history.commits.findLastIndex((c) => c > 0),
  );
}

export function buildLife(history: History, options: { stopNow?: boolean } = {}): Life {
  const nowWeek = Math.max(1, Math.floor((history.fetchedAt - history.startWeek) / WEEK));
  const lastWeek = lastActiveWeek(history);
  const silent = nowWeek - lastWeek >= SILENCE_WEEKS;
  const dead = history.archived || silent;
  const collapseWeek = Math.max(1, Math.min(nowWeek, lastWeek + SILENCE_WEEKS));
  const hypothetical = !dead && options.stopNow === true;
  const endWeek = dead ? collapseWeek : nowWeek;

  const tracks = buildTracks(history, endWeek + 1);
  const life: Life = {
    history,
    tracks,
    events: [],
    endWeek,
    dead,
    hypothetical,
    fate: fateOf(tracks.mass[endWeek] ?? 0.1),
    collapse: findCollapse(tracks, endWeek),
    duration: BIRTH + BURN + (dead || hypothetical ? EPILOGUE : 0),
  };
  life.events = findEvents(life);
  return life;
}

function findCollapse({ mass }: Tracks, endWeek: number): Collapse | null {
  const week = mass.findIndex((m) => m >= BLACK_HOLE_MASS);
  if (week < 0) return null;
  // Leave time for the birth cloud to clear, and for one last look at the hole.
  const at = clamp(timeOfWeek({ endWeek }, week), BIRTH + 5.2, BIRTH + BURN - 1);
  return { at, week, haste: Math.max(1, CLEAR / (BIRTH + BURN - at)) };
}

export const hasEpilogue = (life: Life) => life.dead || life.hypothetical;

export const timeOfWeek = (life: Pick<Life, 'endWeek'>, week: number) =>
  BIRTH + BURN * clamp(week / life.endWeek);

export const weekAtTime = (life: Pick<Life, 'endWeek'>, time: number) =>
  life.endWeek * clamp((time - BIRTH) / BURN);

function sample(track: Float64Array, week: number): number {
  const i = Math.floor(week);
  const a = track[Math.min(i, track.length - 1)] ?? 0;
  const b = track[Math.min(i + 1, track.length - 1)] ?? a;
  return lerp(a, b, week - i);
}

/** The state of a burning star of a given mass and pace. */
export function burn(mass: number, vitality: number) {
  // 1 on the main sequence, 0 for a full-blown giant.
  const fuel = smoothstep(0.02, 0.62, vitality);
  return {
    fuel,
    temperature: logLerp(giantTemperature(mass), mainSequenceTemperature(mass), fuel),
    radius: logLerp(
      Math.max(giantRadius(mass), mainSequenceRadius(mass)),
      mainSequenceRadius(mass),
      fuel,
    ),
  };
}

/**
 * The whole simulation. A pure function of time, so the interface can play it
 * forwards, backwards, or jump anywhere.
 */
export function stateAt(life: Life, seconds: number): StarState {
  const time = clamp(seconds, 0, life.duration);
  const week = weekAtTime(life, time);
  const { tracks } = life;
  const mass = sample(tracks.mass, week);
  const vitality = sample(tracks.vitality, week);
  const body = burn(mass, vitality);
  const ignition = smoothstep(BIRTH * 0.55, BIRTH, time);

  const state: StarState = {
    time,
    week,
    phase: time < BIRTH ? 'nebula' : body.fuel < 0.35 ? 'giant' : 'burning',
    mass,
    temperature: body.temperature,
    radius: body.radius,
    luminosity: 0,
    vitality,
    activity: sample(tracks.activity, week),
    commits: Math.round(sample(tracks.cumulative, week)),
    cloud: 1 - smoothstep(BIRTH * 0.5, BIRTH + 4, time),
    ignition,
    implosion: 0,
    ejecta: -1,
    remnant: null,
    accretion: 0,
  };

  const { collapse } = life;
  if (collapse && time > collapse.at - IMPLOSION - WARNING) applyCollapse(state, collapse);
  const after = time - BIRTH - BURN;
  if (hasEpilogue(life) && after > 0) {
    if (collapse) starve(state, after);
    else applyEpilogue(state, life.fate, after);
  }

  state.luminosity = luminosityOf(state.radius, state.temperature) * ignition;
  return state;
}

/** The core gives up while commits still arrive. The star explodes, and the hole feeds. */
function applyCollapse(state: StarState, { at, haste }: Collapse) {
  const age = state.time - at;
  if (age < 0) {
    swell(state, smoothstep(-IMPLOSION - WARNING, -IMPLOSION, age));
    if (age > -IMPLOSION) implode(state, 1 + age / IMPLOSION);
    return;
  }
  explode(state, 'black-hole', age * haste);
  // The pace of the project is what falls in, and what makes the disc shine.
  state.accretion = clamp(0.25 + 0.6 * state.vitality + 0.3 * state.activity);
  if (state.phase === 'remnant') state.phase = 'feeding';
}

/** Nothing falls in any more: the disc drains, and leaves a hole in the sky. */
function starve(state: StarState, after: number) {
  state.phase = 'remnant';
  const left = 1 - smoothstep(0, 10, after);
  state.vitality *= left;
  state.activity *= 1 - smoothstep(0, 1, after);
  state.accretion *= lerp(DORMANT, 1, left);
}

function swell(state: StarState, amount: number) {
  const { mass } = state;
  state.temperature = logLerp(state.temperature, giantTemperature(mass), amount);
  state.radius = logLerp(state.radius, Math.max(state.radius, giantRadius(mass)), amount);
  state.phase = 'swelling';
}

function implode(state: StarState, progress: number) {
  const fall = clamp(progress) ** 2.5;
  state.phase = 'implosion';
  state.implosion = fall;
  state.radius = logLerp(state.radius, 1, fall);
  state.temperature = logLerp(state.temperature, 40_000, fall);
}

function explode(state: StarState, fate: Remnant, age: number) {
  const rest = remnantBody(fate, state.mass);
  state.phase = age < BLAST ? 'supernova' : 'remnant';
  state.implosion = 1;
  state.ejecta = age;
  state.remnant = fate;
  state.mass = rest.mass;
  state.radius = rest.radius;
  state.temperature = rest.temperature;
}

function applyEpilogue(state: StarState, fate: Remnant, after: number) {
  state.vitality *= 1 - smoothstep(0, SWELL_END, after);
  state.activity *= 1 - smoothstep(0, 1, after);
  swell(state, smoothstep(0, SWELL_END, after));
  if (after <= SWELL_END) return;

  if (fate === 'white-dwarf') {
    // No explosion: the envelope drifts away and uncovers the hot core.
    const { mass } = state;
    const rest = remnantBody(fate, mass);
    const uncover = smoothstep(SWELL_END, SWELL_END + 5, after);
    state.ejecta = after - SWELL_END;
    state.temperature = logLerp(state.temperature, 90_000, uncover);
    state.temperature = logLerp(
      state.temperature,
      rest.temperature,
      smoothstep(SWELL_END + 5, EPILOGUE, after),
    );
    state.radius = logLerp(state.radius, rest.radius, uncover);
    state.mass = lerp(mass, rest.mass, uncover);
    state.phase = uncover < 1 ? 'shedding' : 'remnant';
    if (uncover >= 1) state.remnant = fate;
    return;
  }

  if (after < FLASH_AT) implode(state, (after - SWELL_END) / IMPLOSION);
  else explode(state, fate, after - FLASH_AT);
}
