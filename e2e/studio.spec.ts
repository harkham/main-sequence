import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { planetOf } from '../src/core/planet.ts';
import { mockGitHub } from './github.ts';

const press = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
test.beforeEach(async ({ page }) => {
  await mockGitHub(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?repo=react/react');
});
test('compares recorded histories, scrubs both, collides and restores', async ({ page }) => {
  await press(page, 'Compare');
  const pair = page.locator('.pair-data');
  await expect(pair).toContainText('torvalds/linux');
  await expect(pair.locator('.commit-count')).toHaveText(['21,884 commits', '1,528,142 commits']);
  await press(page, 'Collide');
  await expect(page.locator('.binary')).toContainText('Tidal disruption');
  await press(page, 'Reset orbits');
  await page.getByLabel('Shared lifetime').press('Home');
  await expect(pair).not.toContainText('Black hole');
  await page.getByLabel('Second repository').fill('bad input');
  await page.getByLabel('Second repository').press('Enter');
  await expect(page.getByRole('alert')).toContainText('No repository found for “bad input”');
  await page.getByLabel('Second repository').fill('atom/atom');
  await page.getByLabel('Second repository').press('Enter');
  await expect(pair).toContainText('Pulsar');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'react' })).toBeVisible();
});
test('keeps the repository typed while the first pair loads, and plays that one', async ({
  page,
}) => {
  let answer = () => {};
  const ready = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route('**/stars/torvalds__linux.json', async (route) => {
    await ready;
    await route.continue();
  });
  await press(page, 'Compare');
  const second = page.getByLabel('Second repository');
  await second.fill('sveltejs/svelte');
  answer();
  await expect(page.locator('.pair-data')).toContainText('torvalds/linux');
  await expect(second).toHaveValue('sveltejs/svelte');
  await press(page, 'Collide');
  await expect(page.locator('.encounter-title')).toContainText('react/react × sveltejs/svelte');
  await press(page, 'Reset orbits');
  await expect(page.locator('.pair-data')).toContainText('sveltejs/svelte');
});
test('the future is reversible and never replaces the repository', async ({ page }) => {
  await press(page, 'Future');
  await expect(page.locator('.side h2')).toHaveText('Black hole');
  await page.getByLabel('Commits per day').press('Home');
  await expect(page.locator('.side h2')).toHaveText('Pulsar');
  await press(page, 'Close');
  await expect(page.locator('.panel .commit-count')).toContainText('21,884 commits');
  await expect(page).toHaveURL(/repo=react\/react$/);
});
test('the studio works on a phone and exports a card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await press(page, 'Compare');
  await press(page, 'Planets');
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);
  await press(page, 'Share');
  const card = page.getByRole('img', { name: /^react\/react: .+ First light in/ });
  await expect(card).toBeVisible();
  const shape = await card.boundingBox();
  expect((shape?.width ?? 0) / (shape?.height ?? 1)).toBeCloseTo(0.8, 2);
  expect(shape?.width).toBeLessThanOrEqual(360);
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);
  const download = page.waitForEvent('download');
  await press(page, 'Download card');
  const file = await download;
  expect(file.suggestedFilename()).toBe('react__react.png');
  // The header of a PNG holds its size.
  const png = await readFile(await file.path());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
});

test('goes from planet to planet with the buttons, the keyboard and a drag', async ({ page }) => {
  await press(page, 'Planets');
  const dots = page.locator('.worlds .pick');
  await expect(dots).toHaveCount(9);
  const logins = await dots.evaluateAll((all) => all.map((dot) => dot.getAttribute('title')));
  /** The name in sight, beside the only link that can be reached. */
  const showing = async (index: number) => {
    const login = logins.at(index) ?? '';
    await expect(dots.nth(index)).toHaveAttribute('aria-current', 'true');
    const world = page.locator('.worlds li:not([inert])');
    await expect(world.getByRole('heading')).toHaveText(login);
    await expect(world.locator('.kind')).toHaveText(planetOf(login).name);
    await expect(world.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
      'href',
      `https://github.com/${login}`,
    );
  };
  await showing(0);
  await press(page, 'Next planet');
  await showing(1);
  await page.keyboard.press('ArrowRight');
  await showing(2);
  await page.keyboard.press('End');
  await showing(-1);
  await page.setViewportSize({ width: 900, height: 600 });
  await showing(-1);
  await dots.nth(3).click();
  await showing(3);
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 8 });
  await page.mouse.up();
  await showing(2);
  // The neighbour on the right is a target too.
  await page.mouse.click(890, 270);
  await showing(3);
});

