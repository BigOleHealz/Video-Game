import { spawn, type ChildProcess } from 'node:child_process';
import { TOWERS } from '../packages/shared/src/towers/geometry';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own (no traffic or pedestrians on the sidewalk, no extra players for the other specs to count).
const PORT = 8793;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail: pages left open keep software-rendering and starve the next spec on the runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close();
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  towerRoom: string | null;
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
 * Walks to within `reach` metres of a point, steering at it as it goes. With `until`, steers at (x, z) but stops within
 * `reach` of `until` instead (for a point behind a wall, so the wall stops the walk).
 */
async function walkTo(page: Page, x: number, z: number, reach = 1, until?: { x: number; z: number }): Promise<void> {
  await game(page, (g) => g.press('KeyW', true));
  const stop = until ?? { x, z };
  // The last positions polled, for the failure message: circling the target (a lagging page overshooting) and pressing on
  // something in the way look the same in one final position (CI once: stuck 1 m short of the lift-out spot for 90 s).
  const trail: string[] = [];
  let walking = false;
  let best = Infinity;
  let stalled = 0;
  await expect
    .poll(
      async () => {
        const s = (await game(page, (g) => g.self))!;
        trail.push(`${s.x.toFixed(2)},${s.z.toFixed(2)}`);
        if (trail.length > 12) trail.shift();
        const left = Math.hypot(s.x - stop.x, s.z - stop.z);
        // Close in at walking pace: at a run a lagging page steers late and orbits the point about a metre out (CI: twelve
        // polls circling (-7.5, -27.75) at 1.0-1.2 m for 90 s). If it still isn't closing in, stop, face it, then go again.
        const near = left < reach + 2;
        if (near !== walking) {
          walking = near;
          await game(page, near ? (g) => g.press('AltLeft', true) : (g) => g.press('AltLeft', false));
        }
        best = Math.min(best, left);
        stalled = left > best - 0.05 ? stalled + 1 : 0;
        if (near && stalled >= 8) {
          await game(page, (g) => g.press('KeyW', false));
          await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
          await page.waitForTimeout(400);
          await game(page, (g) => g.press('KeyW', true));
          stalled = 0;
          best = Infinity;
          return left;
        }
        await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
        return left;
      },
      { timeout: 90_000, intervals: [100] },
    )
    .toBeLessThan(reach)
    .catch(async (e: Error) => {
      const s = (await game(page, (g) => g.self))!;
      await game(page, (g) => g.press('AltLeft', false));
      throw new Error(`stuck at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) on the way to (${x}, ${z}); last polls ${trail.join(' ')}\n${e.message}`);
    });
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('AltLeft', false));
}

const tapUse = async (page: Page): Promise<void> => {
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(120);
  await game(page, (g) => g.press('KeyE', false));
};

test('a player goes into Hotel Maravela, rides the lift, and comes back down; the other cannot see them upstairs', async ({ browser }) => {
  // CI's software-rendered runners take 3-4x what a laptop does on this walk (3.0 min against 0.9), so the budget is 6 minutes;
  // the laps below show where the time went if it still runs out.
  test.setTimeout(360_000);
  const t0 = Date.now();
  const lap = (what: string) => console.log(`[towers +${Math.round((Date.now() - t0) / 1000)}s] ${what}`);
  const viewport = { width: 480, height: 270 };
  for (let i = 0; i < 2; i++) contexts.push(await browser.newContext({ viewport }));
  const a = await contexts[0]!.newPage();
  const b = await contexts[1]!.newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  const [idA] = await Promise.all([join(a), join(b)]);
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);

  // The hotel's street door is a walk-in doorway on avenue 0's sidewalk (shared/towers TOWERS[0].door); the lobby is the
  // real ground floor, so the other player still sees us there.
  // Square up on the doorway's axis outside, walk straight through it into the lobby, and only then turn for the
  // middle of the lobby. Stopping "within 0.8 m" of the doorway let a lagging page stop beside it on the sidewalk, and
  // the diagonal from there ran into the facade north of the door and slid up it (at 6x CPU throttling, stuck at
  // (-8.68, -24.00) against the wall for the whole 90 s).
  await walkTo(a, -6, -27.75, 1.5);
  await walkTo(a, -7.5, -27.75, 0.6);
  await walkTo(a, -11, -27.75, 0.8);
  await walkTo(a, -13, -24, 1.2);
  await expect.poll(() => game(a, (g) => g.towerRoom)).toBeNull();
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);

  // The lift core is in the lobby's south-west corner; one ride goes to floor 18, where only the other player is hidden.
  // Waypoints come from the tower's own data: hard-coded ones went stale when #523 moved the core for the wider stair,
  // and the walk ran into the core's side.
  const hotel = TOWERS.find((t) => t.id === 'maravela')!;
  // First square up in front of the core's doors, 1.6 m out from its north face: from there the walk at the doors meets
  // that face. Stopping within 1 m of the lift-out spot (1 m out) let a lagging page overrun past the core's corner and
  // down its side, and the walk at the doors then pushed on the side wall (CI: stuck at (-21.82, -22.26), beside the
  // west wall, for 90 s).
  lap('in the lobby');
  await walkTo(a, hotel.lift.x, hotel.core.z0 - 1.6, 0.6);
  lap('square to the core');
  // Then walk at a point inside the core, just behind its doors, and let its wall stop us on the lift's spot. Stopping on
  // an open-floor target overshot: each check waits on a software-rendered frame (about a second on CI), so a player
  // released "within 0.5 m" had walked on to 1.5 m. Walking into the wall slides along it to the doors and can't overshoot.
  await walkTo(a, hotel.lift.x, hotel.core.z0 + 1, 0.8, hotel.lift);
  await expect.poll(async () => { const s = (await game(a, (g) => g.self))!; return Math.hypot(s.x - hotel.lift.x, s.z - hotel.lift.z); }).toBeLessThan(hotel.lift.radius);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.towerRoom)).toBe('maravela:18');
  lap('on floor 18');
  await expect.poll(() => game(b, (g) => g.shownRemotes)).not.toContain(idA);

  // Two more rides (you step out in front of the lift): the penthouse, then back down to the lobby.
  for (const next of ['maravela:41', null]) {
    await tapUse(a);
    await expect.poll(() => game(a, (g) => g.towerRoom)).toBe(next);
  }
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);
  expect(errors).toEqual([]);
});
