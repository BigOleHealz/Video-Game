import { defineConfig, devices } from '@playwright/test';

// Every e2e server (the shared one and each spec's own, which spread process.env) holds its rooms at 17:30, as the game
// always was before the shared day clock: a run's hour, its lights and frame cost, don't depend on when it ran, and no
// client re-bakes its sky lighting mid-test (a multi-second stall in the software renderer, which threw walks off).
process.env.DAY_START_HOUR ??= '17.5';
process.env.DAY_MINUTES ??= '0';
// No smuggling drops (a plane and police boats turning up mid-spec) unless a spec asks for one.
process.env.SMUGGLING ??= '0';


const HEAVY = /(airboat|alligator|passengers|tower-floors|mansions|black-hawk-seats|casino|bank|market|towers|marine|water-police|basketball|estates|helicopter|volleyball|spearfish|skatepark|birds|zombies|knockable-props|breakable-walls|club|bar|stinger|light-pool|charges|dogs|dog-carry|dog-stomp|room-caps|friends|robot-dog|jetpack|wingsuit|jet-wing|armored-truck|smuggling|warship|gun-store|miami-blockout|miami-destruction)\.spec/;

// CI splits the heavy specs across runners (each spec has a server of its own, so they don't interfere). E2E_HEAVY_GROUP=1
// to 6 pick the longest specs, grouped to under ten minutes a runner; 7 takes every other heavy spec, so a new one always
// runs somewhere. Unset runs them all. The catch-all reached its runner's 20-minute limit by 2026-12-02 (20 tests, about
// 15 minutes), so group 4 took its six longest specs; it reached it again on 2026-12-06 (25 tests: the alligator spec
// and the six after it never ran), so group 5 took its nine longest. Move a long spec into a named group before the
// catch-all gets there again: each test there costs its spec's own server start on top of its run. Group 6 is Miami's
// polygon destruction alone (about 7 minutes here with two servers and five joins; no other group had that much room).
const HEAVY_GROUPS = [/(casino|marine|basketball|friends)\.spec/, /(water-police|bank|helicopter|black-hawk-seats)\.spec/, /(estates|towers|stinger|bar|room-caps|miami-blockout)\.spec/, /(market|mansions|spearfish|passengers|breakable-walls|tower-floors)\.spec/, /(smuggling|club|robot-dog|volleyball|knockable-props|skatepark|warship|armored-truck|gun-store)\.spec/, /(miami-destruction)\.spec/];
const heavyGroup = Number(process.env.E2E_HEAVY_GROUP ?? 0);
const heavyMatch = HEAVY_GROUPS[heavyGroup - 1] ?? HEAVY;
const heavyIgnore = heavyGroup > HEAVY_GROUPS.length ? HEAVY_GROUPS : [];

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Desktop Chrome'], viewport: { width: 960, height: 540 } },
  // The casino, bank, market, tower, marine and estate tests walk across the map for minutes with game servers of their own (basketball
  // has one too, which starts everyone on the court). Run them after the rest, so they don't starve the timing-sensitive specs
  // that share the default server.
  projects: [
    { name: 'default', testIgnore: HEAVY },
    { name: 'casino', testMatch: heavyMatch, testIgnore: heavyIgnore, dependencies: ['default'] },
  ],
  webServer: [
    {
      command: 'pnpm --filter @game/server exec tsx src/main.ts',
      url: 'http://127.0.0.1:8787/healthz',
      env: { PORT: '8787', POLICE_ON: '1', DOGS: '0', DAY_START_HOUR: process.env.DAY_START_HOUR, DAY_MINUTES: process.env.DAY_MINUTES },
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