test('the tools and the state of the star are in the scene, clear of the text', async ({
  page,
}) => {
  const box = async (selector: string) => {
    const found = await page.locator(selector).boundingBox();
    if (!found) throw new Error(`No ${selector}`);
    return { ...found, right: found.x + found.width, bottom: found.y + found.height };
  };
  for (const [width, height] of [
    [1000, 700],
    [1280, 720],
    [1920, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    const [modes, caption] = [await box('.modes'), await box('.caption')];
    for (const { x, width: wide } of [modes, caption])
      expect(Math.abs(x + wide / 2 - 0.67 * width)).toBeLessThan(2);
    expect(modes.right).toBeLessThanOrEqual(width);
    expect(modes.bottom).toBeLessThan(0.27 * height);
    // Clear of the names that open above the timeline too.
    expect(caption.bottom).toBeLessThanOrEqual((await box('.events button:first-child span')).y);
    expect(caption.x).toBeGreaterThan((await box('.readings')).right);
  }
  // A phone shows them all on one line.
  await page.setViewportSize({ width: 360, height: 740 });
  expect((await box('.modes')).height).toBeLessThan(90);
  expect((await box('.modes button:last-child')).right).toBeLessThanOrEqual(360);
  await press(page, 'Share');
  await expect(page.locator('.poster img')).toBeVisible();
});

test('the large repository title leaves Compare clickable after resizing', async ({ page }) => {
  await press(page, 'Compare');
  await press(page, 'Planets');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 360, height: 740 });
  const compare = page.getByRole('button', { name: 'Compare', exact: true });
  await expect
    .poll(() =>
      compare.evaluate((button) => {
        const box = button.getBoundingClientRect();
        return button.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      }),
    )
    .toBe(true);
  await compare.click();
  await expect(page.locator('.pair-data')).toContainText('torvalds/linux');
});

test('changes both stars from their suggestions, and keeps the star behind', async ({ page }) => {
  await press(page, 'Compare');
  const pair = page.locator('.pair-data');
  await expect(pair).toContainText('react/react');
  const first = page.getByLabel('First repository');
  const options = page.getByRole('option');
  await first.click();
  // Not the star it already faces.
  await expect(options.filter({ hasText: 'torvalds/linux' })).toHaveCount(0);
  await first.pressSequentially('left pa');
  await expect(options).toHaveText([/left-pad\/left-pad/]);
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);
  await first.press('ArrowDown');
  await first.press('Enter');
  await expect(pair).toContainText('left-pad/left-pad');
  await expect(pair).not.toContainText('react/react');

  const second = page.getByLabel('Second repository');
  await second.click();
  await second.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(page.locator('.studio')).toBeVisible();
  // GitHub finds what is not recorded.
  await second.pressSequentially('some');
  await options.filter({ hasText: 'someone/something' }).click();
  await expect(pair).toContainText('480 commits');
  await expect(second).toHaveValue('someone/something');
  await second.fill('left-pad/left-pad');
  await second.press('Enter');
  await expect(page.getByRole('alert')).toContainText('two different repositories');
  await press(page, 'Close');
  await expect(page.getByRole('heading', { name: 'react' })).toBeVisible();
  await expect(page).toHaveURL(/repo=react\/react$/);
});

test('the home page collides any two stars without reading them from GitHub', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (req) => {
    // Suggestions may be searched: they have a quota of their own.
    if (req.url().includes('api.github.com/repos')) requests.push(req.url());
  });
  await press(page, 'Main Sequence, home');
  await expect(page.getByText('Galaxy demo')).toHaveCount(0);
  await expect(page.getByLabel('First repository')).toHaveValue('react/react');
  // A part of a name is enough, even without choosing in the list.
  await page.getByLabel('Second repository').fill('svel');
  await press(page, 'Collide');
  await expect(page.locator('.encounter')).toContainText('Stellar merger');
  await expect(page.locator('.encounter-title')).toContainText('react/react × sveltejs/svelte');
  expect(requests).toEqual([]);
});

