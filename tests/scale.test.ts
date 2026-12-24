import { describe, expect, it } from 'vitest';
import { BIRTH, BURN, buildLife, stateAt } from '../src/core/life.ts';
import { readings } from '../src/core/narrative.ts';
import { paceAt } from '../src/core/pace.ts';
import { sizeOf } from '../src/core/scale.ts';
import {
  appetiteOf,
  biteOf,
  fallAt,
  lastArrival,
  letsGoAt,
  mealOf,
  planetTurn,
  tideOf,
} from '../src/render/plunge.ts';
import { gripOf, slipAt } from '../src/ui/pull.ts';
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
  it.each(['torvalds/linux', 'microsoft/vscode'])(
    'never leaves anything of %s hanging half-way down',
    (repo) => {
      const life = buildLife(recorded.find((h) => h.repo === repo) ?? history([]));
      const meal = mealOf(life);
      const turns = Array.from({ length: 50 }, (_, i) => i / 49);
      let eaten = 0;
      let hanging = 0;
      let longest = 0;
      const step = 1 / 30;
      for (let time = BIRTH; time < life.duration; ) {
        const star = stateAt(life, time);
        const left = (life.duration - time) / paceAt(life, time);
        const before = eaten;
        if (star.remnant === 'black-hole' && star.ejecta > 9) {
          const most = Math.min(meal, letsGoAt(0.88));
          const goal = Math.min(appetiteOf(star.mass), most);
          if (goal > eaten) eaten = Math.min(goal, eaten + step * biteOf(most - eaten, left));
        }
        const falling = turns.some((turn) => {
          const fall = fallAt(eaten, turn, meal);
          return fall > 0 && fall < 1;
        });
        hanging = falling && eaten - before < step * 0.004 ? hanging + step : 0;
        longest = Math.max(longest, hanging);
        time += step * paceAt(life, time);
      }
      expect(eaten).toBeGreaterThan(0.1);
      expect(longest).toBeLessThan(0.3);
    },
  );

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

  it('swallows the planets one by one, the closest first, and counts those that are left', () => {
    const turns = Array.from({ length: 9 }, (_, i) => planetTurn(i, 9));
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
    // The page loses something before the first planet goes, and after the last one.
    expect(turns[0]).toBeGreaterThan(0);
    expect(turns.at(-1)).toBeLessThan(1);
    expect(planetTurn(0, 1)).toBe(turns[0]);

    const linux = recorded.find((h) => h.repo === 'torvalds/linux');
    if (!linux) throw new Error('Linux is not recorded');
    const life = buildLife(linux);
    const planets = (lost?: number) =>
      readings(life, stateAt(life, life.duration), lost).find((r) => r.label === 'Planets');
    const all = Number(planets()?.value);
    expect(planets()?.meaning).toBe('at a safe distance');
    expect(planets(2)).toMatchObject({ value: String(all - 2), meaning: '2 swallowed' });
  });

  it('draws out the small things as much as the large ones', () => {
    // A large body: the real tide is enough.
    expect(tideOf(100, 900, 2)).toBe(1.5);
    // A small one, far away: the far side still takes twice as long as the near side.
    const tide = tideOf(990, 1010, 2, 400);
    expect(tide).toBeGreaterThan(30);
    expect((1010 / 990) ** tide).toBeCloseTo(2);
    expect(tideOf(999, 1001, 2, 10)).toBe(10);
    // The far side is the last to arrive, later than the centre.
    expect(lastArrival(1.01, tide)).toBeGreaterThan(1);
  });

  it('never lets go of anything', () => {
    for (let t = 0; t < 20; t += 0.01) {
      expect(slipAt(t, 0.3)).toBeGreaterThanOrEqual(-0.3);
      expect(slipAt(t, 0.3)).toBeLessThanOrEqual(1);
    }
  });
});
