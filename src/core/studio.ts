import { dateOfWeek, formatMonth, plural } from './format.ts';
import {
  BIRTH,
  BURN,
  buildLife,
  CLEAR,
  type Life,
  type StarState,
  stateAt,
  timeOfWeek,
} from './life.ts';
import { contributorTotal, stageName } from './narrative.ts';
import {
  BLACK_HOLE_MASS,
  clamp,
  commitsFromMass,
  FIRST_LIGHT,
  mainSequenceRadius,
  mainSequenceTemperature,
  massFromCommits,
  remnantBody,
  SUN_RADIUS_KM,
  smoothstep,
  starName,
} from './physics.ts';
import { WEEK } from './types.ts';

export const threshold = commitsFromMass(BLACK_HOLE_MASS);

/** Keep the estimated historic distribution fixed. Never scale the new, known weeks. */
export function project(life: Life, daily: number, years: number) {
  const h = life.history;
  if (life.dead && daily === 0) return life;
  const current = Math.max(0, Math.floor((h.fetchedAt - h.startWeek) / WEEK));
  const weeks = Math.round((years * 365.25) / 7);
  const original = Array.from({ length: current + 1 }, (_, i) => life.tracks.commits[i] ?? 0);
  const commits = original.concat(Array<number>(weeks).fill(daily * 7));
  const future = buildLife({
    ...h,
    archived: false,
    commits,
    totalCommits: h.totalCommits + daily * weeks * 7,
    fetchedAt: h.fetchedAt + weeks * WEEK,
  });
  // There is no opening nebula to wait for in a projection. Preserve an existing
  // black hole, even when adding fifty years compresses its entire past.
  if (future.collapse) {
    const at = Math.min(BIRTH + BURN - 0.01, timeOfWeek(future, future.collapse.week));
    const snapshot = timeOfWeek(future, current);
    if (life.collapse) future.collapse.at = snapshot - CLEAR;
    else {
      future.collapse.at = at;
      future.collapse.haste = Math.max(1, CLEAR / Math.max(0.001, BIRTH + BURN - at));
    }
  }
  return future;
}

export function summary(life: Life) {
  const { history: h } = life;
  let previous = 0,
    longest = 0,
    active = 0;
  for (const [i, n] of h.commits.entries()) {
    if (!n) continue;
    if (active) longest = Math.max(longest, i - previous - 1);
    active++;
    previous = i;
  }
  const { light } = life;
  const born = formatMonth(dateOfWeek(h.startWeek, Math.ceil(light?.week ?? 0)));
  const people =
    h.contributorCount === 1
      ? '1 contributor'
      : `${contributorTotal(h.contributorCount)} contributors`;
  const highlight = !light
    ? `It takes ${FIRST_LIGHT} commits to light a star.`
    : longest >= 4
      ? `Returned after ${plural(longest, 'quiet week')}.`
      : `Active in ${plural(active, 'week')}.`;
  const ending = stageName(life, stateAt(life, life.duration));
  const title = !light
    ? life.dead
      ? 'It never lit up'
      : 'Not a star yet'
    : life.hypothetical
      ? 'If the commits stopped'
      : life.dead
        ? `What remains · ${ending}`
        : life.collapse
          ? 'Still growing'
          : h.contributorCount === 1
            ? 'One author, one star'
            : 'Still burning';
  return {
    title,
    lines: [
      `First ${light ? 'light' : 'dust'} in ${born}.`,
      `${plural(h.totalCommits, 'commit')} · ${people}`,
      highlight,
      ending,
    ],
  };
}

// Both films start at first light and reach their last frame together.
export function pairAt(a: Life, b: Life, progress: number) {
  const sample = (l: Life) => {
    const start = l.light?.lit ?? BIRTH;
    return stateAt(l, start + progress * (l.duration - start));
  };
  return [sample(a), sample(b)] as const;
}
export type Outcome =
  'Black hole merger' | 'Tidal disruption' | 'Kilonova' | 'Core collapse' | 'Stellar merger';

