import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BIRTH,
  BURN,
  buildLife,
  CLEAR,
  EPILOGUE,
  FLASH_AT,
  hasEpilogue,
  type Life,
  stateAt,
  timeOfWeek,
  weekAtTime,
} from '../src/core/life.ts';
import {
  captionAt,
  forecast,
  portraitCaption,
  readings,
  replayCaption,
} from '../src/core/narrative.ts';
import { profileStory } from '../src/core/profile.ts';
import { replayAt } from '../src/core/replay.ts';
import { settledAfter } from '../src/core/stargazers.ts';
import { WEEK } from '../src/core/types.ts';
import { displayRadius, holeRadius } from '../src/render/direction.ts';
import { impacts } from '../src/render/streams.ts';
import { history, recorded, weeks } from './histories.ts';

/** Every quarter of a second of a life. */
const moments = (life: Life, step = 0.25) =>
  Array.from({ length: Math.floor(life.duration / step) + 1 }, (_, i) => i * step);

function expectSane(life: Life) {
  for (const time of moments(life)) {
    const state = stateAt(life, time);
    for (const [key, value] of Object.entries(state)) {
      if (typeof value === 'number') expect(value, `${key} at ${time}s`).toSatisfy(Number.isFinite);
    }
    for (const key of ['vitality', 'activity', 'cloud', 'ignition', 'implosion'] as const) {
      expect(state[key], `${key} at ${time}s`).toBeGreaterThanOrEqual(0);
      expect(state[key], `${key} at ${time}s`).toBeLessThanOrEqual(1);
    }
    expect(state.mass).toBeGreaterThan(0);
    expect(state.radius).toBeGreaterThan(0);
    expect(displayRadius(state)).toBeGreaterThanOrEqual(0);
    expect(captionAt(life, state).text).not.toMatch(/undefined|NaN|Invalid/);
    expect(readings(life, state)).toHaveLength(4);
  }
}

