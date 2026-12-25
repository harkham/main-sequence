import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLife, SPARK } from '../src/core/life.ts';
import {
  byImportance,
  dateAt,
  GATHERED,
  MOST_SCENES,
  profileStory,
  sceneAt,
  TITLE,
} from '../src/core/profile.ts';
import { replayAt, replayLight, replayTiming } from '../src/core/replay.ts';
import { settledAfter } from '../src/core/stargazers.ts';
import { WEEK } from '../src/core/types.ts';
import { demoStar } from '../src/github/demo.ts';
import type { Project } from '../src/github/explore.ts';
import { Preloader } from '../src/github/preload.ts';
import { replayFeast, swallowedPlanets } from '../src/render/plunge.ts';
import { impacts } from '../src/render/streams.ts';
import { history, recorded } from './histories.ts';

const project = (name: string, createdAt: number | null, pushedAt: number | null): Project => ({
  kind: 'repo',
  name,
  repo: `test/${name}`,
  createdAt,
  pushedAt,
  archived: false,
  fork: false,
  language: 'Rust',
  description: null,
  stars: 3,
});

describe('account film', () => {
  it('lights up repositories in order of creation, undated ones last', () => {
    const story = profileStory([
      project('b', 90000000, 90000001),
      project('a', 1000, 190000000),
      project('c', null, null),
    ]);
    expect(story.births.map((e) => [e.project.name, e.count])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
    expect(story.stars).toBe(9);
    expect(story.languages.get('Rust')).toBe(3);
  });

  it('keeps large accounts short while lighting every project', () => {
    const projects = Array.from({ length: 1400 }, (_, i) => project(String(i), 1e5 * i, null));
    projects.push({ ...project('famous', 5e6 + 1, null), stars: 90_000 });
    const story = profileStory(projects);
    const times = story.births.map(({ time }) => time);
    expect(story.births).toHaveLength(1401);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(0);
    expect(story.duration).toBeLessThan(120);
    expect(story.scenes).toHaveLength(MOST_SCENES);
    const visited = story.scenes.map((scene) => scene.project.name);
    expect(visited).toContain('famous');
  });

  it('visits the ten largest repositories, and lights the others before, between and after', () => {
    const projects = Array.from({ length: 60 }, (_, i) => ({
      ...project(String(i), 1e9 * i, null),
      stars: i >= 20 && i < 30 ? 5 + i : i % 3,
    }));
    const story = profileStory(projects);
    expect(story.scenes.map((scene) => scene.project.name)).toEqual(
      Array.from({ length: 10 }, (_, i) => String(20 + i)),
    );
    const times = story.births.map(({ time }) => time);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(TITLE);
    expect(times[19]).toBeLessThan(story.scenes[0]?.time ?? 0);
    expect(times.at(-1)).toBeLessThan(story.finale + GATHERED);
    expect(dateAt(story, 0)).toBe(0);
    expect(dateAt(story, story.duration)).toBeCloseTo(59e9);
  });

  it('prefers own work to forks, and long work to short, between equal numbers of stars', () => {
    const day = project('day', 0, 1e8);
    const year = project('year', 0, 3e10);
    const fork = { ...project('fork', 0, 9e10), fork: true };
    const loved = { ...fork, name: 'loved', stars: 4 };
    expect([fork, day, year, loved].sort(byImportance).map(({ name }) => name)).toEqual([
      'loved',
      'year',
      'day',
      'fork',
    ]);
  });

  it('names a star only while the camera is there, and counts dates in between', () => {
    const story = profileStory([project('a', 0, null), project('b', 1e10, null)]);
    const [a, b] = story.scenes;
    if (!a || !b) throw new Error('Two scenes expected');
    const between = (a.leave + b.arrive) / 2;
    expect(sceneAt(story, a.time + 1)?.project.name).toBe('a');
    expect(sceneAt(story, between)).toBeNull();
    expect(dateAt(story, between)).toBeCloseTo(5e9, -8);
  });
});

describe('a life replayed in one visit', () => {
  const [scene] = profileStory([project('a', 0, null)]).scenes;
  if (!scene) throw new Error('One scene expected');

  it('fits incoming trails to the counter, including the first and current weeks', () => {
    for (const life of [
      buildLife(history([10, 0, 3], { archived: true })),
      buildLife(history([10, 0, 3, ...Array(32).fill(0)])),
      buildLife(history([10, 0, 3], { fetchedAt: history([0, 0]).fetchedAt })),
    ]) {
      const timing = replayTiming(scene, life);
      const queue = impacts(life, timing.atWeek);
      expect(queue).toHaveLength(13);
      for (const { at } of queue) {
        const week = timing.weekAt(at);
        expect([0, 2]).toContain(Math.floor(week));
        const count = replayAt(scene, life, scene.time + at).commits;
        expect(count).toBe(Math.round(week < 1 ? week * 10 : 10 + (week - 2) * 3));
      }
      expect(timing.weekAt(timing.atWeek(2.5))).toBeCloseTo(2.5);
      expect(queue.at(-1)?.at).toBeLessThan(timing.burnEnd);
    }
  });

  it('restores swallowed planets when the film runs back through a massive repository', () => {
    const linux = recorded.find((item) => item.repo === 'torvalds/linux');
    if (!linux) throw new Error('Linux is not recorded');
    const life = buildLife(linux);
    const lost = (time: number) => {
      const state = replayAt(scene, life, time);
      return swallowedPlanets(life, state, replayFeast(life, state));
    };
    // Half-way through the commits, which wait for the GitHub stars.
    const half = scene.time + settledAfter(scene.project.stars) + 2.7;
    const middle = lost(half);
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(linux.contributors.length);
    expect(lost(scene.leave)).toBe(linux.contributors.length);
    expect(lost(half)).toBe(middle);
    expect(lost(scene.time)).toBe(0);
  });

  it('leaves a small project in the dust, or lights it at its fifth commit', () => {
    const cloud = buildLife(demoStar);
    const late = buildLife({
      ...demoStar,
      commits: [3, 0, 3, 9],
      totalCommits: 15,
      fetchedAt: demoStar.startWeek + 5 * WEEK,
    });
    const light = replayLight(scene, late);
    if (!light) throw new Error('It must light up');
    let formation = 0;
    for (let time = scene.time - 1.5; time < scene.leave; time += 1 / 60) {
      expect(replayAt(scene, cloud, time)).toMatchObject({ phase: 'nebula', ignition: 0 });
      const state = replayAt(scene, late, time);
      expect(state.ignition > 0).toBe(state.formation > SPARK);
      if (state.commits < 5) expect(state.ignition).toBe(0);
      expect(state.formation).toBeGreaterThanOrEqual(formation);
      expect(state.formation - formation).toBeLessThan(0.12);
      formation = state.formation;
    }
    expect(replayAt(scene, cloud, scene.leave).commits).toBe(4);
    expect(replayAt(scene, late, scene.time + light.lit)).toMatchObject({ ignition: 1 });
  });

  it('goes from the cloud to the end, counting every commit on the way', () => {
    const young = {
      ...demoStar,
      commits: [60, 0, 80],
      additions: [],
      deletions: [],
      totalCommits: 140,
    };
    for (const history of [
      { ...young, fetchedAt: young.startWeek + 26 * WEEK },
      { ...young, archived: true, fetchedAt: young.startWeek + 60 * WEEK },
      // Commits this very week.
      { ...young, fetchedAt: young.startWeek + 2.5 * WEEK },
    ]) {
      const life = buildLife(history);
      expect(replayAt(scene, life, 0).ignition).toBe(0);
      const last = replayAt(scene, life, scene.leave);
      expect(last.time).toBeCloseTo(life.duration);
      let previous = replayAt(scene, life, 0);
      let largest = 0;
      for (let time = 0; time < scene.leave; time += 1 / 60) {
        const state = replayAt(scene, life, time);
        expect(state.time).toBeGreaterThanOrEqual(previous.time);
        expect(state.commits).toBeGreaterThanOrEqual(previous.commits);
        largest = Math.max(largest, state.commits - previous.commits);
        previous = state;
      }
      expect(last.commits).toBe(140);
      // No week lands in one go.
      expect(largest).toBeLessThan(6);
    }
  });
});

describe('anticipating statistics', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('shares an in-flight reply and never polls a 202 in the background', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json([1]))
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetch);
    const loader = new Preloader();
    const preparing = loader.prepare('a/repo');
    const result = await loader.take('A/Repo', new AbortController().signal);
    await preparing;
    expect(await result?.text()).toBe('[1]');
    await loader.prepare('b/repo');
    await loader.prepare('b/repo');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('asks again once for a film, and keeps the reply for whoever opens the star', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(Response.json([2]));
    vi.stubGlobal('fetch', fetch);
    const loader = new Preloader();
    expect(await loader.peek('a/repo')).toEqual({ stats: null, counting: true });
    expect(await (await loader.peek('a/repo')).stats?.text()).toBe('[2]');
    expect(await (await loader.peek('a/repo')).stats?.text()).toBe('[2]');
    const taken = await loader.take('a/repo', new AbortController().signal);
    expect(await taken?.text()).toBe('[2]');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('keeps a reserve when GitHub is close to its limit', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const loader = new Preloader();
    loader.quota(new Headers({ 'x-ratelimit-remaining': '12' }));
    await loader.prepare('a/repo');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('preview budget', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it('shares the rolling allowance with another tab and leaves space for intentional previews', () => {
    vi.useFakeTimers();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const first = new Preloader().budget;
    const second = new Preloader().budget;
    // Two tabs share twenty automatic previews, at most two for one repository.
    expect(first.allowPreview('a', true)).toBe(true);
    expect(second.allowPreview('a', true)).toBe(true);
    expect(first.allowPreview('a', true)).toBe(false);
    for (let i = 0; i < 18; i++)
      expect((i % 2 ? first : second).allowPreview(`${i}`, true)).toBe(true);
    expect(first.allowPreview('b', true)).toBe(false);
    for (const repo of ['c', 'd', 'e', 'f']) expect(second.allowPreview(repo, false)).toBe(true);
    expect(first.allowPreview('g', false)).toBe(false);
    vi.advanceTimersByTime(3600000);
    expect(second.allowPreview('a', true)).toBe(true);
  });
  it('resumes only after the reported reset and respects retry-after', () => {
    vi.useFakeTimers();
    const loader = new Preloader();
    const reset = Math.ceil(Date.now() / 1000) + 300;
    loader.quota(new Headers({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }));
    expect(() => loader.budget.check()).toThrow('GitHub');
    vi.setSystemTime(reset * 1000);
    expect(() => loader.budget.check()).not.toThrow();
    loader.quota(new Headers({ 'retry-after': '90' }));
    expect(loader.budget.allowPreview('a', true)).toBe(false);
    vi.advanceTimersByTime(90000);
    expect(loader.budget.allowPreview('a', true)).toBe(true);
  });
});
