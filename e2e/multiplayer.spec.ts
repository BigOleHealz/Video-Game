import { expect, test, type Page } from '@playwright/test';

interface GameDebug {
  playerId: number;
  status: string;
  snapshots: number;
  pending: number;
  backend: string;
  self: { x: number; z: number } | null;
  remotes: { id: number; x: number; z: number }[];
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) =>
  page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto('http://127.0.0.1:5173/?quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('two players see each other move, with no snapback for the mover', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));

  const idA = await join(a);
  const idB = await join(b);
  expect(idA).not.toBe(idB);

  // Each sees the other.
  await expect.poll(() => game(b, (g) => g.remotes.length)).toBe(1);
  await expect.poll(() => game(a, (g) => g.remotes.length)).toBe(1);

  const startOnB = await game(b, (g) => g.remotes[0]!);
  const startSelf = (await game(a, (g) => g.self))!;

  // A walks forward (-Z) for 1.5 s while we sample A's own predicted position.
  await game(a, (g) => g.press('KeyW', true));
  const track: number[] = [];
  for (let i = 0; i < 15; i++) {
    await a.waitForTimeout(100);
    track.push((await game(a, (g) => g.self))!.z);
  }
  await game(a, (g) => g.press('KeyW', false));

  // Prediction never jumps backwards while walking straight (a snapback would).
  for (let i = 1; i < track.length; i++) expect(track[i]!).toBeLessThanOrEqual(track[i - 1]! + 1e-3);
  expect(startSelf.z - track.at(-1)!).toBeGreaterThan(3);

  // B sees A arrive within half a metre of where A predicted itself.
  await a.waitForTimeout(500);
  const finalSelf = (await game(a, (g) => g.self))!;
  await expect.poll(async () => {
    const r = await game(b, (g) => g.remotes[0]!);
    return Math.hypot(r.x - finalSelf.x, r.z - finalSelf.z);
  }).toBeLessThan(0.5);
  expect((await game(b, (g) => g.remotes[0]!)).z).toBeLessThan(startOnB.z - 3);
  expect(await game(a, (g) => g.pending)).toBeLessThan(15);
  expect(errors).toEqual([]);
});