describe('the simulation', () => {
  it('builds the core from week zero, then continues with week one', () => {
    const life = buildLife(history([6, 9]));
    expect(BIRTH).toBe(2.5);
    expect(life.duration).toBe(41);
    expect(stateAt(life, 0.7)).toMatchObject({ commits: 0, ignition: 0 });
    const first = impacts(life).filter((m) => m.at < BIRTH);
    expect(first).toHaveLength(6);
    for (const [i, { at }] of first.entries()) {
      expect(stateAt(life, at - 0.001).commits).toBe(i);
      expect(stateAt(life, at + 0.001).commits).toBe(i + 1);
    }
    const core = stateAt(life, 1.8);
    expect(core.ignition).toBeGreaterThan(0);
    expect(core.ignition).toBeLessThan(1);
    expect(stateAt(life, BIRTH)).toMatchObject({ commits: 6, ignition: 1 });
    expect(stateAt(life, timeOfWeek(life, 1)).commits).toBe(15);
    expect(stateAt(life, 1.8)).toEqual(core);
  });

  it('keeps the count exact even when the first week needs bundling', () => {
    for (const count of [1, 30, 101, 100000]) {
      const life = buildLife(history([count]));
      expect(impacts(life)).toHaveLength(Math.min(36, count));
      expect(stateAt(life, BIRTH).commits).toBe(count);
      expect(stateAt(life, life.duration).commits).toBe(count);
    }
  });

  it('lands the first grain on the count even with undated commits', () => {
    const life = buildLife(history([1, 2], { totalCommits: 4 }));
    const grain = impacts(life)[0];
    if (!grain) throw new Error('Missing first commit');
    expect(stateAt(life, grain.at - 0.001).commits).toBe(0);
    expect(stateAt(life, grain.at + 0.001).commits).toBe(1);
  });

  it('leaves the dust of the smallest projects in suspension', () => {
    for (const commits of [[1], [4], [1, 0, 1, 2], [2, ...weeks(200, 0), 2]]) {
      for (const archived of [false, true]) {
        const h = history(commits, { archived });
        const life = buildLife(h, { stopNow: true });
        expect(life).toMatchObject({
          light: null,
          collapse: null,
          events: [],
          hypothetical: false,
        });
        expect(hasEpilogue(life)).toBe(false);
        expect(life.duration).toBe(BIRTH + BURN);
        expectSane(life);
        for (const time of moments(life)) {
          const state = stateAt(life, time);
          expect(state).toMatchObject({ phase: 'nebula', ignition: 0, luminosity: 0 });
          expect(state.cloud).toBe(1);
        }
        const end = stateAt(life, life.duration);
        expect(captionAt(life, end)).toMatchObject({ title: 'Dust cloud' });
        expect(captionAt(life, end).text).toContain('5');
      }
    }
    expect(forecast(buildLife(history([1, 1])))).toContain('3 more commits');
    expect(forecast(buildLife(history([4])))).toContain('1 more commit ');
  });

  it('lights a star on the fifth commit, whenever it comes', () => {
    for (const commits of [[5], [4, 1, 0], [3, 0, 0, 0, 1, 1, 7], [1, ...weeks(300, 0), 4, 1, 1]]) {
      for (const stopNow of [false, true]) {
        const life = buildLife(history(commits), { stopNow });
        const { light } = life;
        if (!light) throw new Error('It must light up');
        expect(stateAt(life, light.at - 0.01).ignition).toBe(0);
        if (light.week) {
          expect(stateAt(life, light.at - 0.02).commits).toBeLessThan(5);
          expect(stateAt(life, light.at + 0.02).commits).toBeGreaterThanOrEqual(5);
        }
        expect(stateAt(life, light.lit)).toMatchObject({ ignition: 1, phase: 'burning' });
        expect(life.events[0]).toMatchObject({ kind: 'ignition', at: light.lit });
        // The clock of the birth never goes back, nor jumps.
        let before = stateAt(life, 0).formation;
        for (let time = 0.02; time < light.lit + 1; time += 0.02) {
          const { formation } = stateAt(life, time);
          expect(formation).toBeGreaterThanOrEqual(before);
          expect(formation - before).toBeLessThan(0.12);
          before = formation;
        }
      }
    }
  });

  it('lights up in time to explode, even when a whole history comes at the last minute', () => {
    const life = buildLife(history([1, ...weeks(300, 0), 60_000]));
    if (!life.light || !life.collapse) throw new Error('It must explode');
    expect(life.light.lit).toBeLessThan(life.collapse.at - 5);
    expect(stateAt(life, life.collapse.at - 5)).toMatchObject({ ignition: 1 });
    expect(stateAt(life, life.duration).remnant).toBe('black-hole');
  });

  it('gives the same star for the same history', () => {
    const [first] = recorded;
    if (!first) throw new Error('No recorded star');
    const run = () => {
      const life = buildLife(first);
      return moments(life, 1).map((t) => stateAt(life, t));
    };
    expect(run()).toEqual(run());
  });

  it.each(recorded.map((h) => [h.repo, h] as const))('stays sane for %s', (_, h) => {
    expectSane(buildLife(h));
    expectSane(buildLife(h, { stopNow: true }));
  });

  it('stays sane for any history', () => {
    const anyHistory = fc
      .record({
        commits: fc.array(fc.oneof(fc.constant(0), fc.nat(40), fc.nat(5000)), { maxLength: 400 }),
        archived: fc.boolean(),
        silence: fc.nat(300),
        unattributed: fc.nat(10_000),
      })
      .map(({ commits, archived, silence, unattributed }) => {
        const base = history([1, ...commits], { archived });
        return {
          ...base,
          totalCommits: base.totalCommits + unattributed,
          fetchedAt: base.fetchedAt + silence * WEEK,
        };
      });
    fc.assert(
      fc.property(anyHistory, fc.boolean(), (h, stopNow) => {
        const life = buildLife(h, { stopNow });
        expect(life.events[0]?.kind).toBe(life.light ? 'ignition' : undefined);
        for (let i = 0; i <= 12; i++) {
          const state = stateAt(life, (life.duration * i) / 12);
          for (const value of [state.mass, state.temperature, state.radius, state.luminosity]) {
            expect(Number.isFinite(value) && value >= 0).toBe(true);
          }
        }
      }),
      { numRuns: 150 },
    );
  });

  it('never jumps on screen, except when a star explodes', () => {
    for (const h of recorded) {
      const life = buildLife(h, { stopNow: true });
      const step = 1 / 60;
      let previous = stateAt(life, 0);
      for (const time of moments(life, step).slice(1)) {
        const state = stateAt(life, time);
        const exploding = state.ejecta >= 0 && state.ejecta <= step && life.fate !== 'white-dwarf';
        if (!exploding) {
          const change = Math.abs(displayRadius(state) - displayRadius(previous));
          expect(change, `${h.repo} at ${time.toFixed(2)}s`).toBeLessThan(0.06);
        }
        previous = state;
      }
    }
  });
});

