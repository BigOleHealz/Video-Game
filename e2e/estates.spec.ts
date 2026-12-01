import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic or pedestrians, police off (an alarm would bring officers into the test), and players
// start in Casa Luma's motor court on Lantern Point, a few metres east of its front door (x -25, z -409.7), facing it
// (yaw 0 looks down -z, so pi/2 looks west). The house is walk-in: no Use at the door.
const PORT = 8794;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '-21.5,-409.7,1.5708' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number; vx: number; vz: number } | null;
  estateRoom: string | null;
  estateInteriors: string[];
  estates: { safes: { phase: string; cracker: number; progress: number }[] } | null;
  cash: number;
  shownRemotes: number[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

/**
 * Walks to within `reach` metres of a point, steering at it as it goes, and comes to a stop there. On a slow runner a frame
 * can carry the player most of a metre past the point before the key is let go, so it checks where they stopped and walks
 * back (at a walk, Alt) until they stand within `reach`.
 */
async function walkTo(page: Page, x: number, z: number, reach = 1): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const walk = attempt > 0;
    if (walk) await game(page, (g) => g.press('AltLeft', true));
    await game(page, (g) => g.press('KeyW', true));
    await expect
      .poll(
        async () => {
          const s = (await game(page, (g) => g.self))!;
          await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
          return Math.hypot(s.x - x, s.z - z);
        },
        { timeout: 90_000, intervals: [100] },
      )
      .toBeLessThan(reach);
    await game(page, (g) => g.press('KeyW', false));
    if (walk) await game(page, (g) => g.press('AltLeft', false));
    await expect.poll(async () => { const s = (await game(page, (g) => g.self))!; return Math.hypot(s.vx, s.vz); }, { timeout: 30_000, intervals: [100] }).toBeLessThan(0.05);
    const s = (await game(page, (g) => g.self))!;
    if (Math.hypot(s.x - x, s.z - z) < reach) return;
    expect(attempt, `stopped ${Math.hypot(s.x - x, s.z - z).toFixed(2)} m from (${x}, ${z})`).toBeLessThan(3);
  }
}

const tapUse = async (page: Page): Promise<void> => {
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(120);
  await game(page, (g) => g.press('KeyE', false));
};

test('a player walks into Casa Luma, cracks its safe and is paid, and walks out to the court', async ({ browser }) => {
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
  const idA = await join(a);
  await join(b);
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);

  // Casa Luma's interior is built as A comes near; A walks in through the front door into the hall, round the study's
  // west wall and in by its door (shared/estates/casa-luma.ts), without pressing anything. B, outside, still sees A.
  await expect.poll(() => game(a, (g) => g.estateInteriors)).toContain('casa');
  await walkTo(a, -24, -409.7, 0.8);
  await walkTo(a, -27.5, -409.7, 0.8);
  await expect.poll(() => game(a, (g) => g.estateRoom)).toBe('casa');
  await walkTo(a, -32.5, -409.7, 0.8);
  await walkTo(a, -32.5, -402.8, 0.8);
  // Through the study door, past the end of the desk.
  await walkTo(a, -30.3, -402.8, 0.8);
  await walkTo(a, -30.3, -401.5, 0.8);
  expect(await game(b, (g) => g.shownRemotes)).toContain(idA);

  // The safe's pad by the study's east wall, then keep still at the dial.
  const cash = await game(a, (g) => g.cash);
  await walkTo(a, -26.15, -401.5, 0.8);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.estates?.safes[1]?.cracker)).toBe(idA);
  await expect.poll(() => game(a, (g) => g.estates?.safes[1]?.phase), { timeout: 60_000 }).toBe('empty');
  await expect.poll(() => game(a, (g) => g.cash)).toBe(cash + 600);
  // B gets the safes too.
  await expect.poll(() => game(b, (g) => g.estates?.safes[1]?.phase)).toBe('empty');

  // Back out the way A came, through the front door onto the motor court.
  await walkTo(a, -30.3, -401.5, 0.8);
  await walkTo(a, -30.3, -402.8, 0.8);
  await walkTo(a, -32.5, -402.8, 0.8);
  await walkTo(a, -32.5, -409.7, 0.8);
  await walkTo(a, -21.5, -409.7, 0.8);
  await expect.poll(() => game(a, (g) => g.estateRoom)).toBeNull();
  expect(errors).toEqual([]);
});