export function outcome(a: StarState, b: StarState): Outcome {
  const holes = Number(a.remnant === 'black-hole') + Number(b.remnant === 'black-hole');
  if (holes === 2) return 'Black hole merger';
  if (holes) return 'Tidal disruption';
  if (a.remnant === 'neutron-star' && b.remnant === 'neutron-star') return 'Kilonova';
  return a.commits + b.commits >= threshold ? 'Core collapse' : 'Stellar merger';
}

export const IMPACT = 8;
export const FINISH = 18;

/** How much of the new accretion disc has formed after two black holes merge. */
export const mergedDisc = (time: number) => smoothstep(IMPACT + 0.6, IMPACT + 4.5, time);

/** One fictional history. Reapply the commit scale for a fresh star, keeping
 * the mass of an existing compact remnant when it takes in a companion. */
export function collisionResult(a: StarState, b: StarState, end: Outcome = outcome(a, b)) {
  const commits = a.commits + b.commits;
  const fuel = massFromCommits(commits);
  const remnant =
    end === 'Stellar merger' ? null : end === 'Kilonova' ? 'neutron-star' : 'black-hole';
  const mass =
    end === 'Stellar merger'
      ? fuel
      : end === 'Core collapse'
        ? remnantBody('black-hole', fuel).mass
        : a.mass + b.mass;
  const temperature = remnant
    ? remnant === 'black-hole'
      ? 0
      : 600_000
    : mainSequenceTemperature(mass);
  const radius = remnant
    ? (remnant === 'black-hole' ? 2.95 * mass : 12) / SUN_RADIUS_KM
    : mainSequenceRadius(mass);
  const name =
    remnant === 'black-hole'
      ? 'Black hole'
      : remnant
        ? 'Neutron star'
        : starName(temperature, radius, mass);
  const body: StarState = {
    ...a,
    commits,
    mass,
    temperature,
    radius,
    remnant,
    phase: remnant ? 'remnant' : 'burning',
    activity: 1,
    vitality: 1,
    ignition: 1,
    implosion: 0,
    accretion: remnant === 'black-hole' ? 1 : 0,
  };
  return { end, name, body } as const;
}

/** Where the pair starts from, in units of the scene. */
export const SEPARATION = 4.4;
/** Second when a star passes closest to the hole that tears it apart. */
export const TOUCH = 7;

/** Where two bodies are, on both sides of their centre of mass. */
export interface Motion {
  angle: number;
  separation: number;
  /** The same, for matter that does not plunge. */
  path: number;
  /** Radians for each e-fold of the separation. */
  winding: number;
  plunge: number;
  left: number;
  right: number;
}

/** Seconds of orbit gone by. The last two before contact play in slow motion. */
export function elapsed(time: number) {
  const slow = clamp((time - (TOUCH - 2)) / 2);
  const slowed = Math.min(time, IMPACT) - TOUCH;
  return time - 0.84 * (2 * slow ** 3 - slow ** 4 + Math.max(0, slowed));
}

/**
 * Two bodies that lose energy spiral in: the separation follows (1 - kt)^(2/3)
 * and the angular velocity its power -3/2, which together trace a logarithmic
 * spiral. Once the surfaces touch, the cores plunge.
 *
 * `aim` is the angle to show at contact, modulo `period`. The first seconds run
 * a little faster to get there, wherever the pair was when the user let it fall.
 */
export function orbit(
  a: number,
  b: number,
  seconds: number,
  collision: number,
  contact: number,
  aim = 0,
  period = Math.PI,
): Motion {
  const t = clamp(collision, 0, IMPACT);
  const k = 1 - (clamp(contact, 0.4, 3.2) / SEPARATION) ** 1.5;
  const u = Math.min(1, elapsed(t) / elapsed(TOUCH));
  const plunge = smoothstep(TOUCH, IMPACT, t);
  const path = SEPARATION * (1 - k * u) ** (2 / 3);
  const separation = path * (1 - plunge);
  /** Radians for each e-fold of the separation. */
  const winding = (0.75 * 1.5 * elapsed(TOUCH)) / k;
  const rotation = (x: number) => -(winding / 1.5) * Math.log(1 - k * x);
  const start = seconds * 0.42;
  const early = aim - start - rotation(1);
  const lead = early - period * Math.floor((early + 0.6) / period);
  const angle = start + rotation(u) + 0.42 * plunge + lead * smoothstep(0, 4.5, t);
  const share = b / (a + b);
  return {
    angle,
    separation,
    path,
    winding,
    plunge,
    left: separation * share,
    right: -separation * (1 - share),
  };
}

