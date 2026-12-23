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
  await page.locator('.stage canvas[data-ready]').waitFor({ timeout: 120_000 });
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
  ['black hole', 'repo=torvalds/linux&stop'],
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
