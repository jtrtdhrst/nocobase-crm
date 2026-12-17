import { defineConfig } from '@playwright/test';

// A machine whose Chromium is not the one Playwright installed, or that needs
// extra launch flags, describes it through the environment instead of
// committing its own paths and switches. Nothing is set by default.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const args = process.env.PLAYWRIGHT_CHROMIUM_ARGS?.split(/\s+/).filter(Boolean);
const launchOptions =
  executablePath || args
    ? {
        ...(executablePath ? { executablePath } : {}),
        ...(args && args.length > 0 ? { args } : {}),
      }
    : undefined;

export default defineConfig({
  testDir: './tests/playwright',
  testMatch: '**/*.test.ts',
  timeout: 120_000,
  // The first render of a route in dev mode can take longer than the 5s
  // default while Vite compiles; a missing element still fails the test.
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  use: { trace: 'off', ...(launchOptions ? { launchOptions } : {}) },
});
