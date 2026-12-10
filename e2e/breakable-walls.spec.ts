import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life. Players start on the middle street at Lantern Point
// beside the Humvee (model 5) parked facing south (yaw π) at Casa Luma's travertine street wall (shared/estates/casa-luma.ts CASA_WALLS,
// z -429), with about 36 m of run-up. 12 m was too little: it broke the wall at ~7 m/s, just over the threshold, and a software-rendered
// page that stalls for over a second (QUIET_STEP_TICKS) leaves the server coasting it on stand-in inputs, so it hit at 4-6 m/s,
// didn't break the wall, and A's predicted break never reached B. With 36 m it hits at ~14 m/s even through a stall.
const PORT = 8823;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', SPAWN: '-48,-466,0', CAR_AT: '-45,-467,3.14159,5' },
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
  walls: { broken: number[]; panels: number; views: { down: number; blocks: number; moving: number }[] };
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('a Humvee floored across the street smashes through the mansion wall for both players, and its blocks come to rest', async ({ browser }) => {
  test.setTimeout(240_000);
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

  // The whole wall stands for both on joining.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.walls.broken.length)).toBe(0);
  expect(await game(a, (g) => g.walls.panels)).toBeGreaterThan(40);

  // A gets in and floors it south into the wall.
  await game(a, (g) => g.press('KeyE', true));
  await a.waitForTimeout(100);
  await game(a, (g) => g.press('KeyE', false));
  await expect.poll(() => game(a, (g) => g.self?.vehicle ?? 0)).toBeGreaterThan(0);
  await game(a, (g) => g.press('KeyW', true));
  // Two software-rendered pages on one runner can run A's prediction (and so its inputs) well below real time: give the run-up time.
  await expect.poll(() => game(a, (g) => g.walls.broken.length), { timeout: 60_000, intervals: [250] }).toBeGreaterThan(0);
  await a.waitForTimeout(1500);
  await game(a, (g) => g.press('KeyW', false));

  // The server broke the same panels, and B (who never touched it) sees them down, thrown as blocks that come to rest.
  const brokenA = await game(a, (g) => [...g.walls.broken].sort((x, y) => x - y));
  await expect.poll(() => game(b, (g) => [...g.walls.broken].sort((x, y) => x - y))).toEqual(brokenA);
  await expect.poll(() => game(b, (g) => g.walls.views.reduce((n, v) => n + v.down, 0))).toBe(brokenA.length);
  await expect.poll(() => game(b, (g) => g.walls.views.reduce((n, v) => n + v.moving, 0)), { timeout: 20_000 }).toBe(0);
  // A's prediction and the server agree (nothing A broke was stood back up), and A went through: past the wall line.
  expect(await game(a, (g) => [...g.walls.broken].sort((x, y) => x - y))).toEqual(brokenA);
  await expect.poll(() => game(a, (g) => g.self?.z ?? -999)).toBeGreaterThan(-428);
  expect(errors).toEqual([]);
});
