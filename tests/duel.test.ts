import { describe, expect, it } from 'vitest';
import {
  DUEL_END,
  duelAt,
  duelOrbit,
  FALL,
  LAST_WEEK,
  percentages,
  planDuel,
  REVEAL,
} from '../src/core/duel.ts';
import { buildLife } from '../src/core/life.ts';
import { IMPACT, TOUCH } from '../src/core/studio.ts';
import { type History, WEEK } from '../src/core/types.ts';
import { demoStar } from '../src/github/demo.ts';
import { recorded } from './histories.ts';

const first = Date.UTC(2024, 0, 7) / 1000;
const star = (repo: string, commits: number[], offset = 0, more: Partial<History> = {}) =>
  buildLife({
    ...demoStar,
    repo: `test/${repo}`,
    releases: [],
    startWeek: first + offset * WEEK,
    fetchedAt: first + 60 * WEEK,
    commits,
    totalCommits: commits.reduce((sum, c) => sum + c, 0),
    ...more,
  });
const weeks = (count: number, commits: number) => Array<number>(count).fill(commits);
const every = (step: number, see: (seconds: number) => void) => {
  for (let i = 0; i * step <= DUEL_END; i++) see(i * step);
};

describe('a duel', () => {
  const steady = star('steady', weeks(52, 10));
  const rising = star('rising', [...weeks(40, 2), ...weeks(12, 60)]);
  const plan = planDuel([steady, rising]);

  it('lets a burst of commits turn the balance around, and says why', () => {
    expect(plan.winner).toBe(1);
    expect(plan.upsets).toHaveLength(1);
    const [upset] = plan.upsets;
    expect(upset?.side).toBe(1);
    const at = upset?.at ?? 0;
    expect(duelAt(plan, at - 0.05).lead).toBeGreaterThan(0);
    expect(duelAt(plan, at).lead).toBeLessThan(0);
    expect(duelAt(plan, at + 2).percent[1]).toBeGreaterThan(50);
    const { beat } = duelAt(plan, at + 0.1);
    expect(beat.title).toBe('rising takes the lead');
    expect(beat.text).toMatch(/^\d+ commits in 4 weeks, up from \d+\. steady made 40\.$/);
  });

  it('gives the same result whichever star comes first', () => {
    const turned = planDuel([rising, steady]);
    expect(turned.winner).toBe(0);
    expect(turned.upsets.map((u) => u.at)).toEqual(plan.upsets.map((u) => u.at));
    every(1, (t) => expect(duelAt(turned, t).share).toBeCloseTo(1 - duelAt(plan, t).share, 10));
  });

  it('does not name a winner before the impact', () => {
    every(0.25, (t) => {
      const { over, beat } = duelAt(plan, t);
      expect(over).toBe(t >= REVEAL);
      expect(/\bwins$/.test(beat.title)).toBe(over);
    });
    expect(REVEAL).toBeGreaterThan(FALL + IMPACT);
    expect(duelAt(plan, DUEL_END).beat.title).toBe('rising wins');
  });

  it('shows two percentages that add up to 100 and agree with the leader', () => {
    expect(percentages(0.505)).toEqual([51, 49]);
    every(0.1, (t) => {
      const { percent, lead } = duelAt(plan, t);
      expect(percent[0] + percent[1]).toBe(100);
      if (percent[0] !== 50) expect(percent[0] > 50).toBe(lead > 0);
    });
    const { percent, beat } = duelAt(plan, DUEL_END);
    expect(beat.text).toContain(`${percent[1]}% of the pull`);
  });

  it('never lets a title and the bar disagree, whatever the pair', () => {
    const lives = recorded.map((history) => buildLife(history));
    const titles = new Set<string>();
    for (const [i, a] of lives.entries())
      for (const b of lives.slice(i + 1)) {
        const duel = planDuel([a, b]);
        every(0.05, (t) => {
          const { beat, percent } = duelAt(duel, t);
          const said = `${beat.title}, ${percent.join('/')} at ${t} s`;
          if (beat.title === 'Neck and neck') expect(Math.max(...percent), said).toBeLessThan(54);
          else if (beat.leader !== null)
            expect(percent[beat.leader], said).toBeGreaterThanOrEqual(50);
          titles.add(beat.title.replace(/^\S+ (?=takes|pulls|closes|holds|wins)/, ''));
        });
      }
    expect([...titles]).toEqual(
      expect.arrayContaining(['takes the lead', 'closes in', 'pulls away', 'Neck and neck']),
    );
  });

  it('puts both projects on the same calendar', () => {
    const late = planDuel([steady, star('late', weeks(20, 40), 32)]);
    expect(duelAt(late, 0).date).toBe(first);
    expect(duelAt(late, 0).percent).toEqual([100, 0]);
    expect(duelAt(late, LAST_WEEK).date).toBe(first + 51 * WEEK);
    expect(late.winner).toBe(1);
  });

  it('starts with the pull of older commits', () => {
    const old = star('old', [...weeks(100, 90), ...weeks(150, 1)], 0, {
      fetchedAt: first + 400 * WEEK,
    });
    const young = star('young', weeks(150, 3), 100, { fetchedAt: first + 400 * WEEK });
    const long = planDuel([old, young]);
    expect(duelAt(long, 0).percent[0]).toBeGreaterThan(80);
    expect(long.winner).toBe(1);
  });

  it('leaves out the week that is not over', () => {
    const now = { fetchedAt: first + 51.5 * WEEK };
    const hasty = star('hasty', [...weeks(51, 2), 900], 0, now);
    expect(planDuel([star('steady', weeks(52, 10), 0, now), hasty]).winner).toBe(0);
  });

  it('can end in a draw', () => {
    const even = planDuel([steady, star('twin', weeks(52, 10))]);
    expect(even.winner).toBeNull();
    expect(even.upsets).toEqual([]);
    expect(duelAt(even, DUEL_END).percent).toEqual([50, 50]);
    expect(duelAt(even, DUEL_END).beat.title).toBe('A draw');
  });

  it('explains a surge that comes too late for a title of its own', () => {
    const late = star('late', [...weeks(48, 14), ...weeks(4, 90)]);
    const { beats } = planDuel([steady, late]);
    const end = beats.find((beat) => beat.title === 'No way back');
    expect(end?.text).toBe('360 commits in 4 weeks, up from 56. steady made 40.');
  });

  it('credits a release, and notices a silence', () => {
    const released = star('released', [...weeks(40, 2), ...weeks(12, 60)], 0, {
      releases: [{ tag: 'pkg@2.0.0', week: 41 }],
    });
    const texts = (...pair: Parameters<typeof planDuel>[0]) =>
      planDuel(pair).beats.map((beat) => beat.text);
    expect(texts(steady, released).join()).toContain('around the release of 2.0.0');
    const silent = star('silent', [...weeks(20, 30), ...weeks(32, 0)]);
    expect(texts(steady, silent).join()).toContain('silent made no commit in 4 weeks');
  });

  it('never leaves a gap or a number that is not one', () => {
    const now = { fetchedAt: first };
    const newborns = planDuel([star('a', [9], 0, now), star('b', [6], 0, now)]);
    expect(newborns.winner).toBe(0);
    for (const duel of [plan, newborns]) {
      const at = duelOrbit(duel, 1.5, 0);
      every(0.5, (t) => {
        const { share, heat, date, beat, film } = duelAt(duel, t);
        const { angle, separation, left, right } = at(film);
        for (const n of [share, ...heat, date, angle, separation, left, right])
          expect(Number.isFinite(n)).toBe(true);
        expect(beat.text).not.toMatch(/NaN|undefined|\b1 commits|\d\.\d{3,}/);
      });
      const times = duel.beats.map((beat) => beat.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
    }
  });
});

describe('the orbit of a duel', () => {
  const plan = planDuel([star('a', weeks(52, 10)), star('b', [...weeks(40, 2), ...weeks(12, 60)])]);

  it('is one spiral, closer and faster until they merge', () => {
    const at = duelOrbit(plan, 1.5, 0);
    let last = at(-FALL);
    let speed = 0;
    for (let t = -FALL + 0.1; t <= IMPACT; t += 0.1) {
      const now = at(t);
      expect(now.separation).toBeLessThan(last.separation);
      const step = now.angle - last.angle;
      expect(step).toBeGreaterThanOrEqual(speed - 1e-6);
      expect(now.left - now.right).toBeCloseTo(now.separation, 10);
      [last, speed] = [now, step];
    }
    expect(at(IMPACT).separation).toBeCloseTo(0, 5);
  });

  it('shows the same picture forwards and backwards', () => {
    const at = duelOrbit(plan, 1.5, 0);
    const once = [3, 20, 33].map((t) => [duelAt(plan, t), at(t - FALL)]);
    const again = [33, 20, 3].map((t) => [duelAt(plan, t), at(t - FALL)]).reverse();
    expect(again).toEqual(once);
  });

  it('keeps the star that leads near the middle', () => {
    const at = duelOrbit(plan, 1.5, 0);
    const upset = plan.upsets[0]?.at ?? 0;
    const before = at(upset - 2 - FALL);
    expect(Math.abs(before.left)).toBeLessThan(Math.abs(before.right));
    const later = at(LAST_WEEK - FALL);
    expect(Math.abs(later.right)).toBeLessThan(Math.abs(later.left));
  });
});

describe('the end of a duel', () => {
  const now = { fetchedAt: first + 400 * WEEK };
  // Dead for years, and heavy enough to leave a hole.
  const hole = star('hole', [...weeks(100, 700), ...weeks(80, 0)], 0, now);
  const alive = star('alive', weeks(200, 20), 0, now);

  it('depends on who wins when one of them is a black hole', () => {
    const collapse = planDuel([hole, alive]);
    expect([collapse.winner, collapse.end]).toEqual([1, 'Core collapse']);
    const busy = star('hole', [...weeks(100, 700), ...weeks(100, 20)], 0, now);
    const torn = planDuel([busy, star('small', weeks(200, 2), 0, now)]);
    expect(torn.winner).toBe(0);
    expect(torn.end).toBe('Tidal disruption');
  });

  it('tears a star along its orbit instead of merging it', () => {
    const busy = star('hole', [...weeks(100, 700), ...weeks(100, 20)], 0, now);
    const at = duelOrbit(planDuel([busy, star('small', weeks(200, 2), 0, now)]), 1.5, 0);
    expect(at(TOUCH + 0.5).path).toBeGreaterThanOrEqual(1.5);
  });
});
