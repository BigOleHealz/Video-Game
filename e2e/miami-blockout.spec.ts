import { expect as baseExpect, test, type Browser, type Page } from './fixtures';
import { MIAMI_ORIGIN } from '../packages/shared/src/world/miami/frame';

const expect = baseExpect.configure({ timeout: 30_000 });

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number } | null;
  remotes: { id: number; x: number; z: number }[];
  miami: { view: boolean; coast: boolean; hold: boolean; colliders: number; buildingTiles: number };
  press(code: string, down: boolean): void;
  setYaw(v: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

/** The second player's page in a browser of its own (multiplayer.spec.ts: pages of one browser share its software renderer). */
async function secondPlayer(browser: Browser): Promise<Page> {
  const own = await browser.browserType().launch();
  return (await own.newContext()).newPage();
}

async function join(page: Page): Promise<number> {
  await page.goto('http://127.0.0.1:5173/?at=ocean-drive&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

// A place link straight into real Miami (docs/MIAMI-ISLAND.md, MI3): the room's zone wakes with the spot's colliders
// built before the player stands there (Room.prepareStart), the client brings in the coast and the blockout, holds the
// player still until its prediction world has them (main.ts miamiHold), and a hotel's wall stops a walk into it on
// both the walker's screen and the other player's, with no walk through and snap back.
test('two players start on Ocean Drive, Miami wakes, and a hotel wall stops a walk on both screens', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const a = page;
  const aId = await join(a);
  const b = await secondPlayer(browser);
  await join(b);

  for (const p of [a, b]) {
    await expect.poll(() => game(p, (g) => g.miami), { timeout: 90_000 }).toMatchObject({ coast: true, hold: false });
    await expect.poll(() => game(p, (g) => Math.min(g.miami.colliders, g.miami.buildingTiles)), { timeout: 90_000 }).toBeGreaterThan(0);
  }
  const start = (await game(a, (g) => g.self))!;
  // (Miami spots are written in packet-local metres, from Ocean Drive and 5th Street, and placed by the frame.)
  const { x: OX, z: OZ } = MIAMI_ORIGIN;
  expect(Math.hypot(start.x - (OX + 80), start.z - (OZ - 335))).toBeLessThan(12);

  // Square on into the east face of the hotel at 8th Street (OSM way 380861941, 15.6 m), from local (54.6, -331.3) to
  // (56.9, -343): its outward normal is (0.9815, 0.1929). (Head straight west instead and the walk slides off its
  // corner into the 2.5 m alley beside it, as it should.)
  const face = (p: { x: number; z: number }) => (p.x - (OX + 54.6)) * 0.9815 + (p.z - (OZ - 331.3)) * 0.1929;
  await game(a, (g) => g.setYaw(Math.atan2(0.9815, 0.1929)));
  await game(a, (g) => { g.press('KeyW', true); g.press('ShiftLeft', true); });
  let last = face(start);
  let least = last;
  await expect
    .poll(async () => {
      const d = face((await game(a, (g) => g.self))!);
      least = Math.min(least, d);
      const stopped = Math.abs(d - last) < 0.05 && d < 5;
      last = d;
      return stopped;
    }, { timeout: 60_000, intervals: [1000] })
    .toBe(true);
  await game(a, (g) => { g.press('KeyW', false); g.press('ShiftLeft', false); });

  const self = (await game(a, (g) => g.self))!;
  // Stopped at the wall (the body's half-width out from it), not inside or through, and never inside on the way (a
  // walk through and a snap back out).
  expect(face(self)).toBeGreaterThan(0);
  expect(face(self)).toBeLessThan(1);
  expect(least).toBeGreaterThan(0);
  // The other player sees the walker there too (the server's wall), give or take the interpolation.
  await expect
    .poll(async () => {
      const seen = await game(b, (g) => g.remotes.map((r) => ({ id: r.id, x: r.x, z: r.z })));
      const them = seen.find((r) => r.id === aId);
      return them ? Math.abs(them.x - self.x) < 1 && Math.abs(them.z - self.z) < 1 : false;
    }, { timeout: 30_000 })
    .toBe(true);
});
