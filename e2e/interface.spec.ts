import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import manifest from '../package.json' with { type: 'json' };
import { expect, type Page, test } from './browser.ts';
import { mockGitHub } from './github.ts';

const field = (page: Page) => page.getByRole('combobox', { name: 'GitHub username or repository' });
const slider = (page: Page) => page.getByRole('slider');
const name = (page: Page) => page.getByRole('heading', { level: 1 });

test.beforeEach(({ page }) => mockGitHub(page));

test.describe('finding a star', () => {
  test('observes any repository, from its name or its address', async ({ page }) => {
    await page.goto('./');
    await expect(name(page)).toHaveText('Your GitHub galaxy');
    await field(page).fill('https://github.com/someone/something');
    await field(page).press('Enter');
    await expect(name(page)).toHaveText('something');
    await expect(page).toHaveURL(/\?repo=someone\/something$/);
    await expect(page).toHaveTitle('someone/something – Main Sequence');
  });

  test('explains what is wrong, and keeps what was typed', async ({ page }) => {
    await page.goto('./');
    const attempts = {
      'not a user': 'Enter a GitHub username',
      'someone/nowhere': 'no public repository named someone/nowhere',
      'someone/limited': 'Try again in 10 min',
    };
    for (const [input, message] of Object.entries(attempts)) {
      await field(page).fill(input);
      await page.getByRole('button', { name: 'Explore' }).click();
      await expect(page.getByRole('status')).toContainText(message);
      await expect(field(page)).toHaveValue(input);
      await expect(field(page)).toBeFocused();
    }
  });

  test('suggests accounts and repositories while typing', async ({ page }) => {
    await page.goto('./');
    await field(page).pressSequentially('someone');
    const options = page.getByRole('option');
    await expect(options).toHaveText([/@someone/, /someone\/something/]);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      await expect(options.last()).toBeInViewport({ ratio: 1 });
    }
    await options.last().click();
    await expect(name(page)).toHaveText('something');
  });

  test('opens a famous star without the GitHub API', async ({ page }) => {
    const calls: string[] = [];
    page.on('request', (r) => r.url().includes('api.github.com') && calls.push(r.url()));
    await page.goto('./');
    await page.getByRole('navigation').getByRole('button', { name: 'atom' }).click();
    await expect(name(page)).toHaveText('atom');
    expect(calls).toEqual([]);
  });

  test('works from a link, and with the back button', async ({ page }) => {
    await page.goto('./?repo=atom/atom');
    await expect(name(page)).toHaveText('atom');
    await page.getByRole('button', { name: 'Main Sequence, home' }).click();
    await expect(name(page)).toHaveText('Your GitHub galaxy');
    await page.goBack();
    await expect(name(page)).toHaveText('atom');
  });
});

