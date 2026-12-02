import { expect, test, type Page } from './fixtures';

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  remotes: { id: number; x: number; z: number; weapon: number; sights?: boolean }[];
  sights: boolean;
  adsView: number;
  fov: number;
  weapon: number;
  owned: number;
  health: number;
  pickups: number[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  // And past the loading screen: until then a frame can take seconds of software rendering (the first sight of each
  // character and weapon compiles its shaders), and the short waits below ran out before the other player was drawn.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game: { loaded: boolean } }).__game.loaded), { timeout: 30_000 }).toBe(true);
}

/** Walks to a point, steering each step (CI renders a frame or two a second, so no fixed timings). */
async function walkTo(page: Page, x: number, z: number, within = 0.5): Promise<void> {
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const me = (await game(page, (g) => g.self))!;
    const d = Math.hypot(x - me.x, z - me.z);
    if (d < within) break;
    await page.evaluate(([yaw, walk]) => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      g.setYaw(yaw!);
      g.press('KeyW', true);
      g.press('AltLeft', walk === 1);
    }, [Math.atan2(-(x - me.x), -(z - me.z)), d < 2 ? 1 : 0]);
    await page.waitForTimeout(d < 2 ? 80 : 200);
  }
  await game(page, (g) => { g.press('KeyW', false); g.press('AltLeft', false); });
}

// The bat lies on the sidewalk a few steps south of the spawn (PICKUP_SPOTS in shared/pickups.ts).
const BAT = { x: 6.5, z: 47.5 };
const BAT_BIT = 1 << 3;

test('a player picks up the bat, switches weapons, and a swing hurts another player', async ({ browser }) => {
  // Two walks across the sidewalk at a frame or two a second on CI, and maybe a wait for the bat to come back.
  test.setTimeout(180_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  await expect.poll(() => game(a, (g) => g.remotes.length)).toBeGreaterThan(0);

  // Another test may have taken the bat in the last 30 s: wait on the spot until it's back.
  await walkTo(a, BAT.x, BAT.z);
  await expect.poll(() => game(a, (g) => g.owned & (1 << 3)), { timeout: 40_000 }).toBe(BAT_BIT);
  // Picked up with the carbine out, the bat goes in the bag: the carbine stays in hand until A switches.
  expect(await game(a, (g) => g.weapon)).toBe(0);
  await game(a, (g) => { g.press('Digit4', true); g.press('Digit4', false); });
  await expect.poll(() => game(a, (g) => g.weapon)).toBe(3);

  // B comes and stands just north of A; A faces them and swings until one lands.
  await walkTo(b, BAT.x, BAT.z - 1.4);
  await b.waitForTimeout(500);
  const idB = await game(b, (g) => g.playerId);
  await expect.poll(() => game(b, (g) => g.remotes.find((r) => r.weapon === 3) !== undefined), { timeout: 10_000 }).toBe(true);
  // Both stop within half a metre of their marks, which can leave them out of the bat's reach
  // (1.5 m past the body): A steps up to B as A sees them.
  const seen = (await a.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.remotes.find((r) => r.id === id), idB))!;
  await walkTo(a, seen.x, seen.z, 1.2);
  await expect.poll(async () => {
    const me = (await game(a, (g) => g.self))!;
    const them = (await a.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.remotes.find((r) => r.id === id), idB))!;
    await a.evaluate((yaw) => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      g.setYaw(yaw);
      g.press('Mouse0', true);
    }, Math.atan2(-(them.x - me.x), -(them.z - me.z)));
    return game(b, (g) => g.health);
  }, { timeout: 20_000, intervals: [300] }).toBeLessThan(100);
  await game(a, (g) => g.press('Mouse0', false));

  // Number keys switch straight to a weapon you carry.
  await game(a, (g) => { g.press('Digit1', true); g.press('Digit1', false); });
  await expect.poll(() => game(a, (g) => g.weapon)).toBe(0);
  await game(a, (g) => { g.press('Digit4', true); g.press('Digit4', false); });
  await expect.poll(() => game(a, (g) => g.weapon)).toBe(3);
  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});

test('aiming down the sights zooms the view, and the other player sees the gun come up to the eye', async ({ browser }) => {
  test.setTimeout(180_000);
  // CI renders a frame or two a second, so each side can take several seconds to show the other's change.
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await Promise.all([join(a), join(b)]);
  const aId = await game(a, (g) => g.playerId);
  const seen = () => b.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.remotes.find((r) => r.id === id)?.sights ?? false, aId);
  await game(a, (g) => { g.sights = true; });
  await expect.poll(() => game(a, (g) => g.adsView), { timeout: 40_000 }).toBe(1);
  // The carbine's sights: 42 degrees.
  expect(await game(a, (g) => g.fov)).toBeCloseTo(42, 0);
  await expect.poll(seen, { timeout: 40_000 }).toBe(true);
  await game(a, (g) => { g.sights = false; });
  await expect.poll(() => game(a, (g) => g.fov), { timeout: 40_000 }).toBeGreaterThan(59.9);
  await expect.poll(seen, { timeout: 40_000 }).toBe(false);
  await ctxA.close();
  await ctxB.close();
});
