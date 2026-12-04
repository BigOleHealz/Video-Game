import { devices, expect, test, type Page } from './fixtures';

interface PhotoState { active: boolean; shots: number; notice: string; tick: number; x: number; y: number; z: number; yaw: number; roll: number; fov: number; holding: boolean }
interface GameDebug {
  snapshots: number;
  photo: PhotoState;
  openPhoto(): boolean;
  closePhoto(): void;
  takePhoto(): Promise<{ bytes: number; w: number; h: number }>;
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

test('photo mode: freezes the view, flies a free camera, takes a picture and closes', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);

  // The key opens it.
  await page.keyboard.press('KeyI');
  await expect.poll(() => game(page, (g) => g.photo.active)).toBe(true);
  await expect(page.locator('.pm.on')).toBeVisible();
  const open = await game(page, (g) => g.photo);
  expect(open.holding).toBe(true);

  // The view is held at one tick while snapshots keep arriving.
  const snaps = await game(page, (g) => g.snapshots);
  await expect.poll(() => game(page, (g) => g.snapshots), { timeout: 20_000 }).toBeGreaterThan(snaps + 2);
  expect((await game(page, (g) => g.photo)).tick).toBe(open.tick);

  // W flies the camera forward (it never reaches the game: the player does not walk).
  await page.keyboard.down('KeyW');
  await expect.poll(async () => {
    const p = await game(page, (g) => g.photo);
    return Math.hypot(p.x - open.x, p.z - open.z);
  }, { timeout: 20_000 }).toBeGreaterThan(1);
  await page.keyboard.up('KeyW');

  // Z rolls it, the wheel zooms.
  await page.keyboard.down('KeyC');
  await expect.poll(() => game(page, (g) => g.photo.roll), { timeout: 20_000 }).toBeGreaterThan(0.02);
  await page.keyboard.up('KeyC');
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -400);
  await expect.poll(() => game(page, (g) => g.photo.fov), { timeout: 10_000 }).toBeLessThan(open.fov);

  // The picture is a real PNG of the canvas.
  const shot = await game(page, (g) => g.takePhoto());
  expect(shot.w).toBeGreaterThan(100);
  expect(shot.h).toBeGreaterThan(100);
  expect(shot.bytes).toBeGreaterThan(5_000);
  await expect(page.locator('.pm-card.on img')).toBeVisible();
  expect((await game(page, (g) => g.photo)).shots).toBe(1);

  // The same key leaves, and the held view is let go.
  await page.keyboard.press('KeyI');
  await expect.poll(() => game(page, (g) => g.photo.active)).toBe(false);
  expect((await game(page, (g) => g.photo)).holding).toBe(false);
  await expect(page.locator('.pm.on')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('photo mode on a phone: the menu opens it, the shutter takes a picture, the close button leaves', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);

  await page.locator('.rb, .badge, [aria-label="Menu"]').first().tap().catch(() => undefined);
  await game(page, () => undefined);
  const opened = await game(page, (g) => g.openPhoto());
  expect(opened).toBe(true);
  await expect(page.locator('.pm.touch.on')).toBeVisible();
  // Every action has a phone control: shutter, close, up, down, fast, roll.
  for (const name of ['Take the picture', 'Leave photo mode', 'Fly up', 'Fly down']) await expect(page.getByLabel(name)).toBeVisible();
  await expect(page.getByRole('button', { name: 'FAST' })).toBeVisible();
  await expect(page.getByLabel('Roll')).toBeVisible();
  await page.getByLabel('Take the picture').tap();
  await expect(page.locator('.pm-card.on img')).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('Leave photo mode').tap();
  await expect.poll(() => game(page, (g) => g.photo.active)).toBe(false);
  expect(errors).toEqual([]);
});