test.describe('the timeline', () => {
  test('plays by itself, and stops with the space bar', async ({ page }) => {
    await page.goto('./?repo=atom/atom');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect
      .poll(async () => Number(await slider(page).getAttribute('aria-valuenow')))
      .toBeGreaterThan(0);
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  test('can be explored with the keyboard, up to the end', async ({ page }) => {
    await page.goto('./?repo=atom/atom');
    await slider(page).focus();
    await page.keyboard.press('End');
    await expect(slider(page)).toHaveAttribute('aria-valuetext', /Pulsar$/);
    await expect(page.getByRole('heading', { name: 'Pulsar' })).toBeVisible();
    await page.keyboard.press('Home');
    await expect(slider(page)).toHaveAttribute('aria-valuetext', /Nebula$/);
  });

  test('leaves a project with four commits in the dust', async ({ page }) => {
    await page.goto('./?repo=harkham/main-sequence&demo');
    await slider(page).press('End');
    await expect(slider(page)).toHaveAttribute('aria-valuetext', /Dust cloud$/);
    await expect(page.getByRole('heading', { name: 'Dust cloud' })).toBeVisible();
    await expect(page.locator('.caption')).toContainText('It takes 5 commits to light a star.');
    await expect(page.locator('.fate')).toContainText('It needs 1 more commit to light up.');
    await expect(page.getByRole('button', { name: 'Stop all commits' })).toBeHidden();
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('a cloud of dust');
  });

  test('keeps the spectrum and its dates inside the page margins at the last commit', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=sveltejs/svelte');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(() =>
          slider(page).evaluate((element) => {
            const band = element.getBoundingClientRect();
            const left = document.querySelector('.play')?.getBoundingClientRect().left ?? 0;
            const years = [...document.querySelectorAll('.years span')];
            return (
              left >= 18 &&
              Math.abs(innerWidth - band.right - left) < 1 &&
              years.length > 0 &&
              years.every((year) => year.getBoundingClientRect().right <= band.right + 1)
            );
          }),
        )
        .toBe(true);
    }
  });

  test('keeps the dates on screen in the README animation', async ({ page }) => {
    await page.setViewportSize({ width: 1080, height: 608 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=atom/atom');
    await slider(page).press('Home');
    await expect(page.locator('.years')).toBeInViewport({ ratio: 1 });
    await slider(page).press('End');
    await expect(page.locator('.years')).toBeInViewport({ ratio: 1 });
  });

  test('keeps the count in sync from the birth cloud through the final frame', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./?repo=torvalds/linux');
    const count = page.locator('.panel .commit-count');
    await expect(count).toContainText('1,528,142 commits');
    await expect(count).toBeInViewport({ ratio: 1 });
    await slider(page).press('Home');
    await expect(count).toContainText(/^0 commits/);
    await slider(page).press('PageUp');
    await slider(page).press('PageUp');
    const midway = await count.locator('strong').innerText();
    expect(midway).not.toBe('0');
    expect(midway).not.toBe('1,528,142');
  });
  test('counts the first grains as they fall in and unwinds them on rewind', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=atom/atom');
    const bar = slider(page);
    const count = page.locator('.panel .commit-count strong');
    await bar.press('Home');
    await expect(count).toHaveText('0');
    for (let i = 0; i < 3; i++) await bar.press('ArrowRight');
    // Atom's first week has 33 commits after distributing undated commits.
    await expect(count).toHaveText('11');
    await bar.press('ArrowRight');
    await expect(bar).toHaveAttribute('aria-valuetext', /Protostar$/);
    await bar.press('ArrowRight');
    await expect(count).toHaveText('33');
    await bar.press('ArrowLeft');
    await bar.press('ArrowLeft');
    await expect(count).toHaveText('11');
  });
  test('counts the GitHub stars as they arrive', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=atom/atom');
    const bar = slider(page);
    const shown = page.locator('.panel .star-count');
    const total = await shown.locator('strong').innerText();
    await bar.press('Home');
    await expect(shown).toBeHidden();
    for (let i = 0; i < 7; i++) await bar.press('ArrowRight');
    await expect(shown).toBeVisible();
    const midway = await shown.locator('strong').innerText();
    expect(midway).not.toBe(total);
  });
  test('shows the planets one by one, and leads to each of them', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=atom/atom');
    const planets = page.getByRole('list', { name: 'Planets' }).getByRole('button');
    const reading = page.locator('.panel .readings > div', { hasText: 'Planets' }).locator('dd');
    await expect(planets).toHaveCount(Number(await reading.first().innerText()));
    const label = (await planets.first().getAttribute('aria-label')) ?? '';
    await planets.first().hover();
    await expect(page.locator('.planets p')).toHaveText(label.replace(',', ''));
    await planets.first().click();
    await expect(page.locator('.worlds li:not([inert]) h2')).toHaveText(label.split(',')[0] ?? '');
    await page.keyboard.press('Escape');
    await slider(page).press('Home');
    await expect(planets).toHaveCount(0);
  });
  test('jumps to an event', async ({ page }) => {
    await page.goto('./?repo=request/request');
    await page.getByRole('button', { name: 'Go to: Nova' }).first().click();
    await expect(page.getByRole('heading', { name: 'Nova' })).toBeVisible();
    await expect(page.getByText(/lines deleted in one week/)).toBeVisible();
  });
});

