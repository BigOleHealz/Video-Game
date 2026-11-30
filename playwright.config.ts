import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 540 } },
  // The casino, bank, market, tower, marine, estate and spearfishing tests walk across the map for minutes with game servers of their own (basketball
  // has one too, which starts everyone on the court). Run them after the rest, so they don't starve the timing-sensitive specs
  // that share the default server.
  projects: [
    { name: 'default', testIgnore: /(casino|bank|market|towers|marine|water-police|basketball|estates|helicopter|volleyball|spearfish)\.spec/ },
    { name: 'casino', testMatch: /(casino|bank|market|towers|marine|water-police|basketball|estates|helicopter|volleyball|spearfish)\.spec/, dependencies: ['default'] },
  ],
  webServer: [
    {
      command: 'pnpm --filter @game/server exec tsx src/main.ts',
      url: 'http://127.0.0.1:8787/healthz',
      env: { PORT: '8787' },
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @game/client exec vite --host 127.0.0.1 --port 5173 --strictPort',
      url: 'http://127.0.0.1:5173/',
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      timeout: 120_000,
    },
  ],
});
