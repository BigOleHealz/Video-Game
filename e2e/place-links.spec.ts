import { expect as baseExpect, test } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

interface GameDebug {
  snapshots: number;
  self: { x: number; y: number; z: number } | null;
}

// ?at=sawgrass quick-joins free roam on the shared server and the server starts the fresh character on the Ranger
// Station's shell mound (shared world/places.ts), up on its top, not at the mainland spawn.
test('a place link (?at=sawgrass) starts the player on the ranger station mound', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('http://127.0.0.1:5173/?at=sawgrass&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  const self = await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.self);
  expect(self).not.toBeNull();
  expect(Math.hypot(self!.x - 1810, self!.z + 1070)).toBeLessThan(12);
  expect(self!.y).toBeGreaterThan(2);
});
