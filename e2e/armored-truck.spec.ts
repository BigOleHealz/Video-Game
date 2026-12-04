import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// The cash truck gets a world of its own: no traffic, pedestrians or police, the first truck leaving the bank two seconds
// in and stopping at once with its doors open (TRUCK_OPEN), so the test is the grab and what the other player sees. The
// stop, the breach and the payout are covered by the server's unit tests. Players start on the street behind the bank's
// loading bay, where the truck pulls out (shared armored-truck.ts TRUCK_STOPS[0]).
const PORT = 8872;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', TRUCK_FIRST: '2', TRUCK_OPEN: '1', SPAWN: '-7,-184,3.1416' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface TruckDebug {
  state: { phase: number; vehicle: number; bags: number; carriers: { id: number; value: number }[]; you: { carrying: number; grabbing: number } } | null;
  prompt: { action: string | null; detail: string } | null;
  doors: number;
  drawn: boolean;
  why: { shown: boolean; cab: boolean };
  carriers: number;
  car: { x: number; y: number; z: number; yaw: number } | null;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  cash: number;
  truck: TruckDebug;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  truckGrab(): void;
}

const OPEN = 3;
/** Where to stand to grab: past the rear doors' face (shared TRUCK_DOOR_BACK, 2.7 m behind the truck's middle). */
const GRAB_AT = 2.7 + 1.0;

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Walks to within `reach` of (x, z), steering at it each poll, slowing for the last few metres. */
async function walkTo(page: Page, x: number, z: number, reach: number): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(([tx, tz, near]) => {
          const g = (window as unknown as { __game: GameDebug }).__game;
          const s = g.self;
          if (!s) return 999;
          const away = Math.hypot(s.x - tx!, s.z - tz!);
          g.press('AltLeft', away < 4);
          g.setYaw(Math.atan2(-(tx! - s.x), -(tz! - s.z)));
          g.press('KeyW', away >= near!);
          return away;
        }, [x, z, reach]),
      { timeout: 90_000, intervals: [100] },
    )
    .toBeLessThan(reach);
  await game(page, (g) => {
    g.press('KeyW', false);
    g.press('AltLeft', false);
  });
}

test('a player grabs a cash bag from the open truck and is paid at once, and the other player sees the truck lighter', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await join(a);
  await join(b);

  // Both see the truck out, open, with its bags, and draw it.
  for (const page of [a, b]) {
    await expect.poll(() => game(page, (g) => g.truck.state?.phase ?? -1), { timeout: 60_000 }).toBe(OPEN);
    await expect.poll(() => game(page, (g) => !!g.truck.car && !!g.self)).toBe(true);
    // Facing it (Low draws only the cars in view), drawn once the truck's model has loaded (the doors never ride a stand-in).
    await game(page, (g) => {
      const c = g.truck.car!;
      const s = g.self!;
      g.setYaw(Math.atan2(-(c.x - s.x), -(c.z - s.z)));
    });
    await expect
      .poll(() => game(page, (g) => g.truck.drawn), { timeout: 90_000 })
      .toBe(true)
      .catch(async (e: Error) => {
        throw new Error(`${e.message}\nwhy ${JSON.stringify(await game(page, (g) => g.truck.why))}`);
      });
  }
  const car = (await game(a, (g) => g.truck.car))!;
  const bags = (await game(a, (g) => g.truck.state!.bags))!;
  expect(bags).toBe(6);

  // To the open back and grab one: a timed grab, then the bag's cash is A's at once (no drop-off).
  await walkTo(a, car.x + Math.sin(car.yaw) * GRAB_AT, car.z + Math.cos(car.yaw) * GRAB_AT, 0.9);
  await expect
    .poll(() => game(a, (g) => g.truck.prompt?.action ?? null))
    .toBe('grab')
    .catch(async (e: Error) => {
      throw new Error(`${e.message}\nplayer at ${JSON.stringify(await game(a, (g) => g.self))}, truck ${JSON.stringify(car)}, prompt ${JSON.stringify(await game(a, (g) => g.truck.prompt))}`);
    });
  expect(await game(a, (g) => g.truck.doors)).toBeGreaterThan(0.9);
  const cash = await game(a, (g) => g.cash);
  await game(a, (g) => g.truckGrab());
  await expect.poll(() => game(a, (g) => g.cash)).toBe(cash + 500);
  expect(await game(a, (g) => g.truck.state?.you.carrying ?? -1)).toBe(0);

  // B is told: one fewer bag in the truck, and nobody carries one.
  await expect.poll(() => game(b, (g) => g.truck.state?.bags ?? -1)).toBe(bags - 1);
  expect(await game(b, (g) => g.truck.carriers)).toBe(0);
  // Empty-handed still: A can grab the next one straight away.
  await expect.poll(() => game(a, (g) => g.truck.prompt?.action ?? 'none')).toBe('grab');
});