test('imagines the end of a living repository, then undoes it', async ({ page }) => {
  await page.goto('./?repo=sveltejs/svelte');
  await page.getByRole('button', { name: 'Stop all commits' }).click();
  await expect(page).toHaveURL(/&stop$/);
  await expect(page.getByText('Imagine that every commit stops today.')).toBeVisible();
  await page.getByRole('button', { name: 'Bring the commits back' }).click();
  await expect(page).not.toHaveURL(/stop/);
  await expect(page.getByRole('button', { name: 'Stop all commits' })).toBeVisible();
});

test.describe('a black hole', () => {
  const pulled = (page: Page) =>
    page
      .locator('.name > span')
      .evaluateAll((letters) => letters.map((e) => new DOMMatrix(getComputedStyle(e).transform).e));

  test('says how big it is, and pulls on the page without tearing it', async ({ page }) => {
    await page.goto('./?repo=torvalds/linux');
    await expect(page.getByRole('complementary', { name: 'Size of the black hole' })).toBeHidden();
    await slider(page).focus();
    await page.keyboard.press('End');
    const size = page.getByRole('complementary', { name: 'Size of the black hole' });
    await expect(size).toContainText('times wider than at its birth');
    await expect(name(page)).toHaveText('linux');
    await expect.poll(async () => (await pulled(page)).at(-1)).toBeGreaterThan(8);
    // The letters stay in order.
    const shifts = await pulled(page);
    expect(shifts).toEqual([...shifts].sort((a, b) => a - b));
    // Nothing runs away from the pointer. The button moves until the pointer is there.
    await expect(page.getByRole('button', { name: 'Stop all commits' })).toHaveCount(0);
    const button = await page.getByRole('button', { name: 'Code map' }).boundingBox();
    if (!button) throw new Error('No button');
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await expect.poll(async () => (await pulled(page)).at(-1)).toBeLessThan(1);
  });

  test('eats the whole page, and gives it back', async ({ page }) => {
    // It takes its time.
    test.setTimeout(150_000);
    await page.goto('./?repo=torvalds/linux');
    // Only the playback feeds it: jumping to the end is not enough.
    await slider(page).focus();
    await page.keyboard.press('End');
    const back = page.getByRole('button', { name: 'Bring the page back' });
    await expect(back).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    // The button trembles: a robot would wait for it to stand still.
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await page.mouse.move(5, 5);
    const opacity = (selector: string) =>
      page.locator(selector).evaluateAll((all) => all.map((e) => getComputedStyle(e).opacity));
    // Both counts go with the text around them, long before the timeline.
    await expect
      .poll(() => opacity('.panel :is(.star-count, .commit-count)'), { timeout: 60_000 })
      .toEqual(['0', '0']);
    expect(new Set(await opacity('.timeline > *'))).toEqual(new Set(['1']));
    await expect(back).toBeVisible({ timeout: 120_000 });
    const planets = page.locator('.readings > div', { hasText: 'Planets' });
    await expect(planets).toContainText('09 swallowed');
    const everything =
      '.panel .star-count, .panel .commit-count, .name > span, .caption, .modes > *, .masthead nav > button, .timeline > *';
    expect(new Set(await opacity(everything))).toEqual(new Set(['0']));
    await back.click();
    await expect.poll(async () => new Set(await opacity(everything))).toEqual(new Set(['1']));
    await expect(back).toHaveCount(0);
    await expect(planets).toContainText('9at a safe distance');
    // The page rests under the pointer, which is now over the timeline.
    await page.mouse.move(5, 300);
    await expect.poll(async () => (await pulled(page)).at(-1)).toBeGreaterThan(8);
  });

  test('leaves the page alone when less motion is asked for', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=torvalds/linux');
    await expect(page.getByRole('heading', { name: 'Black hole' })).toBeVisible();
    await page.waitForTimeout(400);
    expect((await pulled(page)).every((x) => x === 0)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test('explains the rules, and leads to a black hole that nobody feeds', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'How it works' }).click();
  const guide = page.getByRole('dialog', { name: 'How it works' });
  await expect(guide).toContainText('At 40,000 commits');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await guide.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await page.getByRole('button', { name: 'How it works' }).click();
  await guide.getByRole('link', { name: 'See Linux without commits' }).click();
  await expect(name(page)).toHaveText('linux');
  await expect(page).toHaveURL(/repo=torvalds\/linux&stop$/);
});

test('compares stars in the atlas', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Atlas' }).click();
  const atlas = page.getByRole('dialog', { name: 'Atlas' });
  await expect(atlas).toBeVisible();
  await atlas.getByRole('button', { name: 'moment Orange giant' }).press('Enter');
  await expect(atlas).toBeHidden();
  await expect(name(page)).toHaveText('moment');
});

