import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// A world of its own: no traffic or pedestrians, everyone spawning beside a parked four-door (CAR_AT), so nobody has to
// walk to it through whatever is on the street.
const PORT = 8812;
const SERVER = `http://127.0.0.1:${PORT}`;
const CAR = { x: 2.5, z: 37 };
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', POLICE: '0', CAR_AT: `${CAR.x},${CAR.z},0`, SPAWN: `${CAR.x - 2},${CAR.z + 0.6},0` }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close();
  server?.kill('SIGTERM');
});

interface Car { id: number; x: number; z: number; yaw: number; speed: number; wrecked: boolean }
interface Remote { id: number; x: number; z: number; driveBy?: number; vehicle: number; seat?: number }
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number; vehicle?: number; seat?: number } | null;
  remotes: Remote[];
  vehicles: Car[];
  health: number;
  driving: number;
  aiming: boolean;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  setPitch(pitch: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

/** Taps E until `done` (Use is ignored mid-stumble, and a tap while seated gets out, so never once it's done). */
async function useUntil(page: Page, done: () => Promise<boolean>, timeout: number): Promise<void> {
  await expect.poll(async () => {
    if (await done()) return true;
    await game(page, (g) => g.press('KeyE', true));
    await page.waitForTimeout(100);
    await game(page, (g) => g.press('KeyE', false));
    return false;
  }, { timeout, intervals: [2_500] }).toBe(true);
}

test('a player gets in beside a driver, rides along as they drive, and gets out; both clients agree', async ({ browser }) => {
  test.setTimeout(180_000);
  const page = async () => {
    const context = await browser.newContext();
    contexts.push(context);
    return context.newPage();
  };
  const a = await page();
  const b = await page();
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  // A takes the wheel of the parked car beside the spawn.
  await useUntil(a, async () => (await game(a, (g) => g.driving)) !== 0, 60_000);
  const id = await game(a, (g) => g.driving);
  const car = () => a.evaluate((v) => (window as unknown as { __game: GameDebug }).__game.vehicles.find((c) => c.id === v)!, id);

  // B presses E beside it: in beside A, not at the wheel and not carjacking.
  // A slow runner can be busy for a while loading the car's model and the seated clips as A gets in.
  await useUntil(b, async () => (await game(b, (g) => g.self?.vehicle ?? 0)) === id, 60_000);
  const seat = (await game(b, (g) => g.self?.seat)) ?? 0;
  expect(seat).toBeGreaterThan(0);
  expect(await game(a, (g) => g.driving)).toBe(id);
  // A's client sees B in the car, in that seat.
  await expect.poll(() => game(a, (g) => g.remotes[0] && { vehicle: g.remotes[0].vehicle, seat: g.remotes[0].seat }), { timeout: 10_000 }).toEqual({ vehicle: id, seat });

  // A drives off; B goes with the car.
  const start = await car();
  await game(a, (g) => g.press('KeyW', true));
  await expect.poll(async () => {
    const c = await car();
    return Math.hypot(c.x - start.x, c.z - start.z);
  }, { timeout: 20_000 }).toBeGreaterThan(8);
  // Brakes to a stop (S brakes, then would reverse: let go once it's slow).
  await game(a, (g) => { g.press('KeyW', false); g.press('KeyS', true); });
  await expect.poll(async () => (await car()).speed, { timeout: 20_000, intervals: [100] }).toBeLessThan(1);
  await game(a, (g) => { g.press('KeyS', false); g.press('Space', true); });
  // B is still aboard: once the car has stopped, B's client has B where A's has the car (headless clients draw a
  // frame or two a second, so poll).
  await expect.poll(async () => {
    const me = (await game(b, (g) => g.self))!;
    const c = (await game(a, (g) => g.self))!;
    return me.vehicle === id ? Math.hypot(me.x - c.x, me.z - c.z) : Infinity;
  }, { timeout: 15_000, intervals: [500] }).toBeLessThan(3);
  const there = (await game(b, (g) => g.self))!;
  expect(Math.hypot(there.x - start.x, there.z - start.z)).toBeGreaterThan(6);

  await game(a, (g) => g.press('Space', false));
  // B gets out; A keeps driving.
  await useUntil(b, async () => (await game(b, (g) => g.self?.vehicle ?? 0)) === 0, 20_000);
  expect(await game(a, (g) => g.driving)).toBe(id);
  await expect.poll(() => game(a, (g) => g.remotes[0]?.vehicle), { timeout: 10_000 }).toBe(0);
  expect(errors).toEqual([]);
});
