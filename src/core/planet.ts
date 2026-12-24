import { hash, random } from './random.ts';

/** Every login has its own planet, the same in the scene and in the panel. */
export function planetOf(login: string) {
  const next = random(hash(login));
  /** 0 to 1: how far it strays from its place in the queue of orbits. */
  const stray = next();
  const hue = next();
  return {
    stray,
    /** Hue, saturation and lightness, 0 to 1. */
    ground: [hue, 0.42, 0.22] as const,
    clouds: [(hue + 0.09) % 1, 0.5, 0.58] as const,
    /** What is left to draw at random. */
    next,
  };
}

/** 0 to 1: its size beside that of the busiest contributor. */
export const planetSize = (commits: number, most: number) => (commits / Math.max(1, most)) ** 0.4;
