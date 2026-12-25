import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Conductor, type Scene } from '../src/audio/conductor.ts';
import { instruments } from '../src/audio/instruments.ts';
import type { Mixer } from '../src/audio/mixer.ts';
import { FALL } from '../src/core/duel.ts';
import { BIRTH, buildLife, stateAt } from '../src/core/life.ts';
import { profileStory } from '../src/core/profile.ts';
import {
  type Cue,
  clashCues,
  crowdCues,
  duelCues,
  filmCues,
  filmMix,
  flashOf,
  lifeCues,
  lifeMix,
  type Mix,
  NOTHING,
  pairMix,
  starMix,
} from '../src/core/score.ts';
import { gatherSeconds, gazersAt } from '../src/core/stargazers.ts';
import { FINISH, IMPACT, orbit, outcome, pairAt } from '../src/core/studio.ts';
import type { Project } from '../src/github/explore.ts';
import { history, recorded, weeks } from './histories.ts';

const lives = recorded.map((h) => buildLife(h));
const lifeOf = (repo: string) => {
  const life = lives.find((l) => l.history.repo === repo);
  if (!life) throw new Error(repo);
  return life;
};
const known = (cue: Cue) => cue.sound in instruments;

function check(mix: Mix) {
  for (const [key, value] of Object.entries(mix)) {
    if (typeof value !== 'number') continue;
    expect(Number.isFinite(value), key).toBe(true);
    expect(value, key).toBeGreaterThanOrEqual(0);
    if (key === 'speed') {
      expect(value).toBeGreaterThanOrEqual(0.64);
      expect(value).toBeLessThanOrEqual(2);
    } else if (!['colour', 'gust'].includes(key)) expect(value, key).toBeLessThanOrEqual(1.6);
  }
}

