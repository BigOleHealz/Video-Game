import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 540 } },
  // The casino test walks across the map for minutes with a game server of its own. Run alone, after the rest,
  // so it doesn't starve the timing-sensitive specs that share the default server.
  projects: [
    { name: 'default', testIgnore: /casino\.spec/ },
    { name: 'casino', testMatch: /casino\.spec/, dependencies: ['default'] },
  ],
  webServer: [
    {
      command: 'pnpm --filter @game/server exec tsx src/main.ts',
      url: 'http://127.0.0.1:8787/healthz',
      // The casino test bets from a $500 stake; real players start at $0.
      env: { PORT: '8787', STARTING_CASH: '500' },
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