/** Second of the first contact, for bodies that merge. Stars then waltz inside one envelope. */
export const touchOf = (end: Outcome) =>
  end === 'Stellar merger' || end === 'Core collapse' ? 5.6 : 6.5;

/** Radians per second: the calm orbit, and the fastest turn that the eye still follows. */
const CALM = 0.42;
const FRANTIC = 12;
/** Steps of the spiral for each second. */
const FINE = 120;

/** Never slower: the closer they are, the faster they turn, as Kepler says. */
export function quicken(apart: number, push = 1) {
  const extra = CALM * (SEPARATION / Math.max(apart, 0.05)) ** 1.5 * push - CALM;
  return CALM + extra / (1 + Math.max(0, extra) / FRANTIC);
}

let known: { key: string; angles: Float64Array } | undefined;

/** What the pair turns on top of its calm orbit. */
function turned(key: string, apart: (t: number) => number): Float64Array {
  if (known?.key === key) return known.angles;
  const angles = new Float64Array(IMPACT * FINE + 1);
  for (let i = 1; i < angles.length; i++) {
    const t = (i - 0.5) / FINE;
    // The film is short, so the fall starts with a push.
    const speed = quicken(apart(t), 1 + 1.3 * smoothstep(0, 3, t));
    angles[i] = (angles[i - 1] ?? 0) + (speed - CALM) / FINE;
  }
  known = { key, angles };
  return angles;
}

/**
 * Two bodies that merge. They keep closing in without a pause, from the calm orbit to
 * the last moment, and are `contact` apart at the second `touch`.
 */
export function inspiral(
  a: number,
  b: number,
  seconds: number,
  collision: number,
  contact: number,
  touch: number,
): Motion {
  const t = clamp(collision, 0, IMPACT);
  const gone = (x: number) => (x / IMPACT) ** 1.35;
  const near = clamp(contact, 0.4, 3.2);
  const power = Math.log(near / SEPARATION) / Math.log(1 - gone(touch));
  const apart = (x: number) => SEPARATION * (1 - gone(x)) ** power;
  const angles = turned(`${near} ${touch}`, apart);
  const step = Math.min(Math.floor(t * FINE), angles.length - 2);
  const from = angles[step] ?? 0;
  const turn = from + ((angles[step + 1] ?? from) - from) * (t * FINE - step);
  const separation = t >= IMPACT ? 0 : apart(t);
  const share = b / (a + b);
  return {
    angle: (seconds + t) * CALM + turn,
    separation,
    path: separation,
    winding: 1,
    plunge: smoothstep(IMPACT - 1, IMPACT, t),
    left: separation * share,
    right: -separation * (1 - share),
  };
}

/**
 * Two stars share one surface of equal gravity, w₁/r₁ + w₂/r₂ = 1. It is a pair
 * of spheres far apart, two drops when they come close, a single peanut once the
 * neck between them opens, and a sphere again in the end. The weights keep each
 * star at its own size until they touch.
 */
export function envelope(a: number, b: number, separation: number) {
  const weigh = (d: number) => {
    const shared = 1 - (a * b) / (d * d);
    return [(a * (1 - b / d)) / shared, (b * (1 - a / d)) / shared] as const;
  };
  /** The field at the point between them where the two pulls cancel out. */
  const saddle = ([p, q]: readonly [number, number], d: number) =>
    (Math.sqrt(p) + Math.sqrt(q)) ** 2 / d;
  let near = a + b;
  let far = 4 * (a + b);
  for (let i = 0; i < 24; i++) {
    const middle = (near + far) / 2;
    if (saddle(weigh(middle), middle) > 1) near = middle;
    else far = middle;
  }
  const weights = weigh(Math.max(separation, far));
  return { weights, contact: far, neck: saddle(weights, Math.max(separation, 0.001)) };
}

export function projectionStart(life: Life, projected: Life) {
  if (life === projected) return life.duration;
  const now = Math.floor((life.history.fetchedAt - life.history.startWeek) / WEEK);
  return BIRTH + BURN * Math.min(now / projected.endWeek, 1);
}
