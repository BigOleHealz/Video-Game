import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// Club Lucero is walk-in: two players start on the red carpet outside the south door (the plan's door-north frame turned half round, #463) (shared world/club-lucero.ts),
// walk in through the doors and the vestibule's arch into the main room, and each sees the other inside, with the room
// built round them, its doors swung open for them and its dancers and patrons drawn. A world of its own, on a free
// port: no traffic, pedestrians or police in the way.
let server: ChildProcess | undefined;
let url = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '-67,21.2,0' },
    stdio: 'ignore',
    detached: true,
  });
  await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  assets: boolean;
  status: string;
  self: { x: number; y: number; z: number } | null;
  remotes: { id: number; x: number; z: number }[];
  clubInterior: { built: boolean; people: number; doors: number[]; inside: boolean } | null;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    const w = window as unknown as { __game: GameDebug & { playerId: number }; __statusLog: string[] };
    w.__statusLog = [];
    let last = '';
    const t0 = performance.now();
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.duration > 2000) w.__statusLog.push(`${((e.startTime - t0) / 1000).toFixed(0)}s stalled ${(e.duration / 1000).toFixed(1)}s`);
    }).observe({ type: 'longtask' });
    setInterval(() => {
      const now = `${w.__game.status} #${w.__game.playerId}`;
      if (now !== last) w.__statusLog.push(`${((performance.now() - t0) / 1000).toFixed(0)}s ${(last = now)}`);
    }, 200);
  });
}

/**
 * Walks through `points` in turn, re-aiming as it goes (aim, read and keys in one evaluate). Waypoints only need passing
 * within a metre at the normal pace; the last is walked at walking pace (Alt) for its final 3 m, so a slow page's sparse
 * samples can't step over it (see the bank spec's walk).
 */
async function walk(page: Page, points: [number, number][], reach = 0.6): Promise<void> {
  for (const [i, [x, z]] of points.entries()) {
    const last = i === points.length - 1;
    const within = last ? reach : 1;
    await expect
      .poll(
        () =>
          page.evaluate(
            ([tx, tz, near, slow]) => {
              const g = (window as unknown as { __game: GameDebug }).__game;
              const s = g.self;
              // Mid-reconnect (a software-rendered page can stall long enough to drop): keep polling.
              if (!s) return Infinity;
              const away = Math.hypot(s.x - tx!, s.z - tz!);
              g.press('AltLeft', !!slow && away < 3);
              g.setYaw(Math.atan2(-(tx! - s.x), -(tz! - s.z)));
              g.press('KeyW', away >= near!);
              return away;
            },
            [x, z, within, last ? 1 : 0],
          ),
        { timeout: 120_000, intervals: [100] },
      )
      .toBeLessThan(within)
      .catch(async (e: Error) => {
        throw new Error(`${e.message}\nheading for (${x}, ${z}) from ${JSON.stringify(await game(page, (g) => ({ self: g.self, snapshots: g.snapshots, remotes: g.remotes.length, status: g.status, log: (window as unknown as { __statusLog?: string[] }).__statusLog })))}`);
      });
  }
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('AltLeft', false));
}

test('two players walk into Club Lucero through the front door and see each other by the stage', async ({ browser }) => {
  test.setTimeout(540_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  // The room builds round the carpet (it's within 40 m): let its people load before walking, so their first draws (and
  // Medium's one-time light rebuild) don't land mid-walk on a software renderer.
  // CI's e2e jobs run without built assets (players are capsules), and then the room has no people: only check them
  // where the models are there.
  for (const page of [a, b]) {
    await expect.poll(() => game(page, (g) => g.clubInterior?.built ?? false), { timeout: 60_000 }).toBe(true);
    if (await game(page, (g) => g.assets)) await expect.poll(() => game(page, (g) => g.clubInterior?.people ?? 0), { timeout: 150_000 }).toBeGreaterThanOrEqual(4);
  }

  // Straight in through the doors (x -67, z 18) and the arch (z 14.8) to either side of the walk in from the arch. One after the
  // other: both start on the same spot, and two walkers in the doorway at once shove each other.
  await walk(a, [[-67, 19.5], [-67, 14.2], [-65.7, 13.4]]);
  await walk(b, [[-67, 19.5], [-67, 14.2], [-68.3, 13.4]]);
  for (const page of [a, b]) {
    const s = (await game(page, (g) => g.self))!;
    // Inside the walls (shared world/club-interior.ts LUCERO_IN), past the vestibule.
    expect(s.x).toBeGreaterThan(-73.75);
    expect(s.x).toBeLessThan(-60.25);
    expect(s.z).toBeLessThan(14.8);
    await expect.poll(() => game(page, (g) => g.clubInterior?.built)).toBe(true);
    await expect.poll(() => game(page, (g) => g.clubInterior?.inside)).toBe(true);
    // Each sees the other inside, where the server has them.
    const other = page === a ? b : a;
    const id = await game(other, (g) => g.playerId);
    await expect.poll(async () => (await game(page, (g) => g.remotes)).some((r) => r.id === id && r.z < 14.8 && r.x < -60.25)).toBe(true);
  }
  // Connection drops and long stalls, if any, for the report (a busy runner's software renderer can drop and rejoin).
  for (const [name, page] of [['a', a], ['b', b]] as const) {
    test.info().annotations.push({ type: `page ${name}`, description: (await page.evaluate(() => (window as unknown as { __statusLog: string[] }).__statusLog)).join('; ') });
  }
  expect(errors).toEqual([]);
});
