import { expect as baseExpect, test, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A subsystem that throws on every frame used to freeze the picture for good while the sound and the network carried on
// (seen in the F-35 on 2026-12-01). The loop now logs the error, skips the rest of that frame's work and still draws.
interface GameDebug {
  snapshots: number;
  framesDrawn: number;
  throwInFrame: string | null;
  frameErrors: { message: string; count: number }[];
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

test('the game keeps drawing frames while something in the frame loop throws on every frame', async ({ page }) => {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  await page.evaluate(() => { (window as unknown as { __game: GameDebug }).__game.throwInFrame = 'injected frame error'; });
  const before = await game(page, (g) => g.framesDrawn);
  // A software-rendered runner draws a frame every second or so: a few frames prove the loop still reaches its draw.
  await expect.poll(() => game(page, (g) => g.framesDrawn), { timeout: 45_000 }).toBeGreaterThan(before + 2);
  const caught = await game(page, (g) => g.frameErrors.find((e) => e.message.includes('injected frame error')) ?? null);
  expect(caught?.count ?? 0).toBeGreaterThan(2);
  // And once the fault goes away the frame runs whole again (snapshots keep being applied, frames keep coming).
  await page.evaluate(() => { (window as unknown as { __game: GameDebug }).__game.throwInFrame = null; });
  const after = await game(page, (g) => g.framesDrawn);
  await expect.poll(() => game(page, (g) => g.framesDrawn), { timeout: 45_000 }).toBeGreaterThan(after + 2);
});
