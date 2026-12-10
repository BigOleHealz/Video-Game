import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own with no traffic, so nothing runs the walker down on the way to the promenade.
const PORT = 8791;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed after the test even when it fails: a page left open keeps software-rendering the bay and
// starves the next spec on the same runner (market.spec then never got its first snapshot).
let context: BrowserContext | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await context?.close();
  server?.kill('SIGTERM');
});

interface Pose { x: number; y: number; z: number }
interface GameDebug {
  snapshots: number;
  self: (Pose & { mode?: number; vehicle: number }) | null;
  visual: Pose | null;
  driving: number;
  vehicles: { id: number; x: number; z: number; model?: number }[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const MODE_SWIM = 1;

async function steer(page: Page, x: number, z: number): Promise<number> {
  const s = (await game(page, (g) => g.self))!;
  await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
  return Math.hypot(s.x - x, s.z - z);
}

test('walks off the promenade into the bay, swims to a cruiser, boards it and sails off without a snapback', async ({ browser }) => {
  test.setTimeout(240_000);
  context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // The first cruiser is moored bow east off the south seawall, near its east end (the mainland's edges are x = 43
  // and z = 76; the spawn is on avenue 0's east sidewalk at z 36).
  const boat = (await game(page, (g) => g.vehicles.find((v) => v.model === 1)))!;
  expect(boat).toBeTruthy();

  // Down the spawn's sidewalk past the last cross street (z 61) to the south promenade, then on over the south seawall
  // west of the moorings: pushing against the parapet vaults it. (East of x 43, street 61 runs on onto the Mudshark
  // Tunnel's portal island, so the bay is to the south here.)
  await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(() => steer(page, 6.5, 61), { timeout: 60_000, intervals: [100] }).toBeLessThan(2);
  await expect.poll(async () => { await steer(page, 6.5, 95); return (await game(page, (g) => g.self))!.mode ?? 0; }, { timeout: 90_000, intervals: [100] }).toBe(MODE_SWIM);
  // Out clear of both moored cruisers' sterns before turning east along them.
  await expect.poll(() => steer(page, 6.5, 90), { timeout: 60_000, intervals: [100] }).toBeLessThan(2);
  await game(page, (g) => g.press('ShiftLeft', false));

  // East past them, round clear of her bow, alongside her starboard (open water) side, then climb aboard.
  await expect.poll(() => steer(page, boat.x + 9, boat.z + 4), { timeout: 60_000, intervals: [100] }).toBeLessThan(1.5);
  await expect.poll(() => steer(page, boat.x + 2, boat.z + 3), { timeout: 60_000, intervals: [100] }).toBeLessThan(1.5);
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(150);
  await game(page, (g) => g.press('KeyE', false));
  await expect.poll(() => game(page, (g) => g.driving), { timeout: 10_000 }).toBe(boat.id);

  // Full ahead with a touch of starboard helm, south away from the wall. The drawn hull never jumps off the prediction.
  await game(page, (g) => g.press('KeyW', true));
  await game(page, (g) => g.press('KeyD', true));
  // At least 6 s of sailing, and on until the cruiser is well clear of its mooring: on a starved runner the page draws
  // (and so sends input) only a few frames a second, and 6 s of wall time once sailed it just 8 m.
  let worst = 0;
  const from = Date.now();
  for (let far = 0; Date.now() - from < 6_000 || (far < 15 && Date.now() - from < 30_000); ) {
    const [s, v, at] = await game(page, (g) => [g.self, g.visual, g.vehicles.find((c) => c.id === g.driving)] as const);
    if (s && v) worst = Math.max(worst, Math.hypot(s.x - v.x, s.z - v.z));
    if (at) far = Math.hypot(at.x - boat.x, at.z - boat.z);
    await page.waitForTimeout(100);
  }
  await game(page, (g) => g.press('KeyD', false));
  await game(page, (g) => g.press('KeyW', false));
  const moved = (await game(page, (g) => g.vehicles.find((v) => v.model === 1 && v.x > 0)))!;
  const sailed = await game(page, (g) => g.vehicles);
  const mine = sailed.find((v) => v.id === boat.id)!;
  expect(Math.hypot(mine.x - boat.x, mine.z - boat.z)).toBeGreaterThan(15);
  expect(moved).toBeTruthy();
  expect(worst).toBeLessThan(0.3);
  expect(errors).toEqual([]);
});
