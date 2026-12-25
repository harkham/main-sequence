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

test('keeps a cloud in suspension when a project has too few commits', async ({ page }) => {
  const errors = await open(page, 'repo=harkham/main-sequence&demo');
  await page.addStyleTag({ content: '.timeline { display: flex !important }' });
  await page.getByRole('slider').press('End');
  await page.addStyleTag({ content: 'body .timeline { display: none !important }' });
  await page.waitForTimeout(1500);
  const { mean, brightest } = await measure(page);
  expect(brightest).toBeGreaterThan(90);
  expect(mean).toBeGreaterThan(8);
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

test('replays a massive star and its planets in the account film', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://api.github.com/users/torvalds/repos?*', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: [{ name: 'linux', full_name: 'torvalds/linux', language: 'C', stargazers_count: 1000 }],
    }),
  );
  const loaded = page.waitForResponse('**/stars/torvalds__linux.json');
  await page.goto('./?profile=torvalds');
  await loaded;
  await expect(page.locator('.scene')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
  const seek = (seconds: number) =>
    page.getByLabel('Account timeline').evaluate((input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, seconds);
  // Its thousand GitHub stars are counted before the first commit.
  await seek(7.3);
  await expect(page.locator('.star-count strong')).toHaveText(/^[1-9]\d{0,2}$/);
  await expect(page.locator('.commit-count strong')).toHaveText('0');
  await seek(10.7);
  await expect(page.locator('.star-count')).toHaveText('1,000 GitHub stars today');
  const planets = page
    .locator('.replay .readings div')
    .filter({ hasText: 'Planets' })
    .locator('dd')
    .first();
  await expect(planets).toHaveText(/^[1-8]$/);
  const middle = await page.locator('.commit-count strong').innerText();
  await seek(13.5);
  await expect(planets).toHaveText('0');
  await expect(page.locator('.commit-count strong')).not.toHaveText(middle);
  await seek(10.7);
  await expect(page.locator('.commit-count strong')).toHaveText(middle);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  );
  expect(errors).toEqual([]);
});

for (const [shot, seconds] of [
  ['the first star of an account', '8'],
  ['the flight to the next star', '13.6'],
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

test('renders a binary, a contributor world and a vertical film without shader errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./?repo=react/react');
  await page.waitForSelector('canvas[data-ready]', { timeout: 90000 });
  const click = (name: string) =>
    page.getByRole('button', { name, exact: true }).click({ timeout: 15000 });
  await click('Compare');
  await expect(page.locator('.pair-data')).toContainText('linux');
  await click('Collide');
  await page.waitForTimeout(600);
  await click('Reset orbits');
  await click('Planets');
  await page.waitForTimeout(700);
  await click('Close');
  await click('Cinema');
  // With the keyboard: on a slow machine the controls are gone before a click lands.
  const press = (name: string) =>
    page.getByRole('button', { name, exact: true }).press('Enter', { timeout: 15000 });
  await press('Record 9:16');
  await page.waitForTimeout(1700);
  const file = page.waitForEvent('download', { timeout: 15000 });
  await press('Stop & save');
  const bytes = await (await file).createReadStream();
  let size = 0;
  for await (const part of bytes) size += part.length;
  expect(size).toBeGreaterThan(1000);
  expect(errors).toEqual([]);
});

for (const [first, second, ending] of [
  ['react/react', 'sveltejs/svelte', 'Stellar merger'],
  ['react/react', 'atom/atom', 'Core collapse'],
  ['angular/angular.js', 'atom/atom', 'Kilonova'],
  ['torvalds/linux', 'react/react', 'Tidal disruption'],
  ['torvalds/linux', 'microsoft/vscode', 'Black hole merger'],
] as const) {
  test(`draws the encounter that ends in a ${ending.toLowerCase()}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors = await open(page, `repo=${first}`);
    await page.addStyleTag({ content: 'main { display: block !important }' });
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('Compare');
    await page.getByLabel('Second repository').fill(second);
    await page.getByLabel('Second repository').press('Enter');
    await expect(page.locator('.pair-data')).toContainText(second);
    await click('Collide');
    await expect(page.locator('.encounter')).toContainText(ending);
    // Only the picture counts from here on, and a small one proves as much.
    await page.setViewportSize({ width: 300, height: 220 });
    await page.addStyleTag({ content: '.studio > * { opacity: 0 } main { opacity: 0 }' });
    for (const time of ['5.5', '8.6', '18']) {
      await page.getByLabel('Collision timeline').fill(time);
      await page.evaluate(
        () =>
          new Promise((done) => {
            let frames = 3;
            const next = () => (frames-- ? requestAnimationFrame(next) : done(null));
            next();
          }),
      );
      const { mean, brightest } = await measure(page);
      expect(brightest, `lights at ${time} s`).toBeGreaterThan(150);
      expect(mean, `sky at ${time} s`).toBeGreaterThan(3);
      expect(mean, `sky at ${time} s`).toBeLessThan(200);
    }
    expect(errors).toEqual([]);
  });
}

test('draws the duel, its impact and the star that is left', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await page.waitForSelector('canvas[data-ready]', { timeout: 90000 });
  const press = (name: string) =>
    page.getByRole('button', { name, exact: true }).click({ timeout: 15000 });
  await press('Duel');
  const bar = page.getByRole('slider', { name: 'Duel timeline' });
  await expect(bar).toBeVisible({ timeout: 15000 });
  await page.addStyleTag({
    content: '.studio > *, main { opacity: 0 !important }',
  });
  await expect(page.locator('canvas:visible')).toHaveCount(1);
  for (const time of ['1', '20', '36.4', '46']) {
    await bar.fill(time);
    await page.waitForTimeout(650);
    const { mean, brightest } = await measure(page);
    expect(mean).toBeGreaterThan(8);
    expect(mean).toBeLessThan(160);
    expect(brightest).toBeGreaterThan(180);
  }
  expect(errors).toEqual([]);
});

test('photographs the star for its card, and leaves the page as it was', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await open(page, 'repo=sveltejs/svelte');
  const canvas = page.locator('.stage canvas');
  const size = () => canvas.evaluate((c: HTMLCanvasElement) => [c.style.width, c.style.height]);
  const before = await size();
  await page.addStyleTag({ content: 'main { display: block !important }' });
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const card = page.locator('.poster img');
  await expect(card).toBeVisible({ timeout: 120_000 });
  expect(await size()).toEqual(before);
  // The middle of the card is the star, in its own colour: blue.
  const [red = 0, , blue = 0] = await card.evaluate((image: HTMLImageElement) => {
    const small = new OffscreenCanvas(1, 1);
    const context = small.getContext('2d');
    context?.drawImage(image, 480, 530, 120, 120, 0, 0, 1, 1);
    return [...(context?.getImageData(0, 0, 1, 1).data ?? [])];
  });
  expect(blue).toBeGreaterThan(120);
  expect(blue).toBeGreaterThan(red);
  expect(errors).toEqual([]);
});
