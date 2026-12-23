import { describe, expect, it, vi } from 'vitest';
import { WEEK } from '../src/core/types.ts';
import { aggregate, type ContributorStats, type RawRepo } from '../src/github/aggregate.ts';
import { fetchRepo, ObservationError, parseRepo } from '../src/github/client.ts';

describe('parseRepo', () => {
  it.each([
    ['facebook/react', 'facebook/react'],
    ['  facebook/react  ', 'facebook/react'],
    ['https://github.com/facebook/react', 'facebook/react'],
    ['github.com/facebook/react/tree/main/packages', 'facebook/react'],
    ['https://www.github.com/vercel/next.js?tab=readme#top', 'vercel/next.js'],
    ['git@github.com:torvalds/linux.git', 'torvalds/linux'],
    ['a_b/c_d', 'a_b/c_d'],
  ])('reads %s', (input, repo) => {
    expect(parseRepo(input)).toBe(repo);
  });

  it.each(['', 'react', 'https://gitlab.com/a/b', 'a/..', '-a/b', 'a b/c', 'a/<script>'])(
    'refuses "%s"',
    (input) => {
      expect(parseRepo(input)).toBeNull();
    },
  );
});

const NOW = Math.floor(Date.UTC(2024, 0, 7) / 1000);
const FIRST = NOW - 300 * WEEK;
const week = (index: number, c: number, a = 0, d = 0) => ({ w: FIRST + index * WEEK, c, a, d });
const person = (login: string | null, ...list: ReturnType<typeof week>[]): ContributorStats => ({
  author: login === null ? null : { login },
  total: list.reduce((sum, w) => sum + w.c, 0),
  weeks: list,
});
const raw = (stats: ContributorStats[], changes: Partial<RawRepo> = {}): RawRepo => ({
  repo: {
    full_name: 'someone/something',
    description: null,
    archived: false,
    stargazers_count: 3,
    language: 'Rust',
  },
  languages: { Rust: 900, Shell: 100 },
  releases: [],
  totalCommits: null,
  stats,
  ...changes,
});

describe('aggregate', () => {
  it('folds contributors into weeks', () => {
    const h = aggregate(
      raw([person('ada', week(0, 2, 10, 1), week(3, 1, 5, 5)), person('bob', week(3, 4, 20, 2))]),
      NOW,
    );
    expect(h.commits).toEqual([2, 0, 0, 5]);
    expect(h.additions).toEqual([10, 0, 0, 25]);
    expect(h.deletions).toEqual([1, 0, 0, 7]);
    expect(h.authors).toEqual([1, 0, 0, 2]);
    expect(h).toMatchObject({ startWeek: FIRST, totalCommits: 7, hasLineStats: true });
    expect(h.languages).toEqual([
      ['Rust', 0.9],
      ['Shell', 0.1],
    ]);
  });

  it('ignores commits from a computer whose clock was wrong', () => {
    const early = week(-1500, 1);
    const future = { w: NOW + 10 * WEEK, c: 1, a: 0, d: 0 };
    const h = aggregate(raw([person('ada', early, week(0, 3000), week(1, 5), future)]), NOW);
    expect(h.startWeek).toBe(FIRST);
    expect(h.commits).toEqual([3000, 5]);
  });

  it('keeps an early start when it is not an accident', () => {
    const h = aggregate(raw([person('ada', week(-200, 40), week(0, 60))]), NOW);
    expect(h.startWeek).toBe(FIRST - 200 * WEEK);
  });

  it('gives planets to people, in order of arrival', () => {
    const h = aggregate(
      raw([
        person('late', week(20, 50)),
        person('dependabot[bot]', week(0, 900)),
        person('founder', week(0, 9), week(5, 1)),
        person(null, week(1, 4)),
      ]),
      NOW,
    );
    expect(h.contributors).toEqual([
      { login: 'founder', commits: 10, firstWeek: 0, lastWeek: 5 },
      { login: 'late', commits: 50, firstWeek: 20, lastWeek: 20 },
    ]);
  });

  it('dates releases, and leaves drafts out', () => {
    const release = (tag_name: string, seconds: number | null, draft = false) => ({
      tag_name,
      draft,
      published_at: seconds === null ? null : new Date(seconds * 1000).toISOString(),
    });
    const releases = [
      release('v1.0.0', FIRST + 2.5 * WEEK),
      release('v2.0.0', null),
      release('v3.0.0', FIRST + WEEK, true),
    ];
    const h = aggregate(raw([person('ada', week(0, 1))], { releases }), NOW);
    expect(h.releases).toEqual([{ tag: 'v1.0.0', week: 2 }]);
  });

  it('refuses a repository without commits', () => {
    expect(() => aggregate(raw([]), NOW)).toThrow(/no commits/);
  });
});