test('says which version and which commit it was built from', async ({ page }) => {
  await page.goto('./');
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).slice(0, 7);
  await expect(page.getByRole('contentinfo')).toContainText(
    `Version ${manifest.version} (${commit})`,
  );
});

test('names who made it, and leads to the repository that can be given a star', async ({
  page,
}) => {
  await page.goto('./');
  const author = page.getByRole('contentinfo').getByRole('link', { name: /^Made by/ });
  await expect(author).toHaveText(`Made by ${manifest.author.name}`);
  await expect(author).toHaveAttribute('href', manifest.author.url);
  // On a phone the mark stands alone, and keeps its name for those who cannot see it.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./?repo=atom/atom');
    const star = page.getByRole('link', { name: 'Star on GitHub' });
    await expect(star).toBeVisible();
    await expect(star).toHaveAttribute('href', /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/);
  }
});

test.describe('the sound', () => {
  /** Listens to what goes to the speakers. */
  const listen = (page: Page) =>
    page.addInitScript(() => {
      const heard = { contexts: 0, level: () => 0, state: () => 'none' };
      Object.assign(window, { heard });
      const connect = AudioNode.prototype.connect as (...to: unknown[]) => AudioNode;
      AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
        const { context } = this;
        if (to[0] instanceof AudioDestinationNode && context instanceof AudioContext) {
          const meter = context.createAnalyser();
          meter.fftSize = 8192;
          const samples = new Float32Array(meter.fftSize);
          heard.contexts++;
          heard.state = () => context.state;
          heard.level = () => {
            meter.getFloatTimeDomainData(samples);
            return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
          };
          connect.call(this, meter);
        }
        return connect.apply(this, to);
      } as AudioNode['connect'];
    });
  type Heard = { heard: { contexts: number; level(): number; state(): string } };
  const level = (page: Page) => page.evaluate(() => (window as unknown as Heard).heard.level());
  const state = (page: Page) => page.evaluate(() => (window as unknown as Heard).heard.state());

  test('starts with the first click, and gives the silence back', async ({ page }) => {
    await listen(page);
    await page.goto('./?repo=atom/atom');
    const button = page.getByRole('button', { name: 'Sound' });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(await state(page)).toBe('none');

    await page.getByRole('button', { name: 'Pause' }).click();
    await expect.poll(() => level(page), { timeout: 20_000 }).toBeGreaterThan(0.005);
    await page.keyboard.press('m');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => state(page)).toBe('suspended');
  });

  test('has a volume, and remembers it', async ({ page, browserName }) => {
    await listen(page);
    await page.goto('./?repo=torvalds/linux&t=30');
    const button = page.getByRole('button', { name: 'Sound' });
    const volume = page.getByRole('slider', { name: 'Volume' });
    await expect(volume).toBeHidden();
    await page.keyboard.press(' ');
    await button.hover();
    await expect(volume).toHaveValue('1');
    await expect.poll(() => level(page), { timeout: 20_000 }).toBeGreaterThan(0.01);

    // The keyboard reaches it from the button.
    // Safari only stops at every control with Option, unless its settings say otherwise.
    await button.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(volume).toBeFocused();
    await volume.press('Home');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => level(page)).toBeLessThan(0.0005);
    // Turning on a sound without volume would be a trick.
    await page.keyboard.press('m');
    await expect(volume).toHaveValue('1');
    for (let i = 0; i < 10; i++) await volume.press('ArrowLeft');
    await expect(volume).toHaveValue('0.5');

    await page.mouse.click(300, 400);
    await expect(volume).toBeHidden();
    await page.reload();
    await button.hover();
    await expect(volume).toHaveValue('0.5');
  });

  test.describe('under a finger', () => {
    test.use({ hasTouch: true });
    test('shows its volume first, then turns off', async ({ page }) => {
      await page.goto('./?repo=atom/atom');
      const button = page.getByRole('button', { name: 'Sound' });
      await button.tap();
      await expect(page.getByRole('slider', { name: 'Volume' })).toBeVisible();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await button.tap();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
    });
  });

  for (const way of ['speaker', 'key'])
    test(`can be turned off with the ${way} before it starts, for good`, async ({ page }) => {
      await listen(page);
      await page.goto('./?profile=harkham&demo');
      const button = page.getByRole('button', { name: 'Sound' });
      const silent = async () => {
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        await page
          .getByRole('button', { name: /Pause|Play/ })
          .first()
          .click();
        await page.waitForTimeout(1000);
        expect(await state(page)).toBe('none');
      };
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      if (way === 'speaker') await button.click();
      else await page.keyboard.press('m');
      await silent();
      await page.reload();
      await silent();
    });
});