describe('the score', () => {
  it('builds a low rumble before a single ignition', () => {
    const life = lifeOf('atom/atom');
    const mix = (time: number) => lifeMix(life, stateAt(life, time));
    expect(mix(0.7).deep).toBe(0);
    expect(mix(1.5).deep).toBeGreaterThan(mix(1).deep);
    expect(mix(1.8).wind).toBeGreaterThan(mix(BIRTH).wind);
    const cues = lifeCues(life).filter((cue) => cue.sound === 'ignite');
    expect(cues).toHaveLength(1);
    expect(cues[0]?.at).toBeCloseTo(BIRTH - 0.45);
  });

  it('ignites with the fifth commit, and stays quiet in a cloud that never does', () => {
    const at = (commits: number[]) => {
      const life = buildLife(history(commits));
      const cues = lifeCues(life).filter((cue) => cue.sound === 'ignite');
      return { life, cues, end: lifeMix(life, stateAt(life, life.duration)) };
    };
    const cloud = at([2, 1]);
    expect(cloud.cues).toHaveLength(0);
    expect(cloud.end.fire).toBe(0);
    expect(cloud.end.wind).toBeGreaterThan(0.1);
    const late = at([2, 1, 0, 2, 4]);
    expect(late.cues).toHaveLength(1);
    expect(late.cues[0]?.at).toBeCloseTo((late.life.light?.lit ?? 0) - 0.45);
  });

  it('has something sensible to play at any moment of any life', () => {
    fc.assert(
      fc.property(
        fc.array(fc.nat({ max: 900 }), { minLength: 1, maxLength: 200 }),
        fc.boolean(),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (commits, archived, x) => {
          const life = buildLife(history(commits, { archived }));
          const time = x * life.duration;
          const mix = lifeMix(life, stateAt(life, time));
          check(mix);
          // The same second always sounds the same.
          expect(lifeMix(life, stateAt(life, time))).toEqual(mix);
          expect(lifeCues(life).every(known)).toBe(true);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('puts the blast on the flash, after a silence', () => {
    for (const life of lives) {
      const flash = flashOf(life);
      const cues = lifeCues(life);
      expect(cues.map(({ at }) => at)).toEqual(cues.map(({ at }) => at).sort((a, b) => a - b));
      const boom = cues.filter(({ sound }) => sound === 'boom');
      expect(boom.map(({ at }) => at)).toEqual(flash === null ? [] : [flash]);
      if (flash === null) continue;
      expect(stateAt(life, flash + 0.01).ejecta).toBeGreaterThanOrEqual(0);
      expect(stateAt(life, flash - 0.01).ejecta).toBe(-1);
      expect(lifeMix(life, stateAt(life, flash - 0.05)).room).toBeLessThan(0.1);
      expect(lifeMix(life, stateAt(life, flash - 3)).room).toBeGreaterThan(0.9);
      expect(lifeMix(life, stateAt(life, flash + 0.02)).room).toBe(1);
    }
  });

  it('gives each kind of remnant its own sound', () => {
    const last = (repo: string) => {
      const life = lifeOf(repo);
      return lifeMix(life, stateAt(life, life.duration));
    };
    const pulsar = last('atom/atom');
    const hole = last('torvalds/linux');
    const dwarf = last('request/request');
    expect([pulsar.pulse, hole.pulse, dwarf.pulse]).toEqual([1, 0, 0]);
    expect([pulsar.disc, hole.disc > 0.1, dwarf.disc]).toEqual([0, true, 0]);
    expect(pulsar).toEqual({ ...NOTHING, pulse: 1 });
    expect(dwarf.deep).toBeGreaterThan(0);
    expect(dwarf.fire).toBe(0);
  });

  it('is brighter when the star is hotter, and quiet when nobody feeds a black hole', () => {
    const life = buildLife(history([...weeks(60, 40), ...weeks(60, 1)]));
    const busy = lifeMix(life, stateAt(life, 20));
    const slow = lifeMix(life, stateAt(life, 40));
    expect(busy.colour).toBeGreaterThan(1.5 * slow.colour);
    expect(busy.fire).toBeGreaterThan(1.5 * slow.fire);
    const linux = lifeOf('torvalds/linux').history;
    const stopped = buildLife(linux, { stopNow: true });
    const fed = lifeMix(stopped, stateAt(stopped, 40));
    const starved = lifeMix(stopped, stateAt(stopped, stopped.duration));
    expect(starved.disc).toBeLessThan(0.2 * fed.disc);
    expect(starved.deep).toBeLessThan(0.2 * fed.deep);
    const empty = starMix({ ...stateAt(stopped, 40), accretion: 0 });
    expect(empty.deep + empty.disc + empty.wind).toBe(0);
  });

  it('keeps the continuous sound of a burning star dominated by its surface', () => {
    for (const life of lives) {
      for (let time = BIRTH + 3; time <= life.duration; time += 0.25) {
        const state = stateAt(life, time);
        if (state.ejecta >= 0) continue;
        const { deep, fire } = lifeMix(life, state);
        expect(fire).toBeGreaterThan(deep);
      }
    }
  });

  it('slows the surface as the star grows, with mass and temperature held in solar units', () => {
    const life = lifeOf('atom/atom');
    const at = (time: number) => lifeMix(life, stateAt(life, time)).speed;
    expect(at(6)).toBeGreaterThan(at(12));
    expect(at(12)).toBeGreaterThan(at(35));
    const star = { ...stateAt(life, 12), mass: 1, radius: 1, temperature: 5772 };
    const speed = starMix(star).speed;
    expect(starMix({ ...star, radius: 2 }).speed).toBeLessThan(speed);
    expect(starMix({ ...star, mass: 4, radius: 2 }).speed).toBeCloseTo(speed);
    expect(starMix({ ...star, temperature: 2 * star.temperature }).speed).toBeLessThan(speed);
  });

  it('brings the GitHub stars in with a wind, and closes each ring with a blow', () => {
    expect(crowdCues(0, 5)).toEqual([]);
    expect(crowdCues(6, 5)).toHaveLength(1);
    for (const stars of [6, 900, 12_000, 250_000]) {
      const cues = crowdCues(stars, 5);
      // The last blow is the last star, and each one is heavier than the one before.
      expect(cues.at(-1)?.at).toBeCloseTo(5 + gatherSeconds(stars), 6);
      expect(gazersAt(stars, (cues.at(-1)?.at ?? 0) - 5)).toBe(stars);
      const levels = cues.map(({ level }) => level);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
      for (const [i, { at }] of cues.entries())
        if (i) expect(at - (cues[i - 1]?.at ?? 0)).toBeGreaterThan(0.25);
    }
    const life = lifeOf('react/react');
    const wind = (age: number) => lifeMix(life, stateAt(life, BIRTH + age)).wind;
    const seconds = gatherSeconds(life.history.stars);
    expect(wind(seconds)).toBeGreaterThan(3 * wind(seconds + 1.1));
  });

  it('follows the film of an account from one star to the next', () => {
    const projects = lives.slice(0, 6).map(
      ({ history: h }): Project => ({
        kind: 'repo',
        name: h.repo,
        repo: h.repo,
        createdAt: h.startWeek * 1000,
        pushedAt: h.fetchedAt * 1000,
        archived: h.archived,
        fork: false,
        language: h.language,
        description: null,
        stars: h.stars,
      }),
    );
    const story = profileStory(projects, (recorded[0]?.fetchedAt ?? 0) * 1000);
    const known = new Map(lives.map((life) => [life.history.repo, life]));
    for (const map of [known, new Map()]) {
      for (let time = 0; time <= story.duration; time += 0.05) check(filmMix(story, map, time));
      const cues = filmCues(story, map);
      expect(cues.filter(({ sound }) => sound === 'ignite')).toHaveLength(story.scenes.length);
      for (const { at } of cues) {
        expect(at).toBeGreaterThanOrEqual(0);
        expect(at).toBeLessThan(story.duration);
      }
    }
    const booms = filmCues(story, known).filter(({ sound }) => sound === 'boom');
    const heavy = lives.slice(0, 6).filter((life) => flashOf(life) !== null);
    expect(booms).toHaveLength(heavy.length);
  });

  it('stays quiet between two stars, even with hundreds of repositories', () => {
    const projects = Array.from(
      { length: 209 },
      (_, i): Project => ({
        kind: 'repo',
        name: `r${i}`,
        repo: `a/r${i}`,
        createdAt: i * 1e9,
        pushedAt: i * 1e9,
        archived: false,
        fork: false,
        language: null,
        description: null,
        stars: i % 20 ? 0 : i,
      }),
    );
    const story = profileStory(projects);
    const linux = lifeOf('torvalds/linux');
    const map = new Map(story.scenes.map(({ project }) => [project.repo, linux]));
    const cues = filmCues(story, map);
    expect(cues.filter(({ sound }) => sound === 'ignite')).toHaveLength(story.scenes.length);
    expect(cues.some(({ sound }) => sound === 'boom')).toBe(true);
    for (const { sound, at, until } of cues) {
      const scene = story.scenes.find(({ arrive, leave }) => at >= arrive && at < leave);
      if (!scene || ['ignite', 'pass'].includes(sound)) continue;
      expect(until, sound).toBe(scene.leave);
    }
  });

  it('strikes when two projects meet, and lets the picture place them', () => {
    const pairs = [
      ['react/react', 'sveltejs/svelte'],
      ['react/react', 'atom/atom'],
      ['angular/angular.js', 'atom/atom'],
      ['torvalds/linux', 'react/react'],
      ['torvalds/linux', 'microsoft/vscode'],
    ] as const;
    const ends = new Set<string>();
    for (const [a, b] of pairs) {
      const states = pairAt(lifeOf(a), lifeOf(b), 1);
      const end = outcome(...states);
      ends.add(end);
      for (let time = 0; time <= FINISH; time += 0.05) {
        const { separation } = orbit(1, 1, 0, time, 1.6);
        const mix = pairMix(states, { separation, sides: [-0.4, 0.4] }, time);
        check(mix);
        if (time < IMPACT - 0.2) expect(mix.pair?.[0].pan).toBeLessThan(0);
      }
      const cues = clashCues(end);
      expect(cues.every(known)).toBe(true);
      if (end === 'Black hole merger') {
        expect(cues.map(({ sound }) => sound)).toEqual(['chirp']);
        const orbit = { separation: 0, sides: [0, 0] } as const;
        const atAge = (age: number) => pairMix(states, orbit, IMPACT + age);
        expect(atAge(0.5).disc).toBe(0);
        expect(atAge(2).disc).toBeGreaterThan(0);
        expect(atAge(5).disc).toBeGreaterThan(atAge(2).disc);
      } else {
        expect(cues.some(({ at }) => at === IMPACT)).toBe(true);
      }
    }
    expect(ends.size).toBe(5);
  });

  it('marks each turn of a duel, then plays the collision at its impact', () => {
    const upsets = [
      { at: 9, side: 1 },
      { at: 21, side: 0 },
    ] as const;
    const cues = duelCues({ upsets: [...upsets], end: 'Kilonova' });
    expect(cues.every(known)).toBe(true);
    expect(cues.slice(0, 2).map(({ at }) => at)).toEqual([9, 21]);
    expect(cues.slice(2)).toEqual(
      clashCues('Kilonova').map((cue) => ({ ...cue, at: cue.at + FALL })),
    );
  });
});

/** Writes down what the desk is asked for, instead of playing it. */
function rehearse() {
  const log: { sound: string; at: number; late: number; end?: number }[] = [];
  const hushed: boolean[] = [];
  const mixer = {
    set() {},
    beat() {},
    play: ({ sound }: Cue, at: number, late = 0, end?: number) =>
      log.push({ sound, at, late, end }),
    hush: (_now: number, all: boolean) => hushed.push(all),
  };
  const conductor = new Conductor(mixer as unknown as Mixer);
  let now = 0;
  const run = (scene: Partial<Scene>, from: number, to: number, pace = 1) => {
    for (let time = from; time < to; time += pace / 60) {
      now += 1 / 60;
      conductor.hear(
        { name: 'a', time, playing: true, mix: NOTHING, cues: [], ...scene } as Scene,
        now,
      );
    }
    return now;
  };
  return { log, hushed, run };
}

describe('the conductor', () => {
  const cues: Cue[] = [
    { at: 2, sound: 'gong', level: 1 },
    { at: 5, sound: 'riser', level: 1, tied: true },
    { at: 8, sound: 'boom', level: 1 },
  ];

  it('plays each cue once, on time, whatever the pace', () => {
    for (const pace of [1, 4]) {
      const { log, run } = rehearse();
      run({ cues }, 0, 10, pace);
      expect(log.map(({ sound }) => sound)).toEqual(['gong', 'riser', 'boom']);
      for (const [i, { at }] of log.entries())
        expect(Math.abs(at - (cues[i]?.at ?? 0) / pace - 1 / 60)).toBeLessThan(0.03);
    }
  });

  it('tells the desk when to fade what a star leaves behind', () => {
    const boom: Cue[] = [{ at: 2, sound: 'boom', level: 1, until: 4 }];
    const { log, run } = rehearse();
    run({ cues: boom }, 0, 3);
    expect(log[0]?.end).toBeCloseTo(4, 1);
    // Past that point, a jump does not bring it back.
    run({ cues: boom }, 5, 6);
    expect(log).toHaveLength(1);
  });

  it('joins what is under way after a jump, and skips what is not', () => {
    const { log, hushed, run } = rehearse();
    run({ cues }, 0, 1);
    run({ cues }, 8.5, 9);
    // The mixing desk drops what is already over: here it only sees how late it is.
    expect(log.map(({ sound }) => sound)).toEqual(['gong', 'riser', 'boom']);
    expect(log[2]?.late).toBeCloseTo(0.5 + 0.12, 1);
    expect(hushed).toContain(true);
  });

  it('stops what leads to something when the story stops', () => {
    const { log, hushed, run } = rehearse();
    run({ cues }, 4, 6);
    run({ cues, playing: false, time: 6 }, 0, 1);
    expect(hushed.at(-1)).toBe(false);
    run({ cues }, 6.02, 7);
    expect(log.filter(({ sound }) => sound === 'riser')).toHaveLength(2);
    expect(log.at(-1)?.late).toBeCloseTo(1.13, 1);
  });
});
