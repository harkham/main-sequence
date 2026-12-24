import { clamp } from '../core/physics.ts';

/** How long each thing takes to fall, as a share of the whole meal. */
const FALL = 0.18;

/**
 * 0 to 1: how far something has fallen. `turn` is its place in the queue, from 0
 * to 1. What the hole will never finish holds on instead of hanging half-way.
 */
export function fallAt(eaten: number, turn: number, meal: number): number {
  const from = turn * (1 - FALL);
  if (from + FALL > meal + 1e-6) return 0;
  return clamp((eaten - from) / FALL);
}

/** What a black hole has swallowed so far, and what it will have in the end, 0 to 1. */
export interface Feast {
  eaten: number;
  meal: number;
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
 * `size` is the distance over that of the centre of the body, `tide` the exponent:
 * 1.5 is the real one, more exaggerates the tide for bodies that are small or far.
 * Returns what is left of the distance, from 1 to 0, and the angle swept.
 */
export const PLUNGE_GLSL = /* glsl */ `
vec2 plunge(float size, float time, float tide, float swirl) {
  float s = clamp(time / pow(size, tide), 0.0, 1.0);
  // Within 2% of the exact cycloid, which has no closed form.
  float left = pow(1.0 - s * s, 2.0 / 3.0);
  return vec2(left, min(swirl * (pow(max(left, 1e-4), -0.75) - 1.0), 4.5));
}`;
