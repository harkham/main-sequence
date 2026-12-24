/** Where the planets of the contributors stand, in pixels, as they go by. */

import { smoothstep } from './physics.ts';
import { planetSize } from './planet.ts';

/** Outer edge of the rings, in radii of the planet. */
export const RINGS = 1.92;

/** Even the smallest contributor gets a planet worth looking at. */
export const portraitSize = (commits: number, most: number) =>
  0.68 + 0.32 * planetSize(commits, most);

/** The place of honour, and the radius of the largest planet there. */
export function podium(width: number, height: number) {
  return width > height
    ? // The name is on the right.
      { x: 0.37 * width, y: 0.48 * height, radius: Math.min(0.14 * width, 0.27 * height) }
    : // The name is underneath.
      { x: 0.5 * width, y: 0.4 * height, radius: Math.min(0.25 * width, 0.19 * height) };
}

/**
 * `turn` is how many places a planet is from the middle: negative once it has gone
 * by, on the left. Its neighbours stay in sight, further away and in the dark.
 */
export function standAt(turn: number, width: number, height: number) {
  const { x, y, radius } = podium(width, height);
  const far = Math.abs(turn);
  const wide = width > height;
  const aside = wide ? 0.51 * turn + 0.14 * turn * turn : 0.56 * turn;
  return {
    x: x + aside * width,
    y: y - 0.05 * height * Math.min(1, turn * turn),
    radius,
    /** How many times further than the one in the middle. */
    away: 1 + 1.1 * turn * turn,
    /** 0 to 1. Nothing is drawn at 0. */
    light: (1 - 0.55 * smoothstep(0, 1, far)) * (1 - smoothstep(1.05, 1.65, far)),
  };
}

/** The planet to stop at after a drag from `from` to `to`, at a speed in planets per second. */
export function landing(from: number, to: number, speed: number, count: number) {
  const moved = to - from;
  let stop = Math.round(to);
  // A short but clear gesture is enough to reach the next one.
  if (stop === from && (Math.abs(moved) > 0.12 || Math.abs(speed) > 0.6))
    stop += Math.sign(Math.abs(speed) > 0.6 ? speed : moved);
  return Math.min(count - 1, Math.max(0, stop));
}
