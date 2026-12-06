import { devices, expect, test, type Page } from './fixtures';

interface GameDebug {
  playerId: number;
  status: string;
  room: string;
  snapshots: number;
  avatarsReleased: number;
  self: { x: number; z: number } | null;
  dropConnection(holdMs?: number): void;
  press(code: string, down: boolean): void;
}

const debug = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game?: GameDebug }).__game;
  return g ? { playerId: g.playerId, status: g.status, room: g.room, snapshots: g.snapshots, avatarsReleased: g.avatarsReleased } : null;
});

test('the home screen lists rooms, Play joins one, and the menu leaves for home without a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?quality=low');
  await expect(page.locator('.home-play')).toBeVisible();
  // The first room always exists.
  await expect(page.locator('.home-row[data-room="bay-1"]')).toBeVisible({ timeout: 15_000 });
  expect(await page.locator('canvas').count()).toBe(0);

  await page.locator('.home-play').click();
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  const first = (await debug(page))!;
  expect(first).toMatchObject({ status: 'connected', room: 'bay-1' });
  await expect(page.locator('.rb span')).toContainText('Bay 1');
  await expect(page.locator('.home')).toHaveCount(0);
  // Regression: a Free Roam room showed "Zombie Survival: the next game is starting" for good. No zombie notice here.
  await page.waitForTimeout(1500);
  await expect(page.locator('.zb')).toBeHidden();
  // The renderer's canvas plus the minimap's and the full map's.
  const canvases = await page.locator('canvas').count();

  // Leave: the world is torn down (no canvas, no debug hook) and the home screen is back, on the same page.
  await page.evaluate(() => { (window as unknown as { marker: number }).marker = 7; });
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  await page.locator('.sm-leave').click();
  await expect(page.locator('.home-play')).toBeVisible();
  expect(await page.locator('canvas').count()).toBe(0);
  expect(await page.locator('.rb').count()).toBe(0);
  expect(await page.locator('.sm').count()).toBe(0);
  expect(await debug(page)).toBeNull();
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(7);

  // And a room's Join goes back in, as a new player.
  await page.locator('.home-row[data-room="bay-1"] button').click();
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  const second = (await debug(page))!;
  expect(second.room).toBe('bay-1');
  expect(second.playerId).not.toBe(first.playerId);
  // A fresh world, with nothing left over from the first.
  expect(await page.locator('canvas').count()).toBe(canvases);
  expect(errors).toEqual([]);
});

test('a dropped connection reconnects to the same player, in place', async ({ page }) => {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  const before = (await debug(page))!;
  // Watched from inside the page: the client retries after half a second, which a poll from here can miss.
  const dropped = await page.evaluate(async () => {
    const g = (window as unknown as { __game: GameDebug }).__game;
    g.dropConnection();
    for (let i = 0; i < 500 && !/disconnected/.test(g.status); i++) await new Promise((r) => setTimeout(r, 10));
    return g.status;
  });
  expect(dropped).toMatch(/disconnected/);
  // Back on a new socket as the same player, without reloading the page.
  await expect.poll(async () => (await debug(page))?.status, { timeout: 15_000 }).toBe('connected');
  const after = (await debug(page))!;
  expect(after.playerId).toBe(before.playerId);
  const snapshots = after.snapshots;
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0).toBeGreaterThan(snapshots + 2);
});

test('back after the grace ran out, the page carries on as a new player without a reload', async ({ page }) => {
  // A page frozen past the 30 s grace (a slow device, a long stall) loses its player. The server is the same, so the
  // world is too: no reload, just a new player in it. (Only a restarted server, whose clock went back, reloads.)
  test.setTimeout(120_000);
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  const before = (await debug(page))!;
  await page.evaluate(() => { (window as unknown as { marker: number }).marker = 7; });
  await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.dropConnection(33_000));
  await expect.poll(async () => (await debug(page))?.status).toMatch(/disconnected/);
  await expect.poll(async () => (await debug(page))?.status, { timeout: 60_000 }).toBe('connected');
  const after = (await debug(page))!;
  expect(after.playerId).not.toBe(before.playerId);
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(7);
  const snapshots = after.snapshots;
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0).toBeGreaterThan(snapshots + 2);
  // The old player's body is dropped and handed back to the renderer, not kept (it leaked once per frozen page, and
  // once per remote player who ever left).
  await expect.poll(async () => (await debug(page))?.avatarsReleased ?? 0).toBeGreaterThan(before.avatarsReleased);
  // And it plays: the new player moves.
  const from = (await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.self))!;
  await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyW', true));
  await expect.poll(async () => {
    const at = await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.self);
    return at ? Math.hypot(at.x - from.x, at.z - from.z) : 0;
  }, { timeout: 15_000 }).toBeGreaterThan(1);
});

