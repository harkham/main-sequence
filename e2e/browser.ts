import { test as base } from '@playwright/test';

export { expect, type Page } from '@playwright/test';

/** Chromium and Firefox have a setting to turn WebGL off. Safari does not. */
export const test = base.extend<{ webgl: boolean }>({
  webgl: [true, { option: true }],
  page: async ({ page, webgl }, use) => {
    if (!webgl)
      await page.addInitScript(() => {
        const { getContext } = HTMLCanvasElement.prototype;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          kind: string,
          ...options: unknown[]
        ) {
          return kind.startsWith('webgl') ? null : getContext.call(this, kind as '2d', ...options);
        } as typeof getContext;
      });
    await use(page);
  },
});
