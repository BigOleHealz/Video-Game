import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Sawgrass Island's ranger station dock: both players start on its deck by the west airboat berth (one boat lies either
// side of the dock, bows south to the entry channel). A world of its own: no traffic, pedestrians or sea life.
const PORT = 8880;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so their pages stop rendering under the next spec.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', WARSHIPS: '0', SMUGGLING: '0', WARMUP_TICKS: '0', SPAWN: '1786.3,-1031,1.5708' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts) await c.close();
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  self: { x: number; z: number; vehicle: number } | null;
  vehicles: { id: number; x: number; z: number; model?: number }[];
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

test('one player takes an airboat off the ranger station dock and drives it out; the other sees it go', async ({ browser }) => {
  test.setTimeout(240_000);
  const driver = await join(browser);
  const watcher = await join(browser);

  // Both see the two airboats tied up at the dock.
  const berthed = (page: Page) => game(page, (g) => g.vehicles.filter((v) => v.model === 13).map((v) => ({ id: v.id, x: v.x, z: v.z })));
  await expect.poll(async () => (await berthed(watcher.page)).length).toBe(2);
  const boats = await berthed(driver.page);
  expect(boats).toHaveLength(2);
  const me = (await game(driver.page, (g) => g.self))!;
  const boat = boats.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0]!;

  // Free to take: E at the dock's edge puts the driver at the helm.
  await expect.poll(async () => {
    await game(driver.page, (g) => g.press('KeyE', true));
    await game(driver.page, (g) => g.press('KeyE', false));
    return (await game(driver.page, (g) => g.self))!.vehicle;
  }, { timeout: 30_000, intervals: [1_000] }).toBe(boat.id);

  // Full throttle: the fan drives it south, off the berth and down towards the entry channel.
  await game(driver.page, (g) => g.press('KeyW', true));
  await expect.poll(async () => {
    const all = await game(watcher.page, (g) => g.vehicles.filter((v) => v.model === 13));
    const it = all.find((v) => v.id === boat.id);
    return it ? Math.round(it.z - boat.z) : -1;
  }, { timeout: 60_000, intervals: [500] }).toBeGreaterThan(20);
  await game(driver.page, (g) => g.press('KeyW', false));

  // The driver's own (predicted) boat and the watcher's (interpolated) copy agree on where it is.
  const mine = await game(driver.page, (g) => g.vehicles.find((v) => v.model === 13 && g.self && v.id === g.self.vehicle) ?? null);
  const theirs = (await game(watcher.page, (g) => g.vehicles.filter((v) => v.model === 13))).find((v) => v.id === boat.id)!;
  expect(mine).not.toBeNull();
  expect(Math.hypot(mine!.x - theirs.x, mine!.z - theirs.z)).toBeLessThan(6);
  // The other boat stays tied up.
  const other = (await game(watcher.page, (g) => g.vehicles.filter((v) => v.model === 13))).find((v) => v.id !== boat.id)!;
  const otherAt = boats.find((b) => b.id !== boat.id)!;
  expect(Math.hypot(other.x - otherAt.x, other.z - otherAt.z)).toBeLessThan(0.5);
  expect([...driver.errors, ...watcher.errors]).toEqual([]);
});
