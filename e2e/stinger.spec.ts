import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A military room of its own where everyone starts on the Stinger lying by the motor pool (BASE_PICKUP_SPOTS[0]), a few
// metres from the tank (MOTOR_POOL_VEHICLES), with no traffic or pedestrians in the way.
const PORT = 8824;
const SERVER = `http://127.0.0.1:${PORT}`;
const PICKUP = { x: -191, z: -138 };
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', SPAWN: `${PICKUP.x},${PICKUP.z},0` }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Car { id: number; x: number; y: number; z: number; yaw: number; model?: number; wrecked: boolean }
interface GameDebug {
  snapshots: number;
  playerId: number;
  self: { x: number; y: number; z: number; vehicle?: number } | null;
  vehicles: Car[];
  driving: number;
  weapon: number;
  owned: number;
  sights: boolean;
  rocketsServed: number;
  seeker: { target: number | null; state: number; incoming: boolean; warning: number };
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  aim(x: number, y: number, z: number): boolean;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&military&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Walks a player to a point, re-steering each step (CI renders a frame or two a second, so no fixed timings). */
async function walkTo(page: Page, at: { x: number; z: number }, within: number, timeout: number): Promise<void> {
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(async () => {
    const s = (await game(page, (g) => g.self))!;
    const d = Math.hypot(at.x - s.x, at.z - s.z);
    await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [at.x - s.x, at.z - s.z]);
    return d;
  }, { timeout, intervals: [200] }).toBeLessThan(within);
  await game(page, (g) => g.press('KeyW', false));
}

test("a Stinger locks onto another player's tank, the crew are warned, and both see the missile", async ({ browser }) => {
  test.setTimeout(420_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  // A first: they spawn on the launcher, pick it up and walk off to about 26 m from the tank (south-west of Barracks B). Only then does B join (a
  // step along from the same spawn) and climb in, so the two never bump into each other on the way.
  await join(a);
  const STINGER = 9;
  await expect.poll(() => game(a, (g) => g.owned & (1 << 9))).not.toBe(0);
  // 4 is the heavy column: each press draws the next carried there (shotgun, RPG, then the Stinger just picked up).
  for (const next of [6, 7, STINGER]) {
    await game(a, (g) => { g.press('Digit4', true); g.press('Digit4', false); });
    await expect.poll(() => game(a, (g) => g.weapon)).toBe(next);
  }
  const tank = (await game(a, (g) => g.vehicles.find((v) => v.model === 6)!))!;
  await walkTo(a, { x: tank.x + 22, z: tank.z + 14 }, 2, 45_000);

  // B climbs into the tank: walk at its middle until within boarding reach (2.4 m past its 3.78 m half-length; the hull
  // stops them at about 5.5 m off an end) and press E until seated.
  await join(b);
  await walkTo(b, tank, 5.9, 45_000);
  // One press at a time, each given long enough to show (the first frame in the seat can hold a software-rendered page
  // for many seconds), so a slow page never gets a second press that climbs straight back out.
  for (let i = 0; i < 4 && (await game(b, (g) => g.driving)) === 0; i++) {
    await game(b, (g) => g.press('KeyE', true));
    await b.waitForTimeout(100);
    await game(b, (g) => g.press('KeyE', false));
    await expect.poll(() => game(b, (g) => g.driving), { timeout: 20_000 }).not.toBe(0).catch(() => undefined);
  }
  expect(await game(b, (g) => g.driving)).not.toBe(0);
  expect(await game(b, (g) => g.seeker.warning)).toBe(0);

  // A aims down the Stinger at the tank's middle.
  const aim = () => a.evaluate((t) => {
    const g = (window as unknown as { __game: GameDebug }).__game;
    g.sights = true;
    g.aim(t.x, t.y + 1, t.z);
  }, tank);
  // The seeker locks, and B's warning goes from LOCK WARNING to LOCKED, from the server's word.
  await expect.poll(async () => {
    await aim();
    return game(b, (g) => g.seeker.warning);
  }, { timeout: 30_000, intervals: [300] }).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => {
    await aim();
    return game(b, (g) => g.seeker.warning);
  }, { timeout: 30_000, intervals: [300] }).toBe(2);
  await expect.poll(async () => {
    await aim();
    return game(a, (g) => g.seeker.state);
  }, { timeout: 15_000, intervals: [300] }).toBe(2);

  // A fires: both clients get the missile from the server, and B is warned it's tracking them.
  const served = await game(b, (g) => g.rocketsServed);
  await game(a, (g) => g.press('Mouse0', true));
  await a.waitForTimeout(300);
  await game(a, (g) => g.press('Mouse0', false));
  await expect.poll(() => game(b, (g) => g.rocketsServed), { timeout: 15_000 }).toBeGreaterThan(served);
  expect(errors).toEqual([]);
});
