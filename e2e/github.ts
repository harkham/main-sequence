import type { Page } from '@playwright/test';

const WEEK = 604_800;

/** Replaces the GitHub API with a small, busy repository. */
export async function mockGitHub(page: Page) {
  const now = Math.floor(Date.now() / 1000 / WEEK) * WEEK;
  const weeks = Array.from({ length: 120 }, (_, i) => ({
    w: now - (120 - i) * WEEK,
    a: 100,
    d: 10,
    c: 4,
  }));
  const answers: Record<string, unknown> = {
    '': {
      full_name: 'someone/something',
      description: 'A test',
      archived: false,
      stargazers_count: 12,
      language: 'TypeScript',
    },
    '/languages': { TypeScript: 100 },
    '/releases': [],
    '/commits': [{}],
    '/stats/contributors': [{ total: 480, author: { login: 'ada' }, weeks }],
  };
  await page.route('https://api.github.com/search/**', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const some = searchParams.get('q')?.startsWith('some');
    const items = !some
      ? []
      : pathname.endsWith('users')
        ? [{ login: 'someone' }]
        : [{ full_name: 'someone/something', stargazers_count: 1200 }];
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { items } });
  });
  await page.route('https://api.github.com/repos/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const [, repo = '', path = ''] = /^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(pathname) ?? [];
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'x-ratelimit-remaining, x-ratelimit-reset, link',
    };
    if (repo === 'someone/limited') {
      const reset = String(Math.floor(Date.now() / 1000) + 600);
      await route.fulfill({
        status: 403,
        headers: { ...headers, 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset },
        json: {},
      });
    } else if (repo === 'someone/something' && path in answers) {
      await route.fulfill({ headers, json: answers[path] });
    } else {
      await route.fulfill({ status: 404, headers, json: {} });
    }
  });
}
