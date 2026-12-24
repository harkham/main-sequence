/**
 * What the GitHub stars of a repository look like. Each of them is one point of
 * light around the star. They are today's count: they never change the mass, and
 * nothing here pretends to know when each of them was given.
 */

import { clamp } from './physics.ts';

/** One point of light for each, up to here. Beyond, each stands for several. */
export const MOST = 20_000;

/** Seconds between the ignition of a star and the first point of light. */
export const NOTICE = 0.85;

/** Seconds for all of them to arrive. Ten times more take one beat longer. */
export const gatherSeconds = (stars: number) =>
  stars > 0 ? 0.4 + 0.42 * Math.log10(1 + stars) : 0;

/** Seconds to take the number in, once it is complete. */
const HOLD = 0.4;

/** Seconds after the ignition when the commits can start: the GitHub stars go first. */
export const settledAfter = (stars: number) =>
  stars > 0 ? NOTICE + gatherSeconds(stars) + HOLD : 0.35;

/** How many are there, `age` seconds after the first one set off: 1, 10, 100, 1,000… */
export function gazersAt(stars: number, age: number): number {
  if (stars <= 0) return 0;
  return Math.round((1 + stars) ** clamp(age / gatherSeconds(stars)) - 1);
}

/**
 * The glow of the crowd, 0 to 1. Up to a hundred, the points stay apart and speak
 * for themselves. From there on, every tenfold adds the same amount.
 */
export const radiance = (stars: number) => clamp((Math.log10(1 + stars) - 2) / 3.5);
