import { describe, expect, it } from 'vitest';
import { formatMass, formatRadius, formatTemperature, formatWeeks } from '../src/core/format.ts';
import {
  blackbody,
  commitsFromMass,
  fateOf,
  giantRadius,
  giantTemperature,
  luminosityOf,
  mainSequenceRadius,
  mainSequenceTemperature,
  massFromCommits,
  starName,
} from '../src/core/physics.ts';

describe('a repository with a hundred commits', () => {
  const mass = massFromCommits(100);

  it('is our Sun', () => {
    expect(mass).toBe(1);
    expect(mainSequenceTemperature(mass)).toBe(5772);
    expect(mainSequenceRadius(mass)).toBe(1);
    expect(luminosityOf(1, 5772)).toBe(1);
  });

  it('is a yellow dwarf', () => {
    expect(starName(5772, 1, mass)).toBe('Yellow dwarf');
  });
});

describe('fate', () => {
  it.each([
    [100, 'white-dwarf'],
    [6399, 'white-dwarf'],
    [6400, 'neutron-star'],
    [39_999, 'neutron-star'],
    [40_000, 'black-hole'],
  ] as const)('after %i commits is a %s', (commits, fate) => {
    expect(fateOf(massFromCommits(commits))).toBe(fate);
  });

  it('can be read backwards, from mass to commits', () => {
    expect(commitsFromMass(massFromCommits(6400))).toBeCloseTo(6400);
  });
});

describe('giants', () => {
  it('are larger and cooler than the star they come from, at any mass', () => {
    for (let mass = 0.5; mass < 130; mass *= 1.1) {
      expect(giantRadius(mass)).toBeGreaterThan(mainSequenceRadius(mass) * 10);
      expect(giantTemperature(mass)).toBeLessThan(mainSequenceTemperature(mass));
    }
  });

  it('do not change size abruptly at the mass where stars start to explode', () => {
    expect(giantRadius(8.001) / giantRadius(7.999)).toBeCloseTo(1, 2);
  });
});

describe('light of a black body', () => {
  const temperatures = [1500, 3000, 4500, 5772, 6500, 8000, 15_000, 40_000];

  it('is always a displayable colour, with one full channel', () => {
    for (const t of temperatures) {
      const color = blackbody(t);
      expect(Math.max(...color)).toBe(1);
      expect(Math.min(...color)).toBeGreaterThanOrEqual(0);
    }
  });

  it('turns from red to blue as it heats up', () => {
    const blueness = temperatures.map((t) => {
      const [r, , b] = blackbody(t);
      return b - r;
    });
    expect(blueness).toEqual([...blueness].sort((a, b) => a - b));
  });
});

describe('formatting', () => {
  it('keeps numbers short', () => {
    expect(formatMass(1)).toBe('1.0 Sun');
    expect(formatMass(14.2)).toBe('14 Suns');
    expect(formatTemperature(5772)).toBe('5,770 K');
    expect(formatTemperature(0)).toBe('No surface');
    expect(formatRadius(0.0126)).toBe('8,800 km');
    expect(formatRadius(12 / 695_700)).toBe('12 km');
  });

  it('picks a unit of time that reads well', () => {
    expect([1, 5, 26, 60, 104].map(formatWeeks)).toEqual([
      '1 week',
      '5 weeks',
      '6 months',
      '14 months',
      '2 years',
    ]);
  });
});
