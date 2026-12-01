import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';

interface GameDebug {
  snapshots: number;
  self: { x: number; z: number; vx: number; vz: number } | null;
}
const self = (page: Page) => page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.self);

const touch = (cdp: CDPSession, type: string, points: { x: number; y: number; id: number }[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });

test('phone: left stick walks, right drag looks, buttons show', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);

  await expect(page.locator('.tc-layer')).toBeVisible();
  await expect(page.locator('.tc-sprint')).toBeVisible();
  await expect(page.locator('.tc-use')).toHaveText('ENTER');

  const cdp = await context.newCDPSession(page);
  const start = (await self(page))!;
  // Push the stick straight up for a firm run.
  await touch(cdp, 'touchStart', [{ x: 120, y: 250, id: 1 }]);
  await touch(cdp, 'touchMove', [{ x: 120, y: 250 - 40, id: 1 }]);
  await page.waitForTimeout(1200);
  const moved = (await self(page))!;
  await touch(cdp, 'touchEnd', []);
  expect(Math.hypot(moved.x - start.x, moved.z - start.z)).toBeGreaterThan(1);

  // Releasing stops the player.
  await page.waitForTimeout(800);
  const a = (await self(page))!;
  await page.waitForTimeout(300);
  const b = (await self(page))!;
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.05);
  expect(errors).toEqual([]);
  // The shard's later tests share this browser: a phone page left rendering starves their clients.
  await context.close();
});

test('phone: the WEAPON button switches weapons and RELOAD shows for guns', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const weapon = () => page.evaluate(() => (window as unknown as { __game: { weapon: number } }).__game.weapon);

  await expect(page.locator('.tc-switch')).toHaveText('CARBINE');
  await expect(page.locator('.tc-reload')).toBeVisible();
  // The sound button, at its longest label, stays clear of every touch button (it used to cover AIM in landscape).
  const overlaps = await page.evaluate(() => {
    const snd = document.querySelector<HTMLElement>('.snd')!;
    const label = snd.textContent;
    snd.textContent = 'TAP FOR SOUND';
    const a = snd.getBoundingClientRect();
    snd.textContent = label;
    return [...document.querySelectorAll<HTMLElement>('.tc-btn')]
      .filter((b) => getComputedStyle(b).display !== 'none')
      .filter((b) => { const r = b.getBoundingClientRect(); return r.left < a.right && a.left < r.right && r.top < a.bottom && a.top < r.bottom; })
      .map((b) => b.textContent);
  });
  expect(overlaps).toEqual([]);
  // AIM toggles aiming down the carbine's sights: the view zooms in, and a second tap lets go.
  const fov = () => page.evaluate(() => (window as unknown as { __game: { fov: number } }).__game.fov);
  await expect(page.locator('.tc-scope')).toHaveText('AIM');
  await page.locator('.tc-scope').tap();
  await expect(page.locator('.tc-scope')).toHaveClass(/\bon\b/);
  await expect.poll(fov, { timeout: 10_000 }).toBeLessThan(50);
  await page.locator('.tc-scope').tap();
  await expect.poll(fov, { timeout: 10_000 }).toBeGreaterThan(59);
  const before = await weapon();
  await page.locator('.tc-switch').tap();
  await expect.poll(weapon, { timeout: 10_000 }).not.toBe(before);
  await expect(page.locator('.tc-switch')).toHaveText('SIDEARM');
  expect(errors).toEqual([]);
  await context.close();
});