test('saves a card for a README', async ({ page }) => {
  await page.goto('./?repo=atom/atom');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('button', { name: 'SVG for a README' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('atom__atom.svg');
  expect(await readFile(await file.path(), 'utf8')).toContain('atom/atom is a pulsar');
});

test.describe('for everyone', () => {
  test('says so when WebGL is missing, and still works', async ({ page }) => {
    await page.goto('./?repo=atom/atom');
    await expect(page.getByRole('alert')).toContainText('WebGL 2 is turned off');
  });

  test('offers a way out when a part of the page cannot load', async ({ page }) => {
    const studio = '**/assets/Studio-*.js';
    await page.route(studio, (route) => route.abort());
    await page.goto('./?repo=atom/atom');
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Lost contact with the star');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.unroute(studio);
    await page.getByRole('button', { name: 'Reload the page' }).click();
    await expect(name(page)).toContainText('atom');
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download card' })).toBeVisible();
  });

  test('shows the end without playing when motion is unwelcome', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('./?repo=atom/atom');
    await expect(page.getByRole('heading', { name: 'Pulsar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  });

  for (const path of ['./', './?repo=atom/atom']) {
    test(`has no accessibility violation on ${path}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(path);
      await expect(name(page)).toBeVisible();
      await page.getByRole('button', { name: 'Atlas' }).waitFor();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.getByRole('button', { name: 'Atlas' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
    });
  }

  for (const size of [
    { width: 320, height: 568 },
    { width: 360, height: 740 },
    { width: 740, height: 360 },
    { width: 1024, height: 768 },
  ]) {
    test(`fits a ${size.width} by ${size.height} screen`, async ({ page }) => {
      await page.setViewportSize(size);
      for (const path of ['./', './?repo=angular/angular.js', './?repo=torvalds/linux']) {
        await page.goto(path);
        await expect(name(page)).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, path).toBe(0);
        const parts = page.locator('h1, .masthead > *, .band, .play');
        for (const part of await parts.all()) {
          const box = await part.boundingBox();
          expect((box?.x ?? 0) + (box?.width ?? 0), path).toBeLessThanOrEqual(size.width);
        }
      }
    });
  }
});
