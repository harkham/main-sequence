import { describe, expect, it } from 'vitest';
import { buildLife } from '../src/core/life.ts';
import { profileStory } from '../src/core/profile.ts';
import { replayAt } from '../src/core/replay.ts';
import { gatherSeconds, gazersAt, NOTICE, radiance, settledAfter } from '../src/core/stargazers.ts';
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

  it('glows only once there is a crowd, and tells sixty from ten thousand', () => {
    expect(radiance(0)).toBe(0);
    expect(radiance(60)).toBe(0);
    const steps = [1000, 10_000, 100_000].map(radiance);
    expect(steps[0]).toBeGreaterThan(0.2);
    expect((steps[1] ?? 0) - (steps[0] ?? 0)).toBeGreaterThan(0.25);
    expect((steps[2] ?? 0) - (steps[1] ?? 0)).toBeGreaterThan(0.25);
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
