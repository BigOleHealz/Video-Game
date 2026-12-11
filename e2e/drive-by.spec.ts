import { expect, test, type Page } from './fixtures';

interface Car { id: number; x: number; z: number; yaw: number; wrecked: boolean }
interface Remote { id: number; x: number; z: number; driveBy?: number; vehicle: number }
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number; vehicle?: number } | null;
  remotes: Remote[];
  vehicles: Car[];
  health: number;
  driving: number;
  aiming: boolean;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  setPitch(pitch: number): void;
  driveByFrom(yaw: number, pitch: number): { x: number; y: number; z: number } | null;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

/** Walks a player to a point, re-steering each step (CI renders a frame or two a second, so no fixed timings). */
async function walkTo(page: Page, at: () => Promise<{ x: number; z: number }>, within: number, timeout: number): Promise<void> {
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(async () => {
    const s = (await game(page, (g) => g.self))!;
    const t = await at();
    const d = Math.hypot(t.x - s.x, t.z - s.z);
    await page.evaluate(([dx, dz, far]) => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      g.setYaw(Math.atan2(-dx!, -dz!));
      g.press('ShiftLeft', far === 1);
    }, [t.x - s.x, t.z - s.z, d > 6 ? 1 : 0]);
    return d;
  }, { timeout, intervals: [200] }).toBeLessThan(within);
  await game(page, (g) => { g.press('KeyW', false); g.press('ShiftLeft', false); });
}

test('a driver aims the sidearm out of the window and shoots another player, and both see it', async ({ browser }) => {
  // Two joins, waiting out a wreck, two walks, then the shooting: past the default 60 s on a slow runner.
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  const cheetah = () => game(a, (g) => g.vehicles.find((v) => v.id === 1)!);
  await expect.poll(async () => (await cheetah())?.wrecked, { timeout: 45_000 }).toBe(false);

  // A gets into a car by the Cheetah. Use takes the nearest car, which can be passing traffic (a carjack, which
  // takes longer), and is ignored mid-stumble, so tap E again while A is still on foot. Never while seated: E gets out.
  await walkTo(a, cheetah, 4, 45_000);
  await expect.poll(async () => {
    if ((await game(a, (g) => g.driving)) !== 0) return true;
    await game(a, (g) => g.press('KeyE', true));
    await a.waitForTimeout(100);
    await game(a, (g) => g.press('KeyE', false));
    return false;
  }, { timeout: 20_000, intervals: [3_000] }).toBe(true);
  const seat = await game(a, (g) => g.driving);

  // B walks to about 7 m off the car's left flank (out of the driver's window).
  const car = await a.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.vehicles.find((v) => v.id === id)!, seat);
  const spot = { x: car.x - Math.cos(car.yaw) * 7, z: car.z + Math.sin(car.yaw) * 7 };
  await walkTo(b, async () => spot, 1.5, 45_000);
  await b.waitForTimeout(500);

  // A aims at B's chest along the drive-by ray (it leaves from over the seated shooter's shoulder: drive-by.ts
  // driveByRay, read back through __game.driveByFrom) and fires.
  const aim = async () => {
    const them = (await game(a, (g) => g.remotes))[0]!;
    let from = (await game(a, (g) => g.self))!;
    let yaw = 0;
    let pitch = 0;
    for (let k = 0; k < 4; k++) {
      yaw = Math.atan2(-(them.x - from.x), -(them.z - from.z));
      const o = await a.evaluate(([y]) => (window as unknown as { __game: GameDebug }).__game.driveByFrom(y!, 0), [yaw]);
      if (!o) break;
      from = o;
      pitch = Math.atan2(1.0 - o.y, Math.hypot(them.x - o.x, them.z - o.z));
    }
    await a.evaluate(([y, p]) => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      g.setYaw(y!);
      g.setPitch(p!);
      g.aiming = true;
    }, [yaw, pitch]);
  };
  await aim();
  // B sees A at the wheel with the sidearm out, pointing roughly at B.
  await expect.poll(async () => (await game(b, (g) => g.remotes.find((r) => r.vehicle !== 0)?.driveBy)) !== undefined, { timeout: 10_000 }).toBe(true);
  // B watches its own health between polls: a slow runner polls every few seconds, and a sidearm round to the head
  // kills outright, so B can die and respawn at full health between two reads (flaky until 2026-12-08, #1063).
  await b.evaluate(() => {
    const w = window as unknown as { __game: GameDebug & { self: { down?: boolean } | null; killCam: { pending: boolean; shown: boolean } }; __hurt?: boolean };
    w.__hurt = false;
    const watch = setInterval(() => {
      const g = w.__game;
      if (g.health < 100 || g.self?.down || g.killCam.pending || g.killCam.shown) { w.__hurt = true; clearInterval(watch); }
    }, 30);
  });
  // Keep firing until B is hurt: a pedestrian can walk through the line of fire. Counted in rounds A fired, not seconds:
  // a starved CI page draws a frame every 2-4 s and sends at most a quarter second of input a frame, so a 20 s wait can
  // let only a handful of rounds out (glass.spec, #1212). Two magazines at B must hit.
  const ammo = () => a.evaluate(() => (window as unknown as { __game: { ammo: number } }).__game.ammo);
  let last = await ammo();
  let rounds = 0;
  const hurt = () => b.evaluate(() => !!(window as unknown as { __hurt?: boolean }).__hurt);
  await game(a, (g) => g.press('Mouse0', true));
  const giveUp = Date.now() + 60_000;
  while (rounds < 24 && Date.now() < giveUp && !(await hurt())) {
    await aim();
    const now = await ammo();
    if (now < last) rounds += last - now;
    last = now;
    await a.waitForTimeout(250);
  }
  // The last rounds' hit comes back with a later snapshot.
  await expect.poll(hurt, { timeout: 5_000 }).toBe(true).catch(async (e: unknown) => {
    const seen = await a.evaluate(() => {
      const g = (window as unknown as { __game: Record<string, unknown> & GameDebug }).__game;
      return { self: g.self, driving: g.driving, aiming: g.aiming, ammo: g.ammo, lastOwnShot: g.lastOwnShot, remotes: g.remotes };
    });
    console.log('drive-by.spec shooter state', JSON.stringify({ rounds, seen }));
    throw e;
  });
  await game(a, (g) => { g.press('Mouse0', false); g.aiming = false; });
  // A is still at the wheel: shooting doesn't get you out of the car.
  expect(await game(a, (g) => g.driving)).toBe(seat);
  await expect.poll(async () => (await game(b, (g) => g.remotes.find((r) => r.vehicle !== 0)?.driveBy)) === undefined, { timeout: 10_000 }).toBe(true);
  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
