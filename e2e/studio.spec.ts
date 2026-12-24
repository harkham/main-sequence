import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const press = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click();
test.beforeEach(async ({ page }) => {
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
  await expect(page.getByRole('alert')).toContainText('different owner');
  await page.getByLabel('Second repository').fill('atom/atom');
  await page.getByLabel('Second repository').press('Enter');
  await expect(pair).toContainText('Pulsar');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'react' })).toBeVisible();
});
test('the future is reversible and never replaces the repository', async ({ page }) => {
  await press(page, 'Cinema');
  await press(page, 'Future');
  await expect(page.locator('.side h2')).toHaveText('Black hole');
  await page.getByLabel('Commits per day').press('Home');
  await expect(page.locator('.side h2')).toHaveText('Pulsar');
  await press(page, 'Close');
  await expect(page.locator('.panel .commit-count')).toContainText('21,884 commits');
  await expect(page).toHaveURL(/repo=react\/react$/);
});
test('the studio works on a phone and exports a personal story', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await press(page, 'Cinema');
  await press(page, 'Planets');
  const people = page.getByLabel('Contributor planet');
  await people.selectOption({ index: 1 });
  await expect(page.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
    'href',
    `https://github.com/${await people.inputValue()}`,
  );
  await press(page, 'Behind the scenes');
  await page.getByLabel('Surface mesh').check();
  await page.getByLabel('Shader').selectOption('hole');
  await expect(page.locator('pre')).toContainText('vec3 pull');
  await press(page, 'Story');
  expect((await new AxeBuilder({ page }).include('.studio').analyze()).violations).toEqual([]);
  const download = page.waitForEvent('download');
  await press(page, 'Save story');
  expect((await download).suggestedFilename()).toBe('react__react-story.svg');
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
    expect(caption.bottom).toBeLessThanOrEqual((await box('.timeline')).y);
    expect(caption.x).toBeGreaterThan((await box('.readings')).right);
  }
  // A phone shows them all on one line.
  await page.setViewportSize({ width: 360, height: 740 });
  expect((await box('.modes')).height).toBeLessThan(90);
  expect((await box('.modes button:last-child')).right).toBeLessThanOrEqual(360);
  await press(page, 'Story');
  await expect(page.locator('.story-card')).toBeVisible();
});

test('the large repository title leaves Compare clickable after resizing', async ({ page }) => {
  await press(page, 'Cinema');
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

test('the home page puts React and Svelte in orbit without a GitHub request', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('api.github.com')) requests.push(req.url());
  });
  await press(page, 'Main Sequence, home');
  await expect(page.getByText('Galaxy demo')).toHaveCount(0);
  await page.getByRole('button', { name: /React × Svelte/ }).click();
  const pair = page.locator('.pair-data');
  await expect(pair).toContainText('react/react');
  await expect(pair).toContainText('sveltejs/svelte');
  await press(page, 'Collide');
  await expect(page.locator('.binary')).toContainText('Fictional collision');
  expect(requests).toEqual([]);
});
