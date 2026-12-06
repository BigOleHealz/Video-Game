import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own that starts both players in the water beside the destroyer at her anchorage (3300, 270; bow west),
// with no traffic, pedestrians or sea life to wait on.
const PORT = 8797;
const SERVER = `http://127.0.0.1:${PORT}`;
const SHIP = 96;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', WARMUP_TICKS: '0', SPAWN: '3300,283,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  for (const c of contexts) await c.close();
  server?.kill('SIGTERM');
});

interface Ship { id: number; x: number; z: number; yaw: number; speed: number }
interface GameDebug {
  snapshots: number;
  self: { x: number; z: number; vehicle?: number; seat?: number } | null;
  warships: Ship[];
  serverBlasts: { x: number; y: number; z: number; tick: number }[];
  rockets: number;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  setPitch(pitch: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const tap = async (page: Page, code: string): Promise<void> => {
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, true), code);
  await page.waitForTimeout(200);
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, false), code);
};

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Swims north to her hull and climbs aboard with E (hold W toward her, tapping E, until the server seats them). */
async function board(page: Page): Promise<number> {
  await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.setYaw(0));
  await game(page, (g) => g.press('KeyW', true));
  await expect
    .poll(
      async () => {
        await tap(page, 'KeyE');
        return (await game(page, (g) => g.self?.vehicle)) ?? 0;
      },
      { timeout: 90_000, intervals: [400] },
    )
    .toBe(SHIP);
  await game(page, (g) => g.press('KeyW', false));
  return (await game(page, (g) => g.self?.seat)) ?? 0;
}

test('a helm sails the destroyer, a rider sees her move, the gunner fires the 5-inch and both see the shell land', async ({ browser }) => {
  test.setTimeout(300_000);
  for (let i = 0; i < 2; i++) contexts.push(await browser.newContext({ viewport: { width: 480, height: 270 } }));
  const [a, b] = await Promise.all(contexts.map((c) => c.newPage()));
  const errors: string[] = [];
  for (const page of [a!, b!]) page.on('pageerror', (e) => errors.push(e.message));
  // One at a time: two pages loading the world at once starve each other on a software renderer.
  await join(a!);
  await join(b!);

  // The first aboard takes the helm (seat 0), the second a seat of their own; 2 moves them to the 5-inch.
  expect(await board(a!)).toBe(0);
  await board(b!);
  await tap(b!, 'Digit2');
  await expect.poll(() => game(b!, (g) => g.self?.seat)).toBe(1);

  // Ring the telegraph up (W notches it ahead) and let her gather way: both clients see her moving, in one place.
  const start = (await game(a!, (g) => g.warships.find((s) => s.id === 96)))!;
  for (let i = 0; i < 3; i++) await tap(a!, 'KeyW');
  await expect.poll(async () => (await game(a!, (g) => g.warships.find((s) => s.id === 96)))!.speed, { timeout: 60_000 }).toBeGreaterThan(1);
  await expect.poll(async () => { const s = (await game(b!, (g) => g.warships.find((w) => w.id === 96)))!; return Math.hypot(s.x - start.x, s.z - start.z); }, { timeout: 60_000 }).toBeGreaterThan(3);
  const [sa, sb] = await Promise.all([game(a!, (g) => g.warships.find((s) => s.id === 96)!), game(b!, (g) => g.warships.find((s) => s.id === 96)!)]);
  // Each draws her where it draws her (the helm predicts, the rider interpolates ~100 ms back): a few metres at most.
  expect(Math.hypot(sa.x - sb.x, sa.z - sb.z)).toBeLessThan(8);

  // The gunner trains the mount ahead and a touch down, and fires one round into the bay.
  const before = await Promise.all([a!, b!].map((p) => game(p, (g) => g.serverBlasts.length)));
  await b!.evaluate((yaw) => { const g = (window as unknown as { __game: GameDebug }).__game; g.setYaw(yaw); g.setPitch(-0.04); }, sb.yaw + 0.3);
  await b!.waitForTimeout(4000);
  await tap(b!, 'Mouse0');
  // Both clients get the same burst from the server, in the same place.
  await expect.poll(() => game(a!, (g) => g.serverBlasts.length), { timeout: 30_000 }).toBeGreaterThan(before[0]!);
  await expect.poll(() => game(b!, (g) => g.serverBlasts.length), { timeout: 30_000 }).toBeGreaterThan(before[1]!);
  const [ba, bb] = await Promise.all([game(a!, (g) => g.serverBlasts.at(-1)!), game(b!, (g) => g.serverBlasts.at(-1)!)]);
  expect(ba.tick).toBe(bb.tick);
  expect(Math.hypot(ba.x - bb.x, ba.z - bb.z)).toBeLessThan(0.5);
  // Out ahead of her, off her bow, not on her own deck.
  expect(Math.hypot(ba.x - sb.x, ba.z - sb.z)).toBeGreaterThan(60);

  expect(errors).toEqual([]);
});
