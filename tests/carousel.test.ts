import { describe, expect, it } from 'vitest';
import { landing, podium, portraitSize, standAt } from '../src/core/carousel.ts';
import { RINGS } from '../src/core/planet.ts';

const SCREENS = [
  [1920, 1080],
  [1280, 720],
  [1000, 560],
  [844, 390],
  [768, 1024],
  [360, 740],
] as const;

describe('the parade of the planets', () => {
  it.each(SCREENS)('fits the planet in the middle, between its neighbours, on %i × %i', (w, h) => {
    const { x, y, radius } = podium(w, h);
    expect(standAt(0, w, h)).toEqual({ x, y, radius, away: 1, light: 1 });
    expect(x - RINGS * radius).toBeGreaterThanOrEqual(0);
    expect(x + RINGS * radius).toBeLessThanOrEqual(w);
    for (const side of [-1, 1]) {
      const next = standAt(side, w, h);
      const size = next.radius / next.away;
      expect(size).toBeLessThan(radius / 2);
      // Part of it shows at the edge of the screen, clear of the globe in the middle.
      expect(next.x + size).toBeGreaterThan(0);
      expect(next.x - size).toBeLessThan(w);
      expect(Math.abs(next.x - x)).toBeGreaterThan(radius + size);
    }
  });

  it('never draws more than four of them', () => {
    for (let position = 0; position < 8; position += 0.05) {
      const seen = Array.from({ length: 9 }, (_, i) => standAt(i - position, 1280, 720)).filter(
        ({ light }) => light > 0,
      );
      expect(seen.length).toBeLessThanOrEqual(4);
    }
  });

  it('gives the busiest contributor the largest planet', () => {
    expect(portraitSize(900, 900)).toBe(1);
    expect(portraitSize(1, 900)).toBeGreaterThan(0.68);
  });

  it('stops at the planet that a gesture was meant for', () => {
    expect(landing(3, 3.05, 0, 9)).toBe(3);
    expect(landing(3, 3.2, 0, 9)).toBe(4);
    expect(landing(3, 2.95, -2, 9)).toBe(2);
    expect(landing(3, 5.4, 0, 9)).toBe(5);
    expect(landing(0, 0, -5, 9)).toBe(0);
    expect(landing(8, 8, 5, 9)).toBe(8);
  });
});
