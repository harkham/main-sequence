import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from './browser.ts';
import { mockGitHub } from './github.ts';

const headers = { 'access-control-allow-origin': '*' };
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page) => page.getByRole('combobox', { name: 'GitHub username or repository' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test.beforeEach(async ({ page }) => {
  await mockGitHub(page);
  await page.route('https://api.github.com/users/someone/repos?*', (route) =>
    route.fulfill({
      headers,
      json: ['something', 'other'].map((name, i) => ({
        full_name: `someone/${name}`,
        name,
        language: 'TypeScript',
        created_at: i ? '2024-06-07T01:00:00Z' : '2022-05-01T10:00:00Z',
        pushed_at: i ? null : '2025-03-04T12:00:00Z',
        stargazers_count: i,
        description: 'A test repository',
        fork: false,
        archived: false,
      })),
    }),
  );
  await page.route('**/repos/someone/something/git/trees/HEAD?*', (route) =>
    route.fulfill({
      headers,
      json: {
        truncated: false,
        tree: [
          { path: 'src', type: 'tree' },
          { path: 'src/ui', type: 'tree' },
          { path: 'src/ui/a #1.ts', type: 'blob', size: 500 },
          { path: 'src/entry.ts', type: 'blob', size: 1200 },
          ...Array.from({ length: 25 }, (_, i) => ({
            path: `item-${i}`,
            type: 'blob',
            size: 25 - i,
          })),
        ],
      },
    }),
  );
});

test('shows GitHub counting commits, then opens the star automatically', async ({ page }) => {
  await page.route(
    '**/stats/contributors',
    (route) => route.fulfill({ status: 202, headers, json: {} }),
    { times: 1 },
  );
  await page.goto('./?repo=someone/something');
  const dialog = page.getByRole('dialog', { name: 'Loading someone/something' });
  await expect(dialog).toContainText('GitHub is counting commits');
  await expect(dialog).toContainText(/Retrying in [12]s/);
  await expect(heading(page)).toHaveText('something');
  await expect(dialog).toBeHidden();
});

test('cancels the worker, keeps the query, and lets the visitor choose a different star', async ({
  page,
}) => {
  await page.route('**/stats/contributors', (route) =>
    route.fulfill({ status: 202, headers, json: {} }),
  );
  await page.goto('./');
  await field(page).fill('someone/something');
  await field(page).press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(dialog).toBeHidden();
  await expect(field(page)).toHaveValue('someone/something');
  await expect(field(page)).toBeFocused();
  await button(page, 'atom').click();
  await expect(heading(page)).toHaveText('atom');
});

test('goes from a public account to a folder and back without asking GitHub twice', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('api.github.com')) requests.push(r.url());
  });
  await page.goto('./');
  const account = field(page);
  await account.fill('https://github.com/someone');
  await account.press('Enter');
  await expect(heading(page)).toHaveText('@someone');
  await expect(page).toHaveURL(/\?profile=someone$/);
  await button(page, 'Explore galaxy').click();
  await expect(page).toHaveURL(/\?galaxy=someone$/);
  await page.locator('.destination label').filter({ hasText: 'Code map' }).click();
  await button(page, 'Open something · Code map').press('Enter');
  await expect(page.locator('.voyage')).toContainText('Code map');
  await button(page, 'Skip flight').click();
  await expect(heading(page)).toHaveText('something');
  await expect(page).toHaveURL(/\?map=someone\/something$/);
  await expect(page.locator('.details').getByText('2 files · 1.7 KB')).toBeVisible();
  await button(page, 'Next').click();
  await expect(button(page, 'Select item-24')).toBeVisible();
  await button(page, 'Previous').click();
  await button(page, 'Open folder').click();
  await expect(page).toHaveURL(/&path=src$/);
  await button(page, 'Open folder').click();
  await expect(page).toHaveURL(/&path=src%2Fui$/);
  await expect(page.getByRole('link', { name: /^GitHub/ })).toHaveAttribute(
    'href',
    'https://github.com/someone/something/blob/HEAD/src/ui/a%20%231.ts',
  );
  await page.goBack();
  await expect(page).toHaveURL(/&path=src$/);
  await button(page, 'Root').click();
  await expect(page).toHaveURL(/\?map=someone\/something$/);
  await button(page, '@someone’s galaxy').click();
  await expect(page.locator('.voyage')).toContainText('Returning to galaxy');
  await expect(page.locator('.voyage')).toBeHidden();
  await expect(heading(page)).toHaveText('@someone');
  // One listing and one tree. The film also reads the commits of each star once.
  const commits = requests.filter((url) => url.endsWith('/stats/contributors'));
  expect(new Set(commits).size).toBe(commits.length);
  expect(requests.length - commits.length).toBe(2);
  await expect(page.getByRole('radio', { name: 'Code map' })).toBeChecked();
  await expect(page.locator('.details h2')).toHaveText('something');
  await page.getByRole('searchbox').fill('SOME');
  await expect(button(page, 'Open other · Code map')).toBeHidden();
  await page.locator('.destination label').filter({ hasText: 'Commit history' }).click();
  await button(page, 'something 0 GitHub stars · Commit history').click();
  await expect(heading(page)).toHaveText('something');
  await expect(page).toHaveURL(/\?repo=someone\/something$/);
  await button(page, 'Code map').click();
  await expect(page.getByRole('navigation', { name: 'Folder path' })).toBeVisible();
});

