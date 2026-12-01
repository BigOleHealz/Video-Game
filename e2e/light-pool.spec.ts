import { expect, test, type Page } from '@playwright/test';

// Every light the renderer collects for the world scene is part of the key of every lit shader in it. Estate, Palazzo
// Mare and club interiors brought their lamps into the scene as the camera neared them, which changed that key: every
// mesh in view skipped drawing until its shader was rebuilt in the background, and the ground, roads, buildings and sky
// went black for seconds on driving into an area. The interiors' lamps now borrow slots of a fixed pool of point lights
// (light-pool.ts), so the scene's light set never changes, wherever the camera goes.

const game = <T>(page: Page, body: string) => page.evaluate(`(async () => { const g = window.__game; ${body} })()`) as Promise<T>;
const frames = (n: number) => `for (let i = 0; i < ${n}; i++) await new Promise((r) => requestAnimationFrame(r));`;

test('interior lamps light the estates without changing the scene light set', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => game<number>(page, 'return g?.snapshots ?? 0'), { timeout: 60_000 }).toBeGreaterThan(2);
  await game(page, frames(5));
  expect(await game<number>(page, 'return g.lightKeyChanges')).toBe(0);

  // Over Palazzo Mare, then Casa Luma: each builds its interior and lights it with the pool.
  for (const [x, z, owner] of [[30, -470, 'palazzo-mare:interior'], [-75, -440, 'estate-interior:casa']] as const) {
    await game(page, `g.view = [${x + 20}, 25, ${z + 30}, ${x}, 0, ${z}];`);
    await expect
      .poll(() => game<string[]>(page, 'return g.lightPool.seen'), { timeout: 120_000, message: `${owner} lamps reach the pool` })
      .toContain(owner);
  }
  await game(page, `g.view = null; ${frames(10)}`);
  expect(await game<number>(page, 'return g.lightKeyChanges'), 'the scene light set never changed').toBe(0);
  expect(errors).toEqual([]);
});