type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };

/** A GitHub that answers each path with the next item of its list. */
function github(answers: Record<string, Answer[]>) {
  const calls: string[] = [];
  const fake = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace('https://api.github.com/repos/someone/something', '');
    calls.push(path);
    const list = answers[path] ?? [{ status: 500 }];
    const { status = 200, body = {}, headers } = (list.length > 1 ? list.shift() : list[0]) ?? {};
    const empty = status === 204;
    return new Response(empty ? null : JSON.stringify(body), {
      status,
      ...(headers && { headers }),
    });
  });
  return { fetch: fake as unknown as typeof fetch, calls };
}

const complete = (): Record<string, Answer[]> => ({
  '': [{ body: raw([]).repo }],
  '/languages': [{ body: { Rust: 1 } }],
  '/releases?per_page=100': [{ body: [] }],
  '/commits?per_page=1': [
    {
      body: [{}],
      headers: {
        link: '<https://api.github.com/x?per_page=1&page=2>; rel="next", <https://api.github.com/x?per_page=1&page=2270>; rel="last"',
      },
    },
  ],
  '/stats/contributors': [{ body: [person('ada', week(0, 1))] }],
});

describe('fetchRepo', () => {
  const sleep = async () => {};
  const failure = (answers: Record<string, Answer[]>) =>
    fetchRepo('someone/something', { ...github(answers), sleep }).then(
      () => {
        throw new Error('It should have failed');
      },
      (error: unknown) => error as ObservationError,
    );

  it('reads everything in five requests', async () => {
    const fake = github(complete());
    const result = await fetchRepo('someone/something', { ...fake, sleep });
    expect(result.totalCommits).toBe(2270);
    expect(result.stats).toHaveLength(1);
    expect(fake.calls).toHaveLength(5);
  });

  it('switches to the new name of a repository that has moved', async () => {
    const fake = github(complete());
    // GitHub follows the old name, and answers with the new one.
    const redirect = ((url: string) =>
      fake.fetch(url.replace('/repos/old/name', '/repos/someone/something'))) as typeof fetch;
    const asked: string[] = [];
    await fetchRepo('old/name', {
      sleep,
      fetch: ((url: string) => {
        asked.push(url);
        return redirect(url);
      }) as typeof fetch,
    });
    expect(asked.filter((url) => url.includes('old/name'))).toHaveLength(1);
    expect(asked.filter((url) => url.includes('someone/something'))).toHaveLength(4);
  });

  it('waits while GitHub counts commits', async () => {
    const answers = complete();
    answers['/stats/contributors']?.unshift({ status: 202 }, { status: 202 });
    const onPreparing = vi.fn();
    const result = await fetchRepo('someone/something', {
      ...github(answers),
      sleep,
      onPreparing,
    });
    expect(result.stats).toHaveLength(1);
    expect(onPreparing).toHaveBeenCalledTimes(2);
  });

  it('gives up when GitHub counts for too long', async () => {
    const answers = { ...complete(), '/stats/contributors': [{ status: 202 }] };
    expect(await failure(answers)).toMatchObject({ kind: 'preparing' });
  });

  it('stops at the first request if the repository does not exist', async () => {
    const fake = github({ '': [{ status: 404 }] });
    await expect(fetchRepo('someone/something', { ...fake, sleep })).rejects.toMatchObject({
      kind: 'missing',
      message: expect.stringContaining('someone/something'),
    });
    expect(fake.calls).toEqual(['']);
  });

  it('says when the quota comes back', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 25 * 60);
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset };
    const error = await failure({ '': [{ status: 403, headers }] });
    expect(error.kind).toBe('limited');
    expect(error.message).toContain('in 25 min');
  });

  it('does not blame the quota for another refusal', async () => {
    const answers = { ...complete(), '/stats/contributors': [{ status: 403 }] };
    expect(await failure(answers)).toMatchObject({ kind: 'network' });
  });

  it('explains an empty repository', async () => {
    const answers = {
      ...complete(),
      '/commits?per_page=1': [{ status: 409 }],
      '/stats/contributors': [{ status: 204 }],
    };
    expect(await failure(answers)).toMatchObject({ kind: 'empty' });
  });

  it('explains a broken connection', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await expect(fetchRepo('a/b', { fetch: offline, sleep })).rejects.toBeInstanceOf(
      ObservationError,
    );
  });
});
