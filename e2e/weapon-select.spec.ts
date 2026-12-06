import { devices, expect, test, type Page } from './fixtures';

interface GameDebug {
  snapshots: number;
  weapon: number;
  weaponSelect: { open: boolean; category: string | null; item: string | null };
  selectStep(dx: number, dy: number): void;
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
const RIFLE = 2;
const SHOTGUN = 6;
const LAUNCHER = 7;

test('holding Tab, a number picks a column, the next a weapon, and letting go draws it; numbers alone cycle a column', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect.poll(() => game(page, (g) => g.weapon)).toBe(CARBINE);

  await game(page, (g) => g.press('Tab', true));
  await expect.poll(() => game(page, (g) => g.weaponSelect.open)).toBe(true);
  await expect(page.locator('.ws.open .ws-col[data-category="heavy"]')).toBeVisible();
  // Opens on what's in hand.
  expect(await game(page, (g) => g.weaponSelect)).toMatchObject({ category: 'rifles', item: 'Carbine' });
  // 4 (Heavy), then 3 (its third: the RPG); a flick down steps to the Stinger and one back up returns.
  await game(page, (g) => { g.press('Digit4', true); g.press('Digit4', false); g.press('Digit3', true); g.press('Digit3', false); });
  expect(await game(page, (g) => g.weaponSelect)).toMatchObject({ category: 'heavy', item: 'RPG' });
  await game(page, (g) => g.selectStep(0, 1));
  expect((await game(page, (g) => g.weaponSelect)).item).toBe('Stinger');
  await game(page, (g) => g.selectStep(0, -1));
  await game(page, (g) => g.press('Tab', false));
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(LAUNCHER);
  expect(await game(page, (g) => g.weaponSelect.open)).toBe(false);

  // Menu closed: 3 jumps to Rifles (the carbine), again to the sniper; 4 takes Heavy's first carried, the shotgun.
  await game(page, (g) => { g.press('Digit3', true); g.press('Digit3', false); });
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(CARBINE);
  await game(page, (g) => { g.press('Digit3', true); g.press('Digit3', false); });
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(RIFLE);
  await game(page, (g) => { g.press('Digit4', true); g.press('Digit4', false); });
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(SHOTGUN);
  expect(errors).toEqual([]);
});

test('phone: the weapons chip opens the grid, a tap on a weapon draws it, and a dimmed one does not', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect.poll(() => game(page, (g) => g.weapon)).toBe(CARBINE);

  await page.locator('.ws-chip').tap();
  await expect.poll(() => game(page, (g) => g.weaponSelect.open)).toBe(true);
  // A plain tap on the chip only opens it: whatever tile now lies under the finger isn't drawn.
  await page.waitForTimeout(500);
  expect(await game(page, (g) => ({ open: g.weaponSelect.open, weapon: g.weapon }))).toEqual({ open: true, weapon: CARBINE });
  // The SMG isn't carried: tapping it shows it, highlighted and still open, and draws nothing.
  await page.locator('.ws-col[data-category="smgs"] .ws-tile').first().tap();
  expect(await game(page, (g) => g.weaponSelect)).toMatchObject({ open: true, item: 'SMG' });
  await page.locator('.ws-col[data-category="pistols"] .ws-tile').first().tap();
  await expect.poll(() => game(page, (g) => g.weapon), { timeout: 10_000 }).toBe(SIDEARM);
  expect(await game(page, (g) => g.weaponSelect.open)).toBe(false);
  expect(errors).toEqual([]);
});
