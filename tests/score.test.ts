import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Conductor, type Scene } from '../src/audio/conductor.ts';
import { chordOf, chords, motifOf, noteAt } from '../src/audio/harmony.ts';
import { instruments } from '../src/audio/instruments.ts';
import type { Mixer } from '../src/audio/mixer.ts';
import { buildLife, stateAt } from '../src/core/life.ts';
import { profileStory } from '../src/core/profile.ts';
import {
  type Cue,
  clashCues,
  crowdCues,
  driftMix,
  filmCues,
  filmMix,
  flashOf,
  lifeCues,
  lifeMix,
  type Mix,
  NOTHING,
  pairMix,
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
const known = (cue: Cue) => cue.sound === 'bell' || cue.sound in instruments;

function check(mix: Mix) {
  for (const [key, value] of Object.entries(mix)) {
    if (typeof value !== 'number') continue;
    expect(Number.isFinite(value), key).toBe(true);
    expect(value, key).toBeGreaterThanOrEqual(0);
    if (!['colour', 'gust', 'chord'].includes(key)) expect(value, key).toBeLessThanOrEqual(1.6);
  }
}

describe('the score', () => {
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
    expect([pulsar.mood, hole.mood, dwarf.mood]).toEqual(['ember', 'abyss', 'glass']);
  });

  it('is brighter when the star is hotter, and quiet when nobody feeds a black hole', () => {
    const life = buildLife(history([...weeks(60, 40), ...weeks(60, 1)]));
    const busy = lifeMix(life, stateAt(life, 20));
    const slow = lifeMix(life, stateAt(life, 40));
    expect(busy.colour).toBeGreaterThan(1.5 * slow.colour);
    const linux = lifeOf('torvalds/linux').history;
    const stopped = buildLife(linux, { stopNow: true });
    const fed = lifeMix(stopped, stateAt(stopped, 40));
    const starved = lifeMix(stopped, stateAt(stopped, stopped.duration));
    expect(starved.disc).toBeLessThan(0.2 * fed.disc);
    expect(starved.melody).toBeLessThan(0.2);
  });

  it('counts GitHub stars when they land', () => {
    expect(crowdCues(0, 5)).toEqual([]);
    expect(crowdCues(6, 5)).toHaveLength(6);
    for (const [i, { at }] of crowdCues(6, 5).entries())
      expect(gazersAt(6, at - 5 + 0.05)).toBeGreaterThanOrEqual(i + 1);
    const crowd = crowdCues(250_000, 0);
    expect(crowd.length).toBeLessThan(14);
    expect(crowd.at(-1)?.at).toBeLessThanOrEqual(gatherSeconds(250_000));
    const notes = crowd.map(({ note }) => note ?? 0);
    expect(notes).toEqual([...notes].sort((a, b) => a - b));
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
      expect(cues.some(({ at }) => at === IMPACT)).toBe(true);
    }
    expect(ends.size).toBe(5);
  });
});

describe('the harmony', () => {
  it('stays in tune, except when a star is about to die', () => {
    for (const [mood, list] of Object.entries(chords)) {
      if (mood === 'tense') continue;
      for (const { warm, air } of list) {
        const notes = [...warm, ...air];
        // A semitone in the low notes growls. Higher up, and an octave apart, it shines.
        for (const a of notes)
          for (const b of notes)
            if (a < b && b < 60) expect(b - a, `${mood} ${a} ${b}`).not.toBe(1);
      }
    }
  });

  it('plays the same motif for the same repository, and rests without commits', () => {
    expect(motifOf('atom/atom')).toEqual(motifOf('atom/atom'));
    expect(motifOf('atom/atom')).not.toEqual(motifOf('react/react'));
    const count = (activity: number) =>
      Array.from({ length: 16 }, (_, step) =>
        noteAt('bright', motifOf('a'), step, activity),
      ).filter(Boolean).length;
    expect(count(0.9)).toBeGreaterThan(count(0.05));
    const height = (activity: number) =>
      noteAt('bright', motifOf('a'), 0, activity)?.note ?? Number.NaN;
    expect(height(1)).toBeGreaterThan(height(0.01));
    expect(chordOf('bright', -1)).toBe(chords.bright.at(-1));
  });
});

/** Writes down what the desk is asked for, instead of playing it. */
function rehearse() {
  const log: { sound: string; at: number; late: number }[] = [];
  const hushed: boolean[] = [];
  const mixer = {
    set() {},
    beat() {},
    ring: (_note: number, _level: number, _pan: number, at: number) =>
      log.push({ sound: 'note', at, late: 0 }),
    play: ({ sound }: Cue, at: number, late = 0) => log.push({ sound, at, late }),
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

  it('plays notes for new commits only', () => {
    const { log, run } = rehearse();
    const mix = { ...NOTHING, melody: 1 };
    run({ mix, commits: 5, activity: 1 }, 0, 3);
    expect(log).toHaveLength(0);
    for (let i = 0; i < 180; i++)
      run({ mix, commits: 5 + i, activity: 1 }, 3 + i / 60, 3 + i / 60 + 1e-4);
    expect(log.length).toBeGreaterThan(8);
    expect(log.length).toBeLessThan(20);
  });

  it('leaves a quiet space between two views', () => {
    const { log, run } = rehearse();
    run({ mix: driftMix(), playing: false, name: 'space' }, 0, 30);
    expect(log.length).toBeGreaterThan(3);
    expect(log.length).toBeLessThan(40);
  });
});
