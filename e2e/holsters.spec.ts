import { devices, expect, test, type Page } from './fixtures';

interface GameDebug {
  snapshots: number;
  weapon: number;
  holsters: { open: boolean; holster: string | null; item: string | null };
  holsterFlick(id: string): void;
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

// Weapon indices (shared combat.ts Weapon).
const CARBINE = 0;
const SIDEARM = 1;
const SHOTGUN = 6;

test('holding Tab, a flick toward a holster and letting go draws what is worn there', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect.poll(() => game(page, (g) => g.weapon)).toBe(CARBINE);

  await game(page, (g) => g.press('Tab', true));
  await expect.poll(() => game(page, (g) => g.holsters.open)).toBe(true);
  await expect(page.locator('.hs.open .hs-card[data-holster="back"]')).toBeVisible();
  // The first flick at the back skips the carbine in hand; letting go of Tab draws the shotgun.
  await game(page, (g) => g.holsterFlick('back'));
  expect((await game(page, (g) => g.holsters)).item).toBe('Shotgun');
  await game(page, (g) => g.press('Tab', false));
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(SHOTGUN);
  expect(await game(page, (g) => g.holsters.open)).toBe(false);
  expect(errors).toEqual([]);
});

test('phone: the weapons chip opens the holsters and a tap on one draws it', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect.poll(() => game(page, (g) => g.weapon)).toBe(CARBINE);

  await page.locator('.hs-chip').tap();
  await expect.poll(() => game(page, (g) => g.holsters.open)).toBe(true);
  await page.locator('.hs-card[data-holster="hip"] .hs-tile').first().tap();
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(SIDEARM);
  expect(await game(page, (g) => g.holsters.open)).toBe(false);
  expect(errors).toEqual([]);
});