describe('time', () => {
  const life = buildLife(history(weeks(200, 5)));

  it('maps weeks to playback and back', () => {
    for (const week of [0, 1, 73.5, 200]) {
      expect(weekAtTime(life, timeOfWeek(life, week))).toBeCloseTo(week);
    }
  });

  it('is clamped to the life of the star', () => {
    expect(stateAt(life, -10)).toEqual(stateAt(life, 0));
    expect(stateAt(life, 1e6)).toEqual(stateAt(life, life.duration));
  });

  it('starts with a nebula and no star', () => {
    const state = stateAt(life, 0);
    expect(state).toMatchObject({ phase: 'nebula', ignition: 0, cloud: 1 });
  });
});

describe('a repository that is alive', () => {
  it('burns until today, without an ending', () => {
    const life = buildLife(history(weeks(100, 10)));
    expect(life).toMatchObject({ dead: false, hypothetical: false, duration: BIRTH + BURN });
    expect(stateAt(life, life.duration).phase).toBe('burning');
  });

  it('turns into a giant when commits slow down', () => {
    const life = buildLife(history([...weeks(150, 30), ...weeks(80, 1)]));
    const before = stateAt(life, timeOfWeek(life, 140));
    const after = stateAt(life, life.duration);
    expect(before.phase).toBe('burning');
    expect(after.phase).toBe('giant');
    expect(after.temperature).toBeLessThan(before.temperature);
    expect(after.radius).toBeGreaterThan(before.radius * 10);
  });

  it('shows what would happen if commits stopped now', () => {
    const life = buildLife(history(weeks(100, 100)), { stopNow: true });
    expect(life).toMatchObject({ dead: false, hypothetical: true, fate: 'neutron-star' });
    expect(life.duration).toBe(BIRTH + BURN + EPILOGUE);
    expect(stateAt(life, life.duration).remnant).toBe('neutron-star');
  });

  it('knows how far it is from a supernova', () => {
    expect(forecast(buildLife(history(weeks(100, 10))))).toContain('5,400 more commits');
    expect(forecast(buildLife(history(weeks(100, 100))))).toContain(
      'explode and leave a pulsar. It needs 30,000 more commits to become a black hole',
    );
  });
});

describe('a repository that is dead', () => {
  it('is one without a commit for a year', () => {
    const quiet = (silence: number) => buildLife(history([...weeks(50, 5), ...weeks(silence, 0)]));
    expect(quiet(40).dead).toBe(false);
    expect(quiet(60).dead).toBe(true);
  });

  it('is one that was archived, however recent', () => {
    expect(buildLife(history(weeks(50, 5), { archived: true })).dead).toBe(true);
  });

  it.each([
    [10, 'white-dwarf', 'shedding'],
    [100, 'neutron-star', 'supernova'],
  ] as const)('with %i commits a week, becomes a %s', (pace, remnant, phase) => {
    const life = buildLife(history(weeks(100, pace), { archived: true }));
    expect(stateAt(life, BIRTH + BURN + FLASH_AT + 0.5).phase).toBe(phase);
    expect(stateAt(life, life.duration)).toMatchObject({ phase: 'remnant', remnant });
  });
});

describe('a repository too heavy for a star', () => {
  const heavy = history(weeks(200, 500));
  const life = buildLife(heavy);
  const { at, week } = life.collapse ?? { at: 0, week: 0 };

  it('explodes when it passes 40,000 commits, while people still work on it', () => {
    expect(week).toBe(79);
    expect(at).toBeCloseTo(timeOfWeek(life, 79));
    expect(life).toMatchObject({ dead: false, duration: BIRTH + BURN });
    expect(stateAt(life, at - 5).phase).toBe('burning');
    expect(stateAt(life, at - 2).phase).toBe('swelling');
    expect(stateAt(life, at + 1).phase).toBe('supernova');
    expect(stateAt(life, life.duration)).toMatchObject({
      phase: 'feeding',
      remnant: 'black-hole',
      commits: 100_000,
    });
    expect(life.events.find((e) => e.kind === 'supernova')?.at).toBe(at);
    expect(forecast(life)).toContain('A black hole since July 2016');
  });

  it('never stops growing while commits arrive', () => {
    let previous = stateAt(life, at + 0.1);
    for (let time = at + 0.5; time <= life.duration; time += 0.5) {
      const state = stateAt(life, time);
      expect(state.mass).toBeGreaterThan(previous.mass);
      expect(state.radius).toBeGreaterThan(previous.radius);
      expect(holeRadius(state)).toBeGreaterThan(holeRadius(previous));
      previous = state;
    }
  });

  it('shows the whole blast, even when it happened last week', () => {
    for (const count of [80, 81, 90]) {
      const recent = buildLife(history(weeks(count, 500)));
      expect(recent.collapse).not.toBeNull();
      const end = stateAt(recent, recent.duration);
      expect(end).toMatchObject({ phase: 'feeding', remnant: 'black-hole' });
      expect(end.ejecta).toBeGreaterThanOrEqual(CLEAR - 0.001);
    }
  });

  it('goes dark when commits stop, without a second explosion', () => {
    for (const ended of [
      buildLife(heavy, { stopNow: true }),
      buildLife({ ...heavy, archived: true }),
    ]) {
      const fed = stateAt(ended, BIRTH + BURN);
      const starved = stateAt(ended, ended.duration);
      expect(fed.accretion).toBeGreaterThan(0.5);
      expect(starved).toMatchObject({ phase: 'remnant', remnant: 'black-hole' });
      expect(starved.accretion).toBeLessThan(0.05);
      expect(starved.mass).toBe(fed.mass);
      for (const time of moments(ended).filter((t) => t > BIRTH + BURN)) {
        expect(stateAt(ended, time).phase).toBe('remnant');
      }
    }
  });
});

