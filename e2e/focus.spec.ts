import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// Leaving the game window (another app, a screenshot) and coming back must give back full control: walk, look and
// shoot. A world of its own, so no traffic or police get in the way of a short walk from the spawn.
const PORT = 8810;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  status: string;
  self: { x: number; z: number } | null;
  yaw: number;
  ammo: number;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const locked = (page: Page) => page.evaluate(() => document.pointerLockElement?.tagName ?? null);

/** Holds W with the real keyboard until the player has walked 2 m (a loaded runner draws few frames), then lets go. */
async function walks(page: Page): Promise<void> {
  const a = (await game(page, (g) => g.self))!;
  await page.keyboard.down('KeyW');
  await expect.poll(async () => {
    const b = (await game(page, (g) => g.self))!;
    return Math.hypot(b.x - a.x, b.z - a.z);
  }, { timeout: 15_000, intervals: [100] }).toBeGreaterThan(2);
  await page.keyboard.up('KeyW');
}

/** What leaving the window does: the window blurs, then the browser lets go of the pointer. */
async function leave(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    document.exitPointerLock();
  });
  await expect.poll(() => locked(page)).toBeNull();
}

test('after leaving the window and coming back, the player walks, looks and shoots again', async ({ browser }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext();
  contexts.push(context);
  const page = await context.newPage();
  // Pages share one browser window across the specs running at once, and only one has the real focus: this one acts
  // as if it has it, so leaving and coming back here is what the test does, not another spec's page taking over.
  await (await context.newCDPSession(page)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // Into the game: a click takes the mouse.
  await page.mouse.click(480, 270);
  await expect.poll(() => locked(page)).toBe('CANVAS');
  await walks(page);

  // Away mid-stride (W still down: its keyup goes to the other app), and back.
  await page.keyboard.down('KeyW');
  await leave(page);
  await page.keyboard.up('KeyW');
  // Nothing stays held: standing still while away.
  const parked = (await game(page, (g) => g.self))!;
  await page.waitForTimeout(800);
  const still = (await game(page, (g) => g.self))!;
  expect(Math.hypot(still.x - parked.x, still.z - parked.z)).toBeLessThan(0.3);

  // Back: the first key press walks and takes the mouse back, without another click.
  await walks(page);
  await expect.poll(() => locked(page)).toBe('CANVAS');

  // Looking works (headless Chrome reports no movement for a locked mouse, so the move carries its own; the game
  // still only reads it with the pointer captured).
  const yaw = await game(page, (g) => g.yaw);
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 80 })));
  await expect.poll(() => game(page, (g) => g.yaw)).not.toBe(yaw);

  // Shooting works: rounds leave the magazine.
  const ammo = await game(page, (g) => g.ammo);
  expect(ammo).toBeGreaterThan(0);
  await page.mouse.down();
  await expect.poll(() => game(page, (g) => g.ammo)).toBeLessThan(ammo);
  await page.mouse.up();

  // Letting go on purpose (Esc while the window has focus) leaves the mouse free: keys don't grab it back.
  await page.evaluate(() => document.exitPointerLock());
  await expect.poll(() => locked(page)).toBeNull();
  await walks(page);
  expect(await locked(page)).toBeNull();

  expect(errors).toEqual([]);
});
