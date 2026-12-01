import { expect, test, type Page } from '@playwright/test';

// The day's sky is re-baked into image lighting every few minutes of real time. Each bake used to hand the scene a new
// environment texture, which changed every lit material's cache key: the next frame rebuilt the shader of everything
// in view, about 90 materials and a second of main-thread work on Low, a visible hitch every couple of minutes.
// A bake must keep the same texture, whether it runs at once (a jump in time) or spread over a few frames (the clock).

const game = <T>(page: Page, body: string) => page.evaluate(`(async () => { const g = window.__game; ${body} })()`) as Promise<T>;
const frames = (n: number) => `for (let i = 0; i < ${n}; i++) await new Promise((r) => requestAnimationFrame(r));`;

test('sky bakes reuse one environment texture and rebuild no materials', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low&time=10');
  await expect.poll(() => game<number>(page, 'return g?.snapshots ?? 0'), { timeout: 60_000 }).toBeGreaterThan(2);
  await game(page, `${frames(3)}
    window.__env = g.scene.environment;
    const nodes = g.renderer._nodes;
    const build = nodes._createNodeBuilder.bind(nodes);
    window.__builds = 0;
    nodes._createNodeBuilder = (...a) => { window.__builds++; return build(...a); };`);
  expect(await game<boolean>(page, 'return !!window.__env')).toBe(true);
  // Let the first frames' shader builds (cells streaming in, late textures) die down first.
  await expect.poll(() => game<number>(page, `window.__builds = 0; ${frames(4)} return window.__builds`), { timeout: 60_000 }).toBe(0);
  const bakes = await game<number>(page, 'return g.envBakes');

  // A jump in time: baked at once.
  await game(page, `window.__builds = 0; g.setTime(10.6); ${frames(3)}`);
  expect(await game<number>(page, 'return g.envBakes'), 'the jump re-baked the sky').toBeGreaterThan(bakes);
  expect(await game<boolean>(page, 'return g.scene.environment === window.__env'), 'same environment texture').toBe(true);
  const afterJump = await game<number>(page, 'return window.__builds');

  // The clock's small steps toward evening: spread bakes, each over a few frames.
  const before = await game<number>(page, 'return g.envBakes');
  await game(page, `window.__builds = 0; for (let h = 17.2; h <= 17.8; h += 0.05) { g.setTime(h, h < 17.21); ${frames(1)} } ${frames(8)}`);
  expect(await game<number>(page, 'return g.envBakes'), 'the evening steps re-baked the sky').toBeGreaterThan(before + 1);
  expect(await game<boolean>(page, 'return g.scene.environment === window.__env'), 'same environment texture').toBe(true);
  const afterSteps = await game<number>(page, 'return window.__builds');
  console.log(`material builds: ${afterJump} after the jump, ${afterSteps} over the evening steps`);

  // A bake rebuilt about 90 materials. A few builds can still come from cells streaming in or the lights turning on.
  expect(afterJump, 'materials rebuilt after a jump').toBeLessThan(20);
  expect(afterSteps, 'materials rebuilt over the evening steps').toBeLessThan(30);
  expect(errors).toEqual([]);
});
