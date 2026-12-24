import { describe, expect, it } from 'vitest';
import { DUEL_END, duelAt, planDuel, RELEASE } from '../src/core/duel.ts';
import { buildLife } from '../src/core/life.ts';
import { WEEK } from '../src/core/types.ts';
import { demoStar } from '../src/github/demo.ts';

const first = Date.UTC(2024, 0, 7) / 1000;
const star = (commits: number[], offset = 0, now = 26) =>
  buildLife({
    ...demoStar,
    startWeek: first + offset * WEEK,
    fetchedAt: first + now * WEEK,
    commits,
    totalCommits: commits.reduce((sum, c) => sum + c, 0),
  });

describe('orbital duel', () => {
  const old = star([100]);
  const newStar = star([5, 65], 12);
  it('lets a younger project take over after a burst on a common calendar', () => {
    const plan = planDuel([old, newStar]);
    expect(plan.winner).toBe(1);
    expect(duelAt(plan, 0).date).toBe(first);
    expect(duelAt(plan, RELEASE).date).toBe(first + 13 * WEEK);
    expect(duelAt(plan, 10).shift).toBeGreaterThan(0);
    expect(duelAt(plan, RELEASE).shift).toBeLessThan(0);
    expect(planDuel([newStar, old]).winner).toBe(0);
  });
  it('does not count the unfinished week in a comeback', () => {
    const fresh = star([10, 1000], 25);
    expect(planDuel([old, fresh]).winner).toBe(0);
  });
  it('settles an equal contest without ejecting either star', () => {
    const plan = planDuel([old, old]);
    expect(plan.winner).toBeNull();
    expect(duelAt(plan, DUEL_END).stars.every((body) => body[3] > 0)).toBe(true);
  });
  it('orbits in depth without contact and can be replayed backwards', () => {
    const plan = planDuel([old, newStar]);
    const start = duelAt(plan, 0);
    let last = -1,
      near = false,
      far = false;
    for (let i = 0; i <= RELEASE * 20; i++) {
      const {
        stars: [a, b],
        phase,
      } = duelAt(plan, i / 20);
      expect(phase).toBeGreaterThan(last);
      last = phase;
      near ||= a[2] > 0;
      far ||= a[2] < 0;
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(a[3] + b[3]);
    }
    expect(near && far).toBe(true);
    const [a, b] = duelAt(plan, DUEL_END).stars;
    expect(a[3]).toBe(0);
    expect(b[3]).toBeGreaterThan(0);
    expect(duelAt(plan, 0)).toEqual(start);
  });
  it('keeps older activity in the opening pull and remains finite with one week', () => {
    const long = planDuel([star([100], 0, 200), star([8], 180, 200)]);
    expect(duelAt(long, 0).shift).toBeGreaterThan(0);
    const short = planDuel([star([9], 0, 0), star([6], 0, 0)]);
    expect(short.winner).toBe(0);
    expect(duelAt(short, 15).stars.flat().every(Number.isFinite)).toBe(true);
  });
});
