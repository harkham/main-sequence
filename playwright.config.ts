import { defineConfig, devices } from '@playwright/test';

/** Not Vite's default, which another project may be using. */
const PORT = 4617;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
    port: PORT,
    // Never test whatever happens to answer on this port.
    reuseExistingServer: false,
  },
  projects: [
    {
      // Without WebGL these tests are fast on any machine, and prove that the
      // page does not depend on it.
      name: 'interface',
      testIgnore: 'rendering.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: ['--disable-3d-apis'] },
      },
    },
    {
      name: 'rendering',
      testMatch: 'rendering.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        // Small, because build servers draw without a graphics card.
        viewport: { width: 480, height: 320 },
        launchOptions: { args: ['--enable-unsafe-swiftshader'] },
      },
    },
  ],
});