describe('pace', () => {
  it('is not fooled by history imported in one go', () => {
    const life = buildLife(history([5000, ...weeks(200, 20)]));
    expect(stateAt(life, life.duration).phase).toBe('burning');
  });

  it('counts the commits that GitHub cannot attribute', () => {
    const life = buildLife(history(weeks(10, 10), { totalCommits: 400 }));
    expect(stateAt(life, life.duration).commits).toBe(400);
  });
});

describe('the sentences of the film', () => {
  /** What is written beside a star, from its first commit until the camera has left. */
  function subtitles(source: ReturnType<typeof history>) {
    const life = buildLife(source);
    const last = source.commits.findLastIndex((c) => c > 0);
    const [scene] = profileStory(
      [
        {
          kind: 'repo',
          name: 'a',
          repo: source.repo,
          createdAt: source.startWeek * 1000,
          pushedAt: (source.startWeek + last * WEEK) * 1000,
          archived: source.archived,
          fork: false,
          language: null,
          description: null,
          stars: source.stars,
        },
      ],
      source.fetchedAt * 1000,
    ).scenes;
    if (!scene) throw new Error('One scene expected');
    const shown: { text: string; seconds: number }[] = [];
    for (let t = scene.time + settledAfter(source.stars); t < scene.leave + 0.45; t += 1 / 60) {
      const text = replayCaption(life, replayAt(scene, life, t));
      if (shown.at(-1)?.text !== text) shown.push({ text, seconds: 0 });
      const current = shown.at(-1);
      if (current) current.seconds += 1 / 60;
    }
    return shown;
  }

  it('leave the time to read why a star ends', () => {
    for (const source of recorded) {
      const shown = subtitles(source);
      expect(shown.length, source.repo).toBeLessThanOrEqual(2);
      const { text, seconds } = shown.at(-1) ?? { text: '', seconds: 0 };
      expect(text).not.toMatch(/undefined|NaN|Invalid/);
      // Letters per second. Faster than film subtitles, but the date is on the page too.
      expect(text.length / seconds, `${source.repo}: ${text}`).toBeLessThan(33);
    }
  });

  it('say what happened', () => {
    const end = (repo: string) => {
      const source = recorded.find((h) => h.repo === repo);
      if (!source) throw new Error(repo);
      return subtitles(source).at(-1)?.text;
    };
    expect(end('atom/atom')).toBe(
      'Archived, with no commit since November 2022. Out of fuel, the core collapses.',
    );
    expect(end('request/request')).toMatch(/^No commit since February 2020\. .* sheds its layers/);
    expect(end('torvalds/linux')).toMatch(/collapses under its own weight/);
    expect(subtitles(history(weeks(20, 9))).map(({ text }) => text)).toEqual([
      'Commits keep coming. The core burns hot and steady.',
    ]);
  });

  it('explain a star without commits by its last push', () => {
    const now = Date.UTC(2026, 11, 25);
    const caption = (pushedAt: number | null, archived = false) =>
      portraitCaption({ archived, pushedAt }, now);
    expect(caption(Date.UTC(2018, 4, 14))).toContain('swells and cools');
    expect(caption(Date.UTC(2026, 11, 1))).toContain('Recent work');
    expect(caption(Date.UTC(2026, 11, 1), true)).toContain('Archived');
    expect(caption(null)).toBeNull();
  });
});
