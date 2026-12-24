import { describe, expect, it } from 'vitest';
import { BIRTH, BURN, buildLife, stateAt } from '../src/core/life.ts';
import { sizeOf } from '../src/core/scale.ts';
import { fallAt } from '../src/render/plunge.ts';
import { gripOf, mealOf, slipAt } from '../src/ui/pull.ts';
import { history, recorded, weeks } from './histories.ts';

describe('the size of a black hole', () => {
  it('is that of the event horizon, beside a world that would fit inside', () => {
    const linux = recorded.find((h) => h.repo === 'torvalds/linux');
    if (!linux) throw new Error('Linux is not recorded');
    const life = buildLife(linux);
    const { width, newborn, world } = sizeOf(stateAt(life, life.duration).radius);
    // 2.95 km of radius for each solar mass.
    expect(newborn).toBeCloseTo(2 * 2.95 * 7, 1);
    expect(width / newborn).toBeGreaterThan(15);
    expect(world).toContain('Enceladus');
  });

  it('always has something to be compared with', () => {
    expect(sizeOf(1e-6).world).toBe('a small asteroid');
    expect(sizeOf(1).world).toBe('our Moon');
  });
});

describe('the pull on the page', () => {
  it('starts with large black holes, and never with stars', () => {
    const light = buildLife(history(weeks(100, 100)));
    expect(gripOf(stateAt(light, light.duration))).toBe(0);
    expect(gripOf(null)).toBe(0);
    const small = buildLife(history(weeks(100, 450)));
    expect(gripOf(stateAt(small, small.duration))).toBe(0);
  });

  it('gets stronger as the hole grows, and stops with the commits', () => {
    const life = buildLife(history(weeks(200, 8000)), { stopNow: true });
    const early = gripOf(stateAt(life, 24));
    const late = gripOf(stateAt(life, BIRTH + BURN));
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(late).toBeLessThanOrEqual(1);
    expect(gripOf(stateAt(life, life.duration))).toBeLessThan(0.1);
  });

  it('eats more of the page the bigger the hole is', () => {
    const meals = [500, 1500, 3000, 8000].map((pace) =>
      mealOf(buildLife(history(weeks(200, pace)))),
    );
    expect(meals[0]).toBe(0);
    expect(meals).toEqual([...meals].sort((a, b) => a - b));
    expect(meals.at(-1)).toBe(1);
    // How many of a hundred things are gone in the end.
    const gone = meals.map(
      (meal) =>
        Array.from({ length: 100 }, (_, i) => fallAt(meal, i / 99, meal)).filter(Boolean).length,
    );
    expect(gone[0]).toBe(0);
    expect(gone[1]).toBeGreaterThan(5);
    expect(gone[2]).toBeGreaterThan(gone[1] ?? 0);
    expect(gone[2]).toBeLessThan(100);
    expect(gone[3]).toBe(100);
  });

  it('never leaves anything hanging half-way', () => {
    for (const meal of [0.2, 0.45, 0.8, 1]) {
      for (let turn = 0; turn <= 1; turn += 0.01)
        expect([0, 1]).toContain(fallAt(meal, turn, meal));
    }
  });

  it('eats nothing beside a star, nor when nobody feeds the hole', () => {
    expect(mealOf(buildLife(history(weeks(100, 100))))).toBe(0);
    expect(mealOf(buildLife(history(weeks(200, 8000)), { stopNow: true }))).toBe(0);
  });

  it('never lets go of anything', () => {
    for (let t = 0; t < 20; t += 0.01) {
      expect(slipAt(t, 0.3)).toBeGreaterThanOrEqual(-0.3);
      expect(slipAt(t, 0.3)).toBeLessThanOrEqual(1);
    }
  });
});
