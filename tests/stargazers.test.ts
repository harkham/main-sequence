import { describe, expect, it } from 'vitest';
import { BIRTH, buildLife } from '../src/core/life.ts';
import { profileStory } from '../src/core/profile.ts';
import { replayAt } from '../src/core/replay.ts';
import {
  FREE,
  gatheredAt,
  gatherSeconds,
  gazersAt,
  MOST,
  NOTICE,
  ringsOf,
  settledAfter,
} from '../src/core/stargazers.ts';
import { history } from './histories.ts';

describe('GitHub stars', () => {
  it('counts every one of them, and gives each tenfold the same time', () => {
    for (const stars of [1, 6, 60, 1301, 10_000, 257_755]) {
      let previous = 0;
      for (let age = 0; age <= gatherSeconds(stars); age += 1 / 60) {
        const count = gazersAt(stars, age);
        expect(count).toBeGreaterThanOrEqual(previous);
        previous = count;
      }
      expect(gazersAt(stars, -1)).toBe(0);
      expect(gazersAt(stars, gatherSeconds(stars))).toBe(stars);
      expect(gazersAt(stars, 999)).toBe(stars);
    }
    expect(gazersAt(0, 5)).toBe(0);
    const beat = gatherSeconds(99) - gatherSeconds(9);
    expect(gatherSeconds(99_999) - gatherSeconds(9999)).toBeCloseTo(beat);
    expect(gatherSeconds(1e6)).toBeLessThan(3.5);
  });

  it('sets off when the star is born, like the rings of its page', () => {
    const life = buildLife(history([50, 50, 50], { stars: 60_643 }));
    expect(gatheredAt(life, 0)).toBe(0);
    expect(gatheredAt(life, BIRTH)).toBe(0);
    const midway = gatheredAt(life, BIRTH + gatherSeconds(60_643) / 2);
    expect(midway).toBeGreaterThan(100);
    expect(midway).toBeLessThan(1000);
    expect(gatheredAt(life, BIRTH + gatherSeconds(60_643))).toBe(60_643);
    expect(gatheredAt(life, life.duration)).toBe(60_643);
  });

  it('gathers in one more ring at every tenfold past a hundred', () => {
    const count = (stars: number) => ringsOf(stars).length;
    expect([0, 60, 100].map(count)).toEqual([0, 0, 0]);
    expect([101, 1000, 1001, 10_000, 90_352, 251_618].map(count)).toEqual([1, 1, 2, 2, 3, 4]);
    // Two of the biggest repositories, after a collision.
    expect(count(1.2e6)).toBe(4);
  });

  it('draws each one up to ten thousand, and leaves none out beyond', () => {
    for (const stars of [1, 60, 101, 1301, 10_000, 14_000, 251_618, 1.2e6]) {
      const rings = ringsOf(stars);
      let counted = Math.min(stars, FREE);
      let drawn = counted;
      for (const { from, to, points, fill } of rings) {
        expect(from).toBe(counted);
        expect(points).toBeLessThanOrEqual(to - from);
        expect(fill).toBeGreaterThan(0);
        expect(fill).toBeLessThanOrEqual(1);
        counted = to;
        drawn += points;
      }
      expect(counted).toBe(stars);
      expect(drawn).toBeLessThanOrEqual(MOST);
      if (stars <= 10_000) expect(drawn).toBe(stars);
    }
  });

  it('come before the first commit in the film, without taking time from the commits', () => {
    const film = (stars: number) => {
      const [scene] = profileStory([
        {
          kind: 'repo',
          name: 'a',
          repo: 'test/a',
          createdAt: 0,
          pushedAt: null,
          archived: false,
          fork: false,
          language: 'Rust',
          description: null,
          stars,
        },
      ]).scenes;
      if (!scene) throw new Error('One scene expected');
      return scene;
    };
    const life = buildLife(history([10, 0, 3]));
    for (const stars of [0, 1, 60, 250_000]) {
      const scene = film(stars);
      const settled = settledAfter(stars);
      expect(gazersAt(stars, settled - NOTICE)).toBe(stars);
      expect(replayAt(scene, life, scene.time + settled - 0.01).commits).toBe(0);
      expect(replayAt(scene, life, scene.leave).commits).toBe(13);
      expect(scene.leave - scene.time - settled).toBeCloseTo(5.45);
    }
  });
});
