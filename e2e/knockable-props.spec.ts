import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life. Players start on Harbor Key beach beside a car parked
// facing east (yaw -π/2) at the first sunbed set (shared/props: loungers 0 and 1 and umbrella 2, about x 68.4, z -272).
const PORT = 8807;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', SPAWN: '58,-270,0', CAR_AT: '58,-272.4,-1.5708' },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number; vehicle?: number } | null;
  props: { down: number; moving: number; knocked: number[]; standing: number };
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('a car drives through the beach sunbeds: they go flying for both players and come to rest', async ({ browser }) => {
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

  // Every sunbed stands for both on joining.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.props.knocked.length)).toBe(0);
  const total = await game(a, (g) => g.props.standing);
  expect(total).toBeGreaterThan(60);

  // A gets in and floors it east into the first set.
  await game(a, (g) => g.press('KeyE', true));
  await a.waitForTimeout(100);
  await game(a, (g) => g.press('KeyE', false));
  await expect.poll(() => game(a, (g) => g.self?.vehicle ?? 0)).toBeGreaterThan(0);
  await game(a, (g) => g.press('KeyW', true));
  await expect.poll(() => game(a, (g) => g.props.knocked.filter((id) => id <= 2).length), { timeout: 20_000, intervals: [200] }).toBeGreaterThan(0);
  await game(a, (g) => g.press('KeyW', false));

  // The server knocked the same ones over, and B (who never touched them) sees them down and tumbling, then at rest.
  const knockedA = await game(a, (g) => g.props.knocked.filter((id) => id <= 2).sort());
  await expect.poll(() => game(b, (g) => g.props.knocked.filter((id) => id <= 2).sort())).toEqual(knockedA);
  await expect.poll(() => game(b, (g) => g.props.down)).toBeGreaterThan(0);
  await expect.poll(() => game(b, (g) => g.props.moving), { timeout: 20_000 }).toBe(0);
  // A's prediction and the server agree (nothing A knocked was stood back up).
  expect(await game(a, (g) => g.props.knocked.filter((id) => id <= 2).sort())).toEqual(knockedA);
  expect(errors).toEqual([]);
});

test('a lamp post past the first bridge falls where it was hit, with nothing left standing there, and dents the car by speed', async ({ browser }) => {
  test.setTimeout(180_000);
  // The sunbed test's two pages would still be rendering: close them, so this page's load doesn't queue behind them on a CI runner.
  await Promise.all(contexts.splice(0).map((c) => c.close().catch(() => undefined)));
  // Its own world: a car parked on the curb lane 13 m short of street lamp 38 (-5.6, -239), facing it, 0.6 m off the lamp's line:
  // a palm now stands solid at (-6.6, -229) and the car's left side must clear it while its right-hand side still meets the lamp.
  // Lamps over the bridges come earlier in the layout's list, so this one's prop id and its drawn instance used to disagree.
  const port = 8811;
  const lampServer = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', SPAWN: '-3.5,-226,0', CAR_AT: '-5,-226,0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // The server's output and the page's console, printed if joining fails.
  let log = '';
  lampServer.stdout?.on('data', (d: Buffer) => { log += d.toString(); });
  lampServer.stderr?.on('data', (d: Buffer) => { log += d.toString(); });
  try {
    const url = `http://127.0.0.1:${port}`;
    await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
    const context = await browser.newContext({ viewport: { width: 480, height: 270 } });
    contexts.push(context);
    const a = await context.newPage();
    const errors: string[] = [];
    a.on('pageerror', (e) => errors.push(e.message));
    a.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log += `[page ${m.type()}] ${m.text()}\n`; });
    await a.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
    await expect.poll(() => a.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2).catch((e: Error) => {
      throw new Error(`${e.message}\nserver exited: ${lampServer.exitCode}\n${log.slice(-3000)}`);
    });
    type LampDebug = GameDebug & { lampStanding(x: number, z: number): boolean; vehicles: { id: number; health: number }[] };
    const lamp = (page: Page) => page.evaluate(() => (window as unknown as { __game: LampDebug }).__game.lampStanding(-5.6, -239));
    expect(await lamp(a)).toBe(true);
    await game(a, (g) => g.press('KeyE', true));
    await a.waitForTimeout(100);
    await game(a, (g) => g.press('KeyE', false));
    await expect.poll(() => game(a, (g) => g.self?.vehicle ?? 0)).toBeGreaterThan(0);
    const car = (await game(a, (g) => g.self?.vehicle ?? 0));
    await game(a, (g) => g.press('KeyW', true));
    await expect.poll(() => game(a, (g) => g.props.knocked.length), { timeout: 20_000, intervals: [200] }).toBeGreaterThan(0);
    await game(a, (g) => g.press('KeyW', false));
    // Nothing is drawn standing where the lamp was, once the fallen one has toppled.
    await expect.poll(() => lamp(a), { timeout: 10_000 }).toBe(false);
    // The car took damage from it (the server's, in the snapshot).
    await expect.poll(() => a.evaluate((id) => (window as unknown as { __game: LampDebug }).__game.vehicles.find((v) => v.id === id)?.health ?? 250, car)).toBeLessThan(250);
    expect(errors).toEqual([]);
  } finally {
    lampServer.kill('SIGTERM');
  }
});
