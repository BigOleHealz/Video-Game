import { spawn, type ChildProcess } from 'node:child_process';
import { FORT_GUNS, fortGunRest, fortGunStand } from '../packages/shared/src/world/fort-guns';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own, both players starting on Fort Boomer's gun deck behind a curtain gun (SPAWN's y stands them on
// the walkway; the second joiner 1.2 m along the curtain from the first).
const PORT = 8890;
const SERVER = `http://127.0.0.1:${PORT}`;
const GUN = 2;
const STAND = fortGunStand(FORT_GUNS[GUN]!);
const REST = fortGunRest(FORT_GUNS[GUN]!);
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', DOGS: '0', SPAWN: `${STAND.x},${STAND.z},${REST.yaw},${STAND.y}` }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number } | null;
  fortGunPrompt: string;
  fortGuns: { gun: number; gunner: number; yaw: number; pitch: number }[];
  rocketsServed: number;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

/** A key's press and release, a moment apart (the use key is an edge: it goes on the sample where it went down). */
async function tap(page: Page, code: string): Promise<void> {
  const press = (down: boolean) => page.evaluate(([c, d]) => (window as unknown as { __game: GameDebug }).__game.press(c as string, d as boolean), [code, down]);
  await press(true);
  await page.waitForTimeout(150);
  await press(false);
}

test("a player mans one of the fort's guns, fires a cannonball the other player sees, and leaves it", async ({ browser }) => {
  test.setTimeout(240_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  const aId = await join(a);
  await join(b);
  // On the deck, at the gun's spot: the prompt offers it.
  await expect.poll(() => game(a, (g) => g.self?.y ?? 0)).toBeGreaterThan(6.5);
  await expect.poll(() => game(a, (g) => g.fortGunPrompt)).toContain('to man the cannon');

  // Manned: both clients hear who works which gun, and A's prompt says how to fire it.
  await a.evaluate((yaw) => (window as unknown as { __game: GameDebug }).__game.setYaw(yaw), REST.yaw);
  await tap(a, 'KeyE');
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.fortGuns.map((m) => [m.gun, m.gunner]))).toEqual([[GUN, aId]]);
  await expect.poll(() => game(a, (g) => g.fortGunPrompt)).toContain('to fire the cannon');

  // Fired: the cannonball reaches B's screen as a rocket from the server.
  const before = await game(b, (g) => g.rocketsServed);
  await tap(a, 'Mouse0');
  await expect.poll(() => game(b, (g) => g.rocketsServed)).toBeGreaterThan(before);

  // Left: nobody works the gun any more, on either screen.
  await tap(a, 'KeyE');
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.fortGuns.length)).toBe(0);
  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
