import { expect, type Page, test } from '@playwright/test';

// Build servers draw without a graphics card: it takes long, and proves nothing.
test.setTimeout(150_000);

/** Average and highest brightness of what is on screen, from 0 to 255. */
async function measure(page: Page) {
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No 2D context');
    context.drawImage(image, 0, 0);
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
    let sum = 0;
    let brightest = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const value = ((pixels[i] ?? 0) + (pixels[i + 1] ?? 0) + (pixels[i + 2] ?? 0)) / 3;
      sum += value;
      brightest = Math.max(brightest, value);
    }
    return { mean: sum / (pixels.length / 4), brightest };
  }, picture);
}

async function open(page: Page, query: string) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`./?${query}`);
  await page.addStyleTag({ content: '.masthead, main, .timeline { display: none }' });
  // The first WebGL frame starts a CSS fade. Measure the shader at full opacity.
  await expect(page.locator('.stage canvas[data-ready]')).toHaveCSS('opacity', '1', {
    timeout: 120_000,
  });
  return errors;
}

/**
 * One invalid number in a shader spreads through the bloom and turns the whole
 * picture black. It happened twice, so these tests look at the first act and at
 * every ending.
 */
test('draws the cloud where a star is born', async ({ page }) => {
  const errors = await open(page, 'repo=atom/atom');
  const { mean, brightest } = await measure(page);
  expect(brightest).toBeGreaterThan(90);
  expect(mean).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});

for (const [ending, query] of [
  ['white dwarf', 'repo=request/request'],
  ['pulsar', 'repo=atom/atom'],
  ['black hole', 'repo=torvalds/linux'],
] as const) {
  test(`draws a ${ending}`, async ({ page }) => {
    // Goes straight to the end of the story.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await open(page, query);
    const { mean, brightest } = await measure(page);
    expect(brightest).toBeGreaterThan(180);
    expect(mean).toBeGreaterThan(6);
    expect(mean).toBeLessThan(170);
    expect(errors).toEqual([]);
  });
}

test('draws a black hole that nobody feeds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await open(page, 'repo=torvalds/linux&stop');
  const { mean, brightest } = await measure(page);
  // The disc is almost out, but its ring and the sky are still there.
  expect(brightest).toBeGreaterThan(25);
  expect(mean).toBeGreaterThan(1);
  expect(mean).toBeLessThan(60);
  expect(errors).toEqual([]);
});

test('draws out what a black hole swallows, and puts it back', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?repo=torvalds/linux');
  await expect(page.locator('.stage canvas[data-ready]')).toBeAttached({ timeout: 120_000 });
  await page.getByRole('slider').focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  // Only the playback feeds the hole.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  // The button trembles: a robot would wait for it to stand still.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await page.mouse.move(5, 5);
  const threads = page.locator('.spaghetti');
  await expect(threads).toBeVisible({ timeout: 60_000 });
  // The element itself hides behind its picture, and cannot be clicked.
  const hidden = page.locator('.panel [style*="opacity: 0"]').first();
  await expect(hidden).toHaveCSS('pointer-events', 'none');
  await page.keyboard.press('Escape');
  await expect(threads).toBeHidden({ timeout: 60_000 });
  await expect(page.locator('.panel [style*="opacity: 0"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('flies from a galaxy into the WebGL scene before the first commit', async ({ page }) => {
  // The atlas has the actual history of atom/atom. Only the account needs a fixture.
  await page.route('https://api.github.com/users/atom/repos?*', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: [
        { name: 'atom', full_name: 'atom/atom', language: 'JavaScript', stargazers_count: 1000 },
      ],
    }),
  );
  await page.goto('./?galaxy=atom');
  await page.getByRole('button', { name: 'Open atom · Commit history' }).click();
  await expect(page.locator('.voyage canvas')).toBeVisible();
  await expect(page.locator('.stage canvas[data-ready]')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.voyage')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('.caption h2')).toHaveText('Nebula');
  await expect(page).toHaveURL(/\?repo=atom\/atom$/);
});

for (const [shot, seconds] of [
  ['the first star of an account', '8'],
  ['the flight to the next star', '10'],
  ['the whole galaxy', '999'],
] as const) {
  test(`draws ${shot}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    // Starts on a still picture, so that each frame has the time it needs.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?profile=harkham&demo');
    await expect(page.locator('.scene')).toHaveAttribute('data-state', 'ready', {
      timeout: 120_000,
    });
    await page.getByRole('slider', { name: 'Account timeline' }).evaluate((input, value) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, seconds);
    await page.addStyleTag({
      content: '.masthead, .story > :not(.scene), .story-star { display: none !important }',
    });
    await page.waitForTimeout(1500);
    const { mean, brightest } = await measure(page);
    expect(brightest).toBeGreaterThan(110);
    expect(mean).toBeGreaterThan(3);
    expect(mean).toBeLessThan(190);
    expect(errors).toEqual([]);
  });
}
