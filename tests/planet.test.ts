import { describe, expect, it } from 'vitest';
import { KINDS, planetOf, planetSize, RINGS } from '../src/core/planet.ts';

const PEOPLE = Array.from({ length: 4000 }, (_, i) => `person-${i}`);

describe('the planet of a contributor', () => {
  // People recognise their planet. If this list has to change, everyone gets another one.
  it.each([
    ['BurntSushi', 'terra', '#0f3a46', null, 76.295],
    ['dependabot[bot]', 'lava', '#0e0e1a', null, 69.618],
    ['gaearon', 'cloud', '#626f22', null, 22.517],
    ['mrdoob', 'cloud', '#626f22', null, 11.752],
    ['Rich-Harris', 'gas', '#3b3f63', null, 62.489],
    ['sebmarkbage', 'frozen-giant', '#3a3a9a', '#aebfd8', 48.723],
    ['tj', 'frozen-giant', '#3a3a9a', null, 42.244],
    ['torvalds', 'rock', '#3b2f28', null, 60.59],
  ] as const)('never changes for %s', (login, kind, color, rings, seed) => {
    const look = planetOf(login);
    expect([look.kind, look.colors[0], look.rings?.color ?? null]).toEqual([kind, color, rings]);
    expect(look.seed).toBeCloseTo(seed, 2);
  });

  it('is the same however the login is written', () => {
    expect(planetOf('TORVALDS')).toEqual(planetOf('torvalds'));
  });

  it('is unlike the others', () => {
    const looks = PEOPLE.map(planetOf);
    expect(new Set(looks.map((look) => look.seed)).size).toBe(PEOPLE.length);
    for (const kind of KINDS) {
      const alike = looks.filter((look) => look.kind === kind);
      expect(alike.length / looks.length, kind).toBeGreaterThan(0.05);
      expect(alike.length / looks.length, kind).toBeLessThan(0.25);
      // Two of the same kind still differ by their colours.
      expect(new Set(alike.map((look) => look.colors[0])).size, kind).toBeGreaterThan(2);
    }
  });

  it('keeps its rings clear of the ground and inside the frame', () => {
    const rings = PEOPLE.flatMap((login) => planetOf(login).rings ?? []);
    expect(rings.length).toBeGreaterThan(PEOPLE.length / 10);
    for (const { inner, outer } of rings) {
      expect(inner).toBeGreaterThan(1.1);
      expect(outer).toBeGreaterThan(inner);
      expect(outer).toBeLessThanOrEqual(RINGS);
    }
  });

  it('grows with the commits, up to the busiest contributor', () => {
    expect(planetSize(50, 100)).toBeLessThan(planetSize(80, 100));
    expect(planetSize(100, 100)).toBe(1);
  });
});
