import { CLEAR, hasEpilogue, type Life, type StarState, stateAt } from '../core/life.ts';
import { clamp, lerp, smoothstep } from '../core/physics.ts';

/** How long each thing takes to fall, as a share of the whole meal. */
const FALL = 0.18;

/**
 * 0 to 1: how far something has fallen. `turn` is its place in the queue, from 0
 * to 1. What the hole will never finish holds on instead of hanging half-way.
 */
export function fallAt(eaten: number, turn: number, meal: number): number {
  const from = letsGoAt(turn);
  if (from + FALL > meal + 1e-6) return 0;
  return clamp((eaten - from) / FALL);
}

/** How much must have been eaten before something lets go. */
export const letsGoAt = (turn: number) => turn * (1 - FALL);

/**
 * How much a hole eats per second, with `hunger` still to eat and `left` seconds of
 * playback. It spreads its meal until the end: if it finished early, what is
 * half-way down would hang there and wait. Never fast, except a little when somebody
 * skipped to the last seconds.
 */
export function biteOf(hunger: number, left: number): number {
  const fastest = 0.036 + 0.12 * Math.max(0, hunger - 0.35);
  return left > 0 ? Math.min(fastest, hunger / left) : fastest;
}

/** What a black hole has swallowed so far, and what it will have in the end, 0 to 1. */
export interface Feast {
  eaten: number;
  meal: number;
}

/** The place of a planet in the queue. The closest one goes first. */
export const planetTurn = (index: number, count: number) =>
  lerp(0.08, 0.9, index / Math.max(1, count - 1));

/** Solar masses from which a hole does more than pull, and at which nothing resists. */
const HUNGRY = 20;
const INSATIABLE = 105;
/** 0 to 1: the share of the page that a black hole of this mass can swallow. */
export const appetiteOf = (mass: number) => clamp((mass - HUNGRY) / (INSATIABLE - HUNGRY)) ** 0.6;

/** The share it will have swallowed in the end. One that nobody feeds eats nothing. */
export function mealOf(life: Life): number {
  if (!life.collapse || hasEpilogue(life)) return 0;
  return appetiteOf(stateAt(life, life.duration).mass);
}

/** In the film the same frame must show the same planets even after a seek. */
export function replayFeast(life: Life, state: StarState): Feast {
  if (state.remnant !== 'black-hole' || hasEpilogue(life)) return { eaten: 0, meal: 0 };
  const meal = mealOf(life);
  const eaten = Math.min(meal, appetiteOf(state.mass)) * smoothstep(5, CLEAR, state.ejecta);
  return { eaten, meal };
}

export function swallowedPlanets(life: Life, state: StarState, { eaten, meal }: Feast) {
  if (!eaten) return 0;
  const { contributors } = life.history;
  return contributors.filter(
    ({ firstWeek }, index) =>
      firstWeek <= state.week && fallAt(eaten, planetTurn(index, contributors.length), meal) === 1,
  ).length;
}

/** The real tide: a free fall from rest takes a time in distance^1.5. */
const REAL_TIDE = 1.5;

/**
 * The tide, as the exponent of the distance in the time of a fall. The real one
 * hardly draws out what is small or far, so it is raised until the far side of a
 * body takes `drawnOut` times longer to fall than its near side.
 */
export function tideOf(
  nearest: number,
  farthest: number,
  drawnOut: number,
  strongest = Number.POSITIVE_INFINITY,
) {
  const depth = Math.log(farthest / Math.max(nearest, 1e-6));
  return clamp(Math.log(drawnOut) / Math.max(depth, 1e-6), REAL_TIDE, strongest);
}

/**
 * The time until the last point of a body has fallen, when its centre takes 1.
 * `size` is the distance from the hole to its farthest point, over that to its centre.
 */
export const lastArrival = (size: number, tide: number) => size ** tide;

/**
 * Spaghettification, point by point. Something that falls from rest at a distance r
 * needs a time in r^1.5, so the near side of a body leaves the far side behind and
 * the body is drawn out. All the points aim at the same centre, so it gets thinner
 * too. A little angular momentum bends the thread around the hole.
 *
 * `size` is the distance over that of the centre of the body, and `time` is 1 when
 * that centre arrives. Returns what is left of the distance, from 1 to 0, the angle
 * swept, and how many times longer the body has become along its fall.
 */
export const PLUNGE_GLSL = /* glsl */ `
vec3 plunge(float size, float time, float tide, float swirl) {
  float s = clamp(time / pow(size, tide), 0.0, 1.0);
  float open = max(1.0 - s * s, 1e-5);
  // The exact fall is a cycloid, which has no closed form. This stays within 0.03 of it.
  float left = pow(open, 2.0 / 3.0);
  // The derivative of the distance left, with respect to the distance at rest.
  float longer = left + tide * (4.0 / 3.0) * s * s * pow(open, -1.0 / 3.0);
  return vec3(left, min(swirl * (pow(max(left, 1e-4), -0.75) - 1.0), 4.5), longer);
}`;
