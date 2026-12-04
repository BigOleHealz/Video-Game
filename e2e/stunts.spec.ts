import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own with the player standing beside a parked car 36 m short of the Airfield South stunt ramp (x -251,
// z -100, pointing north), no traffic, pedestrians or police.
const PORT = 8797;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', DOGS: '0', SPAWN: '-253.4,-66,0', CAR_AT: '-251,-66,0' },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface StuntEvent { ramp: number; result: number; distance: number; cash: number; first: boolean; tally: number; total: number }
interface GameDebug {
  snapshots: number;
  driving: number;
  self: { x: number; y: number; z: number } | null;
  stunt: { last: StuntEvent | null; k: number };
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}
const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

test('a car driven off the Airfield South ramp is judged a clean stunt jump, pays, and the banner shows', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&webgl&time=14&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // Into the car beside us (E again if the first press lands mid-stumble).
  await expect.poll(async () => {
    if ((await game(page, (g) => g.driving)) !== 0) return true;
    await game(page, (g) => g.press('KeyE', true));
    await page.waitForTimeout(100);
    await game(page, (g) => g.press('KeyE', false));
    return false;
  }, { timeout: 30_000, intervals: [2_000] }).toBe(true);
  await page.screenshot({ path: info.outputPath('1-in-the-car.png') });

  // Floor it north along the strip, straight at the ramp, until the server has judged the jump.
  await game(page, (g) => { g.setYaw(0); g.press('KeyW', true); });
  await expect.poll(() => game(page, (g) => g.stunt.last?.result ?? -1), { timeout: 90_000, intervals: [500] }).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('2-after-the-jump.png') });
  const last = (await game(page, (g) => g.stunt.last))!;
  expect(last).toMatchObject({ ramp: 0, result: 0, first: true, tally: 1 });
  expect(last.distance).toBeGreaterThan(14);
  expect(last.cash).toBeGreaterThanOrEqual(100);
  await expect(page.locator('.st')).toContainText('STUNT JUMP');
  expect(errors).toEqual([]);
});
