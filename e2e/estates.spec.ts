import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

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
  estates: { safes: { phase: string; cracker: number; dial: number }[]; you: { dialTarget: number } } | null;
  estateDial: { open: boolean; value: number };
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
 * Walks to within `reach` metres of a point and comes to a stop there. The steering runs in the page, once a frame, so it
 * lets go of W on the frame the player comes within reach: steered from the test, each look and key press is a round trip
 * that a slow runner (two clients in software WebGL, a couple of frames a second) answers a frame or more late, and the
 * player swung past the point each way for good. The last few metres are at a walk (Alt), well under `reach` a frame even
 * at two frames a second. If they still slide out of reach, it walks back the same way.
 */
async function walkTo(page: Page, x: number, z: number, reach = 1): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const end = await page.evaluate(
      ([x, z, reach, walkAll]) =>
        new Promise<{ ok: boolean; x: number; z: number; room: string | null }>((resolve) => {
          const g = (window as unknown as { __game: GameDebug }).__game;
          const start = performance.now();
          let walking = false;
          const gait = (walk: boolean) => {
            if (walk !== walking) g.press('AltLeft', (walking = walk));
          };
          const done = (ok: boolean, s: { x: number; z: number } | null) => {
            g.press('KeyW', false);
            gait(false);
            resolve({ ok, x: s?.x ?? NaN, z: s?.z ?? NaN, room: g.estateRoom });
          };
          const frame = () => {
            const s = g.self;
            if (s) {
              const d = Math.hypot(x! - s.x, z! - s.z);
              if (d < reach!) return done(true, s);
              if (performance.now() - start > 90_000) return done(false, s);
              g.setYaw(Math.atan2(-(x! - s.x), -(z! - s.z)));
              gait(walkAll === 1 || d < 3);
              g.press('KeyW', true);
            }
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
      [x, z, reach, attempt > 0 ? 1 : 0],
    );
    expect(end.ok, `walking to (${x}, ${z}): stalled at (${end.x.toFixed(2)}, ${end.z.toFixed(2)}) in ${end.room ?? 'no room'}`).toBe(true);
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

/**
 * Works the dial that came up with Use, like a player: A and D turn it (Shift for fives) to the number the safe is listening
 * for, and E tries it. Each number waits for the server to move the dial on (or open the safe) before the next.
 */
async function crackDial(page: Page, index: number, shot?: (step: number) => Promise<void>): Promise<void> {
  await expect.poll(() => game(page, (g) => g.estateDial.open)).toBe(true);
  for (let step = 0; step < 3; step++) {
    const progress = () => page.evaluate((i) => { const s = (window as unknown as { __game: GameDebug }).__game.estates!.safes[i]!; return s.dial + (s.phase === 'empty' ? 10 : 0); }, index);
    const found = await progress();
    const target = await game(page, (g) => g.estates!.you.dialTarget);
    expect(target).toBeGreaterThanOrEqual(0);
    if (shot) await shot(step);
    let value = await game(page, (g) => g.estateDial.value);
    while (value !== target) {
      const forward = (target - value + 100) % 100;
      const by = forward <= 50 ? forward : 100 - forward;
      const key = forward <= 50 ? 'KeyD' : 'KeyA';
      if (by >= 5) await page.keyboard.press(`Shift+${key}`);
      else await page.keyboard.press(key);
      value = await game(page, (g) => g.estateDial.value);
    }
    await page.keyboard.press('KeyE');
    await expect.poll(progress, { timeout: 30_000 }).toBeGreaterThan(found);
  }
}

test('a player walks into Casa Luma, cracks its safe and is paid, and walks out to the court', async ({ browser }) => {
  // CI's software-rendered runners take 3-4x what a laptop does on this walk (4.0 min against 1.2), so the budget is 7 minutes;
  // the laps below show where the time went if it still runs out.
  test.setTimeout(420_000);
  const t0 = Date.now();
  const lap = (what: string) => console.log(`[estates +${Math.round((Date.now() - t0) / 1000)}s] ${what}`);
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
  const [idA] = await Promise.all([join(a), join(b)]);
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);

  // Casa Luma's interior is built as A comes near; A walks in through the front door into the hall, round the study's
  // west wall and in by its door (shared/estates/casa-luma.ts), without pressing anything. B, outside, still sees A.
  await expect.poll(() => game(a, (g) => g.estateInteriors)).toContain('casa');
  await walkTo(a, -28, -409.7, 0.8);
  lap('at the front door');
  await expect.poll(() => game(a, (g) => g.estateRoom)).toBe('casa');
  await walkTo(a, -32.5, -409.7, 0.8);
  // South down the great room's east side to the study door (x -31, z -402.1..-400.5), lined up with the aisle between
  // the desk and the reading chair.
  await walkTo(a, -32.5, -401.3, 0.8);
  lap('at the study door');
  expect(await game(b, (g) => g.shownRemotes)).toContain(idA);

  // Straight east through the door and down the aisle to the safe's pad by the study's east wall, then keep still at the dial.
  const cash = await game(a, (g) => g.cash);
  await walkTo(a, -26.15, -401.4, 0.8);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.estates?.safes[1]?.cracker)).toBe(idA);
  lap('at the safe');
  await crackDial(a, 1);
  lap('dial cracked');
  await expect.poll(() => game(a, (g) => g.estates?.safes[1]?.phase), { timeout: 60_000 }).toBe('empty');
  await expect.poll(() => game(a, (g) => g.estateDial.open)).toBe(false);
  await expect.poll(() => game(a, (g) => g.cash)).toBe(cash + 600);
  // B gets the safes too.
  await expect.poll(() => game(b, (g) => g.estates?.safes[1]?.phase)).toBe('empty');

  // Back out the way A came, through the front door onto the motor court.
  await walkTo(a, -32.5, -401.3, 0.8);
  await walkTo(a, -32.5, -409.7, 0.8);
  await walkTo(a, -21.5, -409.7, 0.8);
  await expect.poll(() => game(a, (g) => g.estateRoom)).toBeNull();
  expect(errors).toEqual([]);
});
