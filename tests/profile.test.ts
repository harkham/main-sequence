import { afterEach, describe, expect, it, vi } from 'vitest';
import { profileStory } from '../src/core/profile.ts';
import type { Project } from '../src/github/explore.ts';
import { Preloader } from '../src/github/preload.ts';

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
  it('uses chronological creation and later push dates without double-counting stars', () => {
    const story = profileStory([
      project('b', 90000000, 90000001),
      project('a', 1000, 190000000),
      project('c', null, null),
    ]);
    expect(story.events.map((e) => [e.project.name, e.kind, e.count])).toEqual([
      ['a', 'birth', 1],
      ['b', 'birth', 2],
      ['a', 'push', 2],
      ['c', 'birth', 3],
    ]);
    expect(story.stars).toBe(9);
    expect(story.languages.get('Rust')).toBe(3);
  });
  it('keeps large accounts legible while retaining every project', () => {
    const story = profileStory(
      Array.from({ length: 1400 }, (_, i) => project(String(i), 100 * i, null)),
    );
    expect(story.births).toHaveLength(1400);
    expect(story.duration).toBeLessThan(70);
    expect(story.highlights.length).toBeLessThan(70);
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
    expect(first.allowPreview('a', true)).toBe(true);
    expect(second.allowPreview('a', true)).toBe(false);
    expect(second.allowPreview('b', true)).toBe(true);
    expect(first.allowPreview('c', true)).toBe(false);
    expect(first.allowPreview('c', false)).toBe(true);
    expect(second.allowPreview('d', false)).toBe(true);
    expect(first.allowPreview('e', false)).toBe(false);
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
