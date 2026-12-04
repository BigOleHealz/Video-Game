import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A drop of its own: SMUGGLE_AT forces one over (210, -470) five seconds in, and both players start where the
// room's first package comes down (the drop is seeded by the room, so it lands in the same place every run).
const PORT = 8866;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so their pages stop rendering under the next spec.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', MARINE: '0', POLICE_ON: '0', SMUGGLING: '1', SMUGGLE_AT: '210,-470,5', SPAWN: '154.3,-446.5,-1.5708' },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts) await c.close();
  server?.kill('SIGTERM');
});

interface Smuggle {
  tick: number;
  phase: number;
  packages: { id: number; x: number; z: number; land: number; sinker: boolean }[];
  carriers: { id: number; count: number }[];
  carried: number;
  zone: { x: number; z: number } | null;
}
interface GameDebug {
  snapshots: number;
  playerId: number;
  smuggle: Smuggle;
  wanted: { stars: number; phase: string } | null;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(browser: import('@playwright/test').Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return page;
}

test('a smuggling drop: both players see the same packages, one takes the first, and both agree who carries it', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await join(browser);
  const b = await join(browser);
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));

  // The warning reaches both, with the same zone and the same six packages planned.
  for (const p of [a, b]) await expect.poll(() => game(p, (g) => g.smuggle.phase), { timeout: 60_000 }).toBeGreaterThan(0);
  const planA = await game(a, (g) => g.smuggle);
  const planB = await game(b, (g) => g.smuggle);
  expect(planA.zone).toEqual(planB.zone);
  expect(planA.packages.map((p) => [p.id, p.x, p.z, p.land])).toEqual(planB.packages.map((p) => [p.id, p.x, p.z, p.land]));
  expect(planA.packages).toHaveLength(6);

  // The first package splashes down on top of them: whoever the server says touched it first carries it, the other doesn't.
  await expect.poll(async () => (await game(a, (g) => g.smuggle.carried)) + (await game(b, (g) => g.smuggle.carried)), { timeout: 120_000, intervals: [500] }).toBeGreaterThan(0);
  const ids = [await game(a, (g) => g.playerId), await game(b, (g) => g.playerId)];
  // Each client's view of the carriers matches the other's, and each one's own count matches what the other sees for them.
  await expect.poll(async () => JSON.stringify(await game(a, (g) => g.smuggle.carriers)), { timeout: 10_000 }).toBe(JSON.stringify(await game(b, (g) => g.smuggle.carriers)));
  const carriers = await game(a, (g) => g.smuggle.carriers);
  for (const [i, p] of [a, b].entries()) {
    const seen = carriers.find((c) => c.id === ids[i])?.count ?? 0;
    expect(await game(p, (g) => g.smuggle.carried), `player ${i + 1}'s own count`).toBe(seen);
  }
  // A package taken is gone from the water for both.
  const taken = carriers.reduce((n, c) => n + c.count, 0);
  for (const p of [a, b]) await expect.poll(() => game(p, (g) => g.smuggle.packages.length), { timeout: 10_000 }).toBe(6 - taken);

  // The carrier is wanted at two stars or more, with the police switched on for them though they started with them off.
  const carrier = carriers[0]!;
  const carrierPage = carrier.id === ids[0] ? a : b;
  await expect.poll(() => game(carrierPage, (g) => g.wanted?.stars ?? 0), { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});
