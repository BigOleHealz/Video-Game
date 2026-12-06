import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Both players start knee-deep in a Sawgrass Island pond (a gator hole: gatorHomes() in shared/world/glades-wildlife.ts)
// where an alligator lives. A world of its own: no traffic, pedestrians or other sea life (MARINE=gators).
const PORT = 8881;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so their pages stop rendering under the next spec.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: 'gators', WARSHIPS: '0', SMUGGLING: '0', WARMUP_TICKS: '0', SPAWN: '1701,-1351,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts) await c.close();
  server?.kill('SIGTERM');
});

interface Animal { id: number; species: number; x: number; z: number; phase: number }
interface GameDebug {
  snapshots: number;
  health: number;
  self: { x: number; z: number } | null;
  marine: Animal[];
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(browser: import('@playwright/test').Browser): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return { page, errors };
}

test('an alligator comes for the players wading in its pond and bites one; both clients see it at the victim', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await join(browser);
  const b = await join(browser);
  // A step or two into the water.
  for (const p of [a.page, b.page]) await game(p, (g) => g.press('KeyW', true));
  await a.page.waitForTimeout(600);
  for (const p of [a.page, b.page]) await game(p, (g) => g.press('KeyW', false));
  const gators = (page: Page) => game(page, (g) => g.marine.filter((m) => m.species === 5 /* Species.Alligator */).map((m) => ({ id: m.id, x: m.x, z: m.z })));
  // Woken by the visitors, the pond's alligator shows on both clients.
  await expect.poll(async () => (await gators(b.page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  expect((await gators(a.page)).length).toBeGreaterThan(0);

  // Stalked, lunged at and bitten: one of the two loses health.
  let victim: { page: Page; other: Page } | null = null;
  await expect.poll(async () => {
    if ((await game(a.page, (g) => g.health)) < 100) victim = { page: a.page, other: b.page };
    else if ((await game(b.page, (g) => g.health)) < 100) victim = { page: b.page, other: a.page };
    return victim !== null;
  }, { timeout: 120_000, intervals: [500] }).toBe(true);
  const { page, other } = victim!;

  // The biter is on the victim on their own screen and on the other player's (interpolated, so a few metres' grace).
  const me = (await game(page, (g) => g.self))!;
  const nearest = (list: { x: number; z: number }[]) => Math.min(...list.map((m) => Math.hypot(m.x - me.x, m.z - me.z)));
  expect(nearest(await gators(page))).toBeLessThan(6);
  expect(nearest(await gators(other))).toBeLessThan(6);
  expect(a.errors).toEqual([]);
  expect(b.errors).toEqual([]);
});
