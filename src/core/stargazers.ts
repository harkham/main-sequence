/**
 * What the GitHub stars of a repository look like. Each of them is one point of
 * light around the star. The first hundred roam free. Past that they gather in
 * rings, and every tenfold adds one, so the size of the crowd can be read at a
 * glance. They are today's count: they never change the mass, and nothing here
 * pretends to know when each of them was given.
 */

import { BIRTH, type Life } from './life.ts';
import { clamp } from './physics.ts';
import type { Remnant } from './types.ts';

/** Up to here, each one follows its own orbit. */
export const FREE = 100;

/** Rings around a million of them. No repository has more. */
export const RINGS = 4;

/** Points of light in a full ring, at most. It looks solid from there on. */
const SOLID = 15_000;

/** Points of light around a million stars. */
export const MOST = FREE + 9 * FREE + 90 * FREE + (RINGS - 2) * SOLID;

export interface Ring {
  /** It holds the GitHub stars after this one, up to and including `to`. */
  from: number;
  to: number;
  /** How many points of light draw it: one each, until it looks solid. */
  points: number;
  /** How much of its width is taken, up to 1. */
  fill: number;
}

/** From 101 to 1,000 in the first ring, up to 10,000 in the second, and so on. */
export function ringsOf(stars: number): Ring[] {
  const rings: Ring[] = [];
  for (let from = FREE; from < stars && rings.length < RINGS; from *= 10) {
    const last = rings.length === RINGS - 1;
    const to = last ? stars : Math.min(stars, from * 10);
    const fill = clamp(Math.log10(to / from), 0.3, 1);
    rings.push({ from, to, points: Math.min(to - from, Math.round(SOLID * fill)), fill });
  }
  return rings;
}

/** A supernova blows them all away: nothing circles what it leaves. */
export const scattered = (remnant: Remnant | null) =>
  remnant === 'black-hole' || remnant === 'neutron-star';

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

/** How many have reached their orbit at this moment of a life. They set off at its birth. */
export const gatheredAt = ({ history }: Life, time: number) =>
  gazersAt(history.stars, time - BIRTH);