test('Cinema fills the screen, and shows only a timeline when the mouse moves', async ({
  page,
}) => {
  const full = () => page.evaluate(() => !!document.fullscreenElement);
  await press(page, 'Cinema');
  await expect.poll(full).toBe(true);
  const studio = page.locator('.studio');
  const bar = page.locator('.cinema-bar');
  await expect(studio.locator('header, h2, .counts')).toHaveCount(0);
  await expect(bar).toHaveCSS('opacity', '0', { timeout: 6000 });
  await page.mouse.move(300, 300);
  await page.mouse.move(320, 310);
  await expect(bar).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);

  const slider = studio.getByRole('slider', { name: 'Moment in the life of the star' });
  const box = await slider.boundingBox();
  if (!box) throw new Error('No timeline');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(bar).toHaveCSS('opacity', '1');
  await page.mouse.down();
  await page.mouse.up();
  const moment = async () => Number(await slider.getAttribute('aria-valuenow'));
  const end = Number(await slider.getAttribute('aria-valuemax'));
  await expect.poll(async () => Math.abs((await moment()) - end / 2)).toBeLessThanOrEqual(2);
  await page.keyboard.press('Home');
  await expect.poll(moment).toBe(0);
  // It leaves even with the mouse on it.
  await expect(bar).toHaveCSS('opacity', '0', { timeout: 6000 });

  await page.evaluate(() => document.exitFullscreen());
  await expect(studio).toHaveCount(0);
  await press(page, 'Cinema');
  await expect.poll(full).toBe(true);
  await page.keyboard.press('Escape');
  await expect(studio).toHaveCount(0);
  await expect.poll(full).toBe(false);
});

test('duels the home pair, keeps the winner for the end and can still collide it', async ({
  page,
}) => {
  await press(page, 'Main Sequence, home');
  await press(page, 'Duel');
  const film = page.getByRole('region', { name: 'Fictional duel' });
  const story = film.getByRole('status');
  const balance = film.getByRole('meter', { name: 'Balance of the pull' });
  const slider = film.getByRole('slider', { name: 'Duel timeline' });
  await expect(slider).toHaveValue('0');
  await expect(film.locator('.encounter-title')).toContainText('react/react × sveltejs/svelte');
  await expect(story).toContainText('Commits are gravity');
  await expect(story).not.toContainText('wins');
  await expect(balance).toHaveAttribute('aria-valuetext', /^react \d+%, svelte \d+%$/);
  await expect(page.locator('.pair-data')).toHaveCount(0);
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('1');
  await press(page, 'Fullscreen');
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await slider.press('End');
  await expect(slider).toHaveValue('46');
  await expect(story).toContainText('Winner');
  await expect(story.getByRole('heading')).toHaveText('svelte wins');
  // The bar, the text and the result tell the same story.
  const part = 100 - Number(await balance.getAttribute('aria-valuenow'));
  expect(part).toBeGreaterThan(50);
  await expect(story).toContainText(`${part}% of the pull`);
  await expect(balance).toContainText(`${part}%`);
  await slider.press('Home');
  await expect(story).not.toContainText('Winner');
  await press(page, 'Play duel');
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0);
  await press(page, 'Pause duel');
  await press(page, 'Reset orbits');
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.locator('.pair-data')).toContainText('sveltejs/svelte');
  await press(page, 'Collide');
  await expect(page.locator('.encounter')).toContainText('Stellar merger');
});

test('Duel uses the edited pair on a phone and does not give the first star priority', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await press(page, 'Compare');
  await expect(page.locator('.pair-data')).toContainText('torvalds/linux');
  await page.getByLabel('First repository').fill('sveltejs/svelte');
  await page.getByLabel('Second repository').fill('react/react');
  await press(page, 'Duel');
  const film = page.getByRole('region', { name: 'Fictional duel' });
  await expect(film.locator('.encounter-title')).toContainText('sveltejs/svelte × react/react');
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);
  await page.getByLabel('Duel timeline').press('End');
  await expect(film.getByRole('heading')).toHaveText('svelte wins');
  await press(page, 'Replay duel');
  await expect(film.getByRole('heading')).toHaveText('Commits are gravity');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
