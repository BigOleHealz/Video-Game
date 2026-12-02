import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life. Players start in the avenue facing -z, and one timid
// dog is tied up 8 m in front of them, side on (DOG_AT), so it stays put for the shot.
const PORT = 8825;
const SERVER = `http://127.0.0.1:${PORT}`;
const DOG = { x: -2, z: 2 };
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', POLICE: '0', MARINE: '0', SPAWN: '-2,10,0', DOG_AT: `${DOG.x},${DOG.z},${-Math.PI / 2}` },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface DogState {
  id: number;
  x: number;
  y: number;
  z: number;
  health: number;
}

interface GameDebug {
  playerId: number;
  snapshots: number;
  dogs: DogState[];
  dogsDrawn: number;
  press(code: string, down: boolean): void;
  aim(x: number, y: number, z: number): boolean;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('both players see the dog, and when one shoots it dead both see it die', async ({ browser }) => {
  test.setTimeout(180_000);
  const viewport = { width: 480, height: 270 };
  const open = async () => {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    return context.newPage();
  };
  const a = await open();
  const b = await open();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  // Both get the dog in the snapshot, where it was tied up, alive, and draw it.
  for (const page of [a, b]) {
    await expect.poll(() => game(page, (g) => g.dogs.length)).toBe(1);
    const d = await game(page, (g) => g.dogs[0]!);
    expect(Math.hypot(d.x - DOG.x, d.z - DOG.z)).toBeLessThan(0.5);
    expect(d.health).toBeGreaterThan(0);
    await expect.poll(() => game(page, (g) => g.dogsDrawn)).toBe(1);
  }

  // A aims at its body as A draws it and fires short bursts until B sees it dead.
  await expect
    .poll(
      async () => {
        await game(a, (g) => {
          const d = g.dogs[0];
          if (d && d.health > 0) g.aim(d.x, d.y + 0.38, d.z);
        });
        await game(a, (g) => g.press('Mouse0', true));
        await a.waitForTimeout(150);
        await game(a, (g) => g.press('Mouse0', false));
        return game(b, (g) => g.dogs[0]?.health ?? -1);
      },
      { timeout: 60_000, intervals: [300] },
    )
    .toBe(0);
  await expect.poll(() => game(a, (g) => g.dogs[0]?.health ?? -1)).toBe(0);
  expect(errors).toEqual([]);
});