test.describe('touch navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('opens a repository directly from its star on a phone and returns to the filter', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?galaxy=someone');
    await page.locator('.projection canvas[data-ready]').waitFor();
    expect(
      await page.locator('.sky').evaluate((el) => el.getAnimations({ subtree: true }).length),
    ).toBe(0);
    await page.getByRole('searchbox').fill('some');
    await button(page, 'Open something · Commit history').tap();
    await expect(page).toHaveURL(/\?repo=someone\/something$/);
    await expect(page.locator('.voyage')).toHaveCount(0);
    await expect(heading(page)).toHaveText('something');
    await button(page, 'Galaxy').tap();
    await expect(page.getByRole('searchbox')).toHaveValue('some');
    await expect(page.locator('.body.repo')).toHaveCount(1);
  });
});

test('shows every repository of an account, from every page of the list', async ({ page }) => {
  let requests = 0;
  await page.route('https://api.github.com/users/many/repos?*', (route) => {
    requests++;
    const page = Number(new URL(route.request().url()).searchParams.get('page'));
    return route.fulfill({
      headers: {
        ...headers,
        'access-control-expose-headers': 'link',
        ...(page < 3 ? { link: '<next>; rel="next"' } : {}),
      },
      json: Array.from({ length: 20 }, (_, i) => ({
        name: `project-${(page - 1) * 20 + i}`,
        full_name: `many/project-${(page - 1) * 20 + i}`,
        stargazers_count: page * 20 + i,
      })),
    });
  });
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('./?galaxy=many');
  await expect(page.locator('.body.repo')).toHaveCount(60);
  await expect(page.locator('.catalogue li')).toHaveCount(60);
  await expect(page.locator('.body.repo span')).toHaveCount(12);
  await expect(button(page, 'Next')).toHaveCount(0);
  await expect(button(page, 'Load more repositories')).toHaveCount(0);
  // A small star shows its name when it is pointed at, and the list follows.
  await page.setViewportSize({ width: 1200, height: 720 });
  await button(page, 'Open project-0 · Commit history').hover();
  await expect(page.locator('.body.repo span')).toHaveCount(13);
  await expect(page.locator('.details h2')).toHaveText('project-0');
  expect(await page.locator('.catalogue ul').evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
  expect(requests).toBe(3);
});

test('previews the hovered project and opens the star from its label', async ({ page }) => {
  await page.goto('./?galaxy=someone');
  const star = button(page, 'Open something · Commit history');
  const requests: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('/something/stats/contributors')) requests.push(req.url());
  });
  await star.hover();
  await expect(page.locator('.details h2')).toHaveText('something');
  await expect(page).toHaveURL(/\?galaxy=someone$/);
  await star.getByText('something').click();
  await expect(page).toHaveURL(/\?repo=someone\/something$/);
  await expect(page.locator('.voyage canvas')).toBeVisible();
  await expect(page.locator('.timeline [role=slider]')).toHaveAttribute('aria-valuenow', '0');
  await expect(page.locator('.voyage')).toBeHidden();
  expect(requests).toHaveLength(1);
  await page.goBack();
  await expect(page.locator('.voyage')).toContainText('Returning to galaxy');
  await button(page, 'Skip flight').click();
  await expect(page.locator('.details h2')).toHaveText('something');
});

test('keeps cancellation and the countdown available in flight and after skipping', async ({
  page,
}) => {
  await page.route('**/stats/contributors', (route) =>
    route.fulfill({ status: 202, headers, json: {} }),
  );
  await page.goto('./?galaxy=someone');
  const star = button(page, 'Open something · Commit history');
  await star.click();
  await expect(page.locator('.voyage')).toContainText('GitHub is counting commits');
  await button(page, 'Cancel').click();
  await expect(page.locator('.voyage')).toHaveCount(0);
  await expect(page).toHaveURL(/\?galaxy=someone$/);
  await star.click();
  await button(page, 'Skip flight').click();
  await expect(page.getByRole('dialog', { name: 'Loading someone/something' })).toContainText(
    'Retrying in',
  );
  await page.keyboard.press('Escape');
  await expect(star).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const query of ['map=someone/something', 'galaxy=someone']) {
  test(`keeps ${query} accessible on small screens`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 680 });
    await page.goto(`./?${query}`);
    await page.locator('.body').first().waitFor();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(320);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test('plays a username, preloads the first project once and flies into it from the film', async ({
  page,
}) => {
  const stats: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('/stats/contributors')) stats.push(req.url());
  });
  await page.goto('./');
  await expect(button(page, 'Galaxy')).toHaveCount(0);
  await field(page).fill('someone');
  await field(page).press('Enter');
  await expect(page).toHaveURL(/\?profile=someone$/);
  await expect(button(page, 'Pause')).toBeVisible();
  // The camera crosses the galaxy before it reaches the first star.
  await expect(page.locator('.milestone')).toContainText('something', { timeout: 15_000 });
  await button(page, 'Pause').click();
  await expect(page.locator('.milestone')).toContainText('1 May 2022');
  await expect.poll(() => stats.some((s) => s.includes('/something/'))).toBe(true);
  await page.locator('.milestone button').click();
  await expect(page.locator('.voyage')).toBeVisible();
  await expect(page).toHaveURL(/\?repo=someone\/something$/);
  expect(stats.filter((s) => s.includes('/something/'))).toHaveLength(1);
});