test('picking Zombie Survival on the home screen joins a zombie room, where the waves start with no marker to find', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?quality=low');
  await page.evaluate(() => { try { localStorage.removeItem('mode'); } catch { /* storage off */ } });
  await page.reload();
  // Free Roam is picked first; the cards say what each mode is.
  await expect(page.locator('.home-mode[data-mode="free"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.home-play')).toHaveText('Play Free Roam');
  await page.locator('.home-mode[data-mode="zombies"]').click();
  await expect(page.locator('.home-mode[data-mode="zombies"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.home-play')).toHaveText('Play Zombie Survival');
  // Every room is listed, the picked mode's first: the always-open free-roam room drops below, marked as another mode.
  await expect(page.locator('.home-row[data-room="bay-1"]')).toHaveClass(/other/);
  await expect(page.locator('.home-row[data-room="bay-1"]')).toContainText('Free Roam');
  await page.locator('.home-play').click();
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  expect((await debug(page))!.room).toMatch(/^zombies-\d+$/);
  await expect(page.locator('.rb span')).toContainText('Zombies');
  // Everyone in the room plays: the countdown is on without walking anywhere.
  await expect(page.locator('.zb')).toContainText(/Zombies in \d+|Wave \d+/, { timeout: 15_000 });
  // Back home, the pick is remembered.
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  await page.locator('.sm-leave').click();
  await expect(page.locator('.home-play')).toHaveText('Play Zombie Survival');
  expect(errors).toEqual([]);
});

test('on a phone the home screen fits, and a tap on Play joins', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:5173/?quality=low');
  const play = page.locator('.home-play');
  await expect(play).toBeInViewport();
  const box = (await play.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await play.tap();
  await expect.poll(async () => (await debug(page))?.snapshots ?? 0, { timeout: 30_000 }).toBeGreaterThan(2);
  // The menu button is a comfortable tap target too.
  const menu = (await page.locator('.rb button[aria-label="Leave to menu"]').boundingBox())!;
  expect(menu.width).toBeGreaterThanOrEqual(40);
  await context.close();
});

test('the character editor saves a look that the player then plays as', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A new guest gets a random body (#956), so start this browser in the default look the test edits from.
  await page.addInitScript(() => { if (!localStorage.getItem('look')) localStorage.setItem('look', '0000000000000000'); });
  await page.goto('http://127.0.0.1:5173/?quality=low');
  await expect(page.locator('.home-look')).toContainText('Woman 1');
  await page.locator('.home-look').click();
  await expect(page.locator('.look-ed')).toBeVisible({ timeout: 30_000 });
  // The editor draws its preview on a canvas of its own.
  await expect(page.locator('.look-ed canvas')).toHaveCount(1);
  await page.locator('.look-tabs [data-sex=male]').click();
  await page.locator('.look-grid button').nth(1).click();
  await expect(page.locator('.look-name')).toHaveText('Man 2 · Casual');
  // Cancel keeps the old look.
  await page.locator('.look-cancel').click();
  await expect(page.locator('.look-ed')).toHaveCount(0);
  await expect(page.locator('.home-look')).toContainText('Woman 1');
  // Pick again and save.
  await page.locator('.home-look').click();
  await page.locator('.look-tabs [data-sex=male]').click();
  await page.locator('.look-grid button').nth(1).click();
  await page.locator('.look-save').click();
  await expect(page.locator('.look-ed')).toHaveCount(0);
  await expect(page.locator('.home-look')).toContainText('Man 2 · Casual');
  expect(await page.locator('canvas').count()).toBe(0);
  // Playing, the server has this player in the saved look (body 3 of PLAYER_BODIES: the second man).
  await page.locator('.home-play').click();
  type Bodies = { playerId: number; bodies(): { id: number; look: number }[] };
  await expect.poll(() => page.evaluate(() => {
    const g = (window as unknown as { __game?: Bodies }).__game;
    return g?.bodies().find((b) => b.id === g.playerId)?.look ?? -1;
  }), { timeout: 30_000 }).toBe(3);
  expect(errors).toEqual([]);
});
