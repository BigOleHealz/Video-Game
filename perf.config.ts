import { resolve } from 'node:path';
import { CRASH_CAR } from './packages/server/perf/run-in';
import { defineConfig, devices } from '@playwright/test';

/**
 * Client perf check against the production build, served by the game server the way Render
 * serves it (same origin). `pnpm perf` builds first. Separate from `pnpm e2e` because it needs
 * the built client and assets, and because it destroys the café for the rest of the server's life.
 * No smuggling drops: one comes three minutes in, and its plane and packages would count against the measurements.
 * No cash truck either (its first run sets out three minutes in): its doors, hold and bags and its guards' bodies go on the
 * GPU only when one first sets out, and on a slow runner that landed mid-way through the streaming check as "growth"
 * (+5 geometries after the third unload). `TRUCK_FIRST=70` reproduces it locally.
 */
export const PERF_PORT = 8788;

export default defineConfig({
  testDir: 'perf',
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } },
  webServer: {
    command: 'pnpm --filter @game/server exec tsx src/main.ts',
    url: `http://127.0.0.1:${PERF_PORT}/healthz`,
    env: { PORT: String(PERF_PORT), CAR_AT: `${CRASH_CAR.x},${CRASH_CAR.z},${CRASH_CAR.yaw},${CRASH_CAR.model}`, DAY_START_HOUR: '21.5', DAY_MINUTES: '0', SMUGGLING: '0', TRUCK_FIRST: String(24 * 3600), STATIC_DIR: resolve(import.meta.dirname, 'packages/client/dist') },
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 120_000,
  },
});