test('automatically detects @handles, fetches every page and can replay or switch to a repo', async ({
  page,
}) => {
  await page.route('https://api.github.com/users/demo/repos?*', (route) => {
    const first = new URL(route.request().url()).searchParams.get('page') === '1';
    const name = first ? 'newest' : 'oldest';
    return route.fulfill({
      headers: {
        ...headers,
        'access-control-expose-headers': 'link, x-ratelimit-remaining',
        'x-ratelimit-remaining': '9',
        ...(first ? { link: '<page2>; rel="next"' } : {}),
      },
      json: [
        {
          full_name: `demo/${name}`,
          name,
          language: first ? 'Rust' : 'TypeScript',
          stargazers_count: 2,
          created_at: first ? '2025-12-31' : '2010-02-01',
          pushed_at: null,
        },
      ],
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?repo=atom/atom');
  await expect(heading(page)).toHaveText('atom');
  await field(page).fill('@demo');
  await field(page).press('Enter');
  await expect(page).toHaveURL(/\?profile=demo$/);
  await expect(page.locator('.recap-numbers p')).toHaveText([
    '2 public repositories',
    '4 GitHub stars',
  ]);
  await expect(page.locator('.recap-numbers p').last().locator('svg')).toBeVisible();
  await button(page, 'Replay').click();
  await expect(page.locator('.milestone')).toContainText('oldest', { timeout: 15_000 });
  const timeline = page.getByRole('slider', { name: 'Account timeline' });
  await timeline.press('End');
  await expect(button(page, 'Replay')).toBeVisible();
  await field(page).fill('someone/something');
  await field(page).press('Enter');
  await expect(page).toHaveURL(/\?repo=someone\/something$/);
});

test('the account finale fits a phone and works with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?profile=someone');
  await expect(button(page, 'Replay')).toBeVisible();
  await expect(page.locator('.story-star')).toHaveCount(2);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBe(320);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('plays the recorded account and flies into Main Sequence with no API calls', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route('https://api.github.com/**', (r) => {
    calls.push(r.request().url());
    return r.abort();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?profile=harkham&demo');
  await expect(page.locator('.recap-numbers p')).toHaveText([
    '9 public repositories',
    '6 GitHub stars',
  ]);
  await expect(page.locator('.recap-numbers p').last().locator('svg')).toBeVisible();
  await button(page, 'Explore galaxy').click();
  await expect(page).toHaveURL(/galaxy=harkham&demo$/);
  await button(page, 'Open main-sequence · Commit history').click();
  await expect(page).toHaveURL(/repo=harkham\/main-sequence&demo$/);
  await page.reload();
  await expect(heading(page)).toHaveText('main-sequence');
  await button(page, 'Galaxy').click();
  await expect(page).toHaveURL(/galaxy=harkham&demo$/);
  expect(calls).toEqual([]);
});

test('remembers a spent quota from the worker and falls back to the demo across reloads', async ({
  page,
}) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('api.github.com')) calls.push(r.url());
  });
  await page.route('https://api.github.com/users/**', (r) => r.abort());
  await page.goto('./?repo=someone/limited');
  await expect(page.getByRole('status')).toContainText('Try again in 10 min');
  await page.goto('./?profile=harkham');
  await expect(page).toHaveURL(/profile=harkham&demo$/);
  await expect(heading(page)).toHaveText('@harkham');
  await field(page).fill('someone/something');
  await field(page).press('Enter');
  await expect(page.getByRole('status')).toContainText('Try again in 10 min');
  await field(page).fill('atom/atom');
  await field(page).press('Enter');
  await expect(heading(page)).toHaveText('atom');
  expect(calls).toHaveLength(1);
});

test('reuses the account listing across reloads and when opening a repository', async ({
  page,
}) => {
  const calls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('api.github.com')) calls.push(new URL(r.url()).pathname);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?galaxy=someone');
  await expect(heading(page)).toHaveText('@someone');
  await page.reload();
  await button(page, 'Open something · Commit history').click();
  await expect(page).toHaveURL(/repo=someone\/something$/);
  expect(calls).not.toContain('/repos/someone/something');
  expect(calls.filter((s) => s === '/users/someone/repos')).toHaveLength(1);
  expect(calls).toHaveLength(5);
});
