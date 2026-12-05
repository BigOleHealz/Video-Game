import { devices, expect, test, type CDPSession, type Page } from './fixtures';

interface GameDebug {
  snapshots: number;
  self: { x: number; z: number; vx: number; vz: number } | null;
  boardable: number;
  vehicles: { id: number; x: number; y: number; z: number; wrecked: boolean; driver: number; occupant: number; speed: number }[];
  setYaw(yaw: number): void;
  press(code: string, down: boolean): void;
  touch: { driving: boolean; stance: number };
  yaw: number;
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
  // No SPRINT or PRONE or MAP buttons: the stick sprints, CROUCH holds to prone, the minimap opens the map.
  await expect(page.locator('.tc-sprint')).toBeHidden();
  await expect(page.locator('.tc-prone')).toHaveCount(0);
  await expect(page.locator('.tc-map')).toHaveCount(0);
  await expect(page.locator('.tc-crouch')).toBeVisible();
  // ENTER shows only while something is in reach to enter (the spawn is a few metres from a parked car, so either way
  // the button agrees with what the game says a press would do).
  await expect.poll(async () => (await page.locator('.tc-use').isVisible()) === ((await page.evaluate(() => (window as unknown as { __game: { boardable: number } }).__game.boardable)) > 0)).toBe(true);
  // One FIRE button on the right (the second, left-thumb FIRE went with the HUD declutter in #762).
  await expect(page.locator('.tc-fire')).toBeVisible();
  await expect(page.locator('.tc-fire2')).toHaveCount(0);
  await expect(page.locator('.tc-jump')).toBeVisible();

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

test('phone: RELOAD and AIM show for guns, with no WEAPON button (MORE has the slots)', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  await expect(page.locator('.tc-switch')).toBeHidden();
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
  expect(errors).toEqual([]);
  await context.close();
});

test('phone: MORE opens the grenade, drones and weapon slots, and a slot tap switches weapon', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const weapon = () => page.evaluate(() => (window as unknown as { __game: { weapon: number } }).__game.weapon);

  await expect(page.locator('.tc-panel')).toBeHidden();
  await page.locator('.tc-more').tap();
  await expect(page.locator('.tc-panel')).toBeVisible();
  await expect(page.locator('.tc-chip', { hasText: 'GRENADE' })).toBeVisible();
  await expect(page.locator('.tc-chip', { hasText: 'DRONE' }).first()).toBeVisible();
  const before = await weapon();
  await page.locator('.tc-chip', { hasText: 'SIDEARM' }).tap();
  await expect.poll(weapon, { timeout: 10_000 }).not.toBe(before);
  // A pick closes the panel.
  await expect(page.locator('.tc-panel')).toBeHidden();
  expect(errors).toEqual([]);
  await context.close();
});

test('phone: ENTER shows beside a car, tapping it swaps to the driving buttons, and EXIT gets out', async ({ browser }) => {
  // Up to 45 s for a wreck to clear and 65 s of walking on top of the join and the drive.
  test.setTimeout(180_000);
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const game = <T>(fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

  // Walk to the Cheetah (the stick would do it, but the page's own keys are steadier on a slow runner). On a shared
  // shard server an earlier spec may have driven it off up the avenue, so steer at where it is now, sprint while far
  // off and walk the last metres (a sprint's momentum circles a car), and stop as soon as an empty car can be boarded:
  // that is what this test is about. Usually that's the Cheetah, but where it was left beside another parked car that
  // one may be nearer, and either does. Traffic passing on the way is boardable too, but a tap on it starts a carjack
  // on a car that drives on, so keep walking past cars with someone in them. Time for the distance at a conservative
  // 4 m/s, on top of 20 s.
  await expect.poll(() => game((g) => g.vehicles.find((c) => c.id === 1)?.wrecked ?? true), { timeout: 45_000 }).toBe(false);
  const start = await game((g) => {
    const v = g.vehicles.find((c) => c.id === 1)!;
    return Math.hypot(v.x - g.self!.x, v.z - g.self!.z);
  });
  await game((g) => g.press('KeyW', true));
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const g = (window as unknown as { __game: GameDebug }).__game;
          const s = g.self!;
          const v = g.vehicles.find((c) => c.id === 1)!;
          const d = Math.hypot(v.x - s.x, v.z - s.z);
          g.setYaw(Math.atan2(-(v.x - s.x), -(v.z - s.z)));
          g.press('ShiftLeft', d > 14);
          g.press('AltLeft', d < 7);
          const b = g.vehicles.find((c) => c.id === g.boardable);
          (window as unknown as { diag: string }).diag = `Cheetah ${d.toFixed(1)} m off at y ${v.y.toFixed(1)}, boardable ${g.boardable}${b ? ` (driver ${b.driver}, occupant ${b.occupant})` : ''}`;
          return !!b && b.driver === 0 && b.occupant === 0;
        }),
      { timeout: 20_000 + Math.min(45_000, (start / 4) * 1000), intervals: [200] },
    )
    .toBe(true)
    .catch(async (e: Error) => {
      const last = await page.evaluate(() => (window as unknown as { diag?: string }).diag);
      throw new Error(`never got beside an empty car (the Cheetah was ${start.toFixed(0)} m off at the start; last: ${last})\n${e.message}`);
    });
  await game((g) => {
    g.press('KeyW', false);
    g.press('ShiftLeft', false);
    g.press('AltLeft', false);
  });

  await expect(page.locator('.tc-use')).toBeVisible();
  await expect(page.locator('.tc-use')).toHaveText('ENTER');
  // What the tap is about to board, so a failure says why it didn't take.
  const before = await game((g) => {
    const v = g.vehicles.find((c) => c.id === g.boardable);
    return v ? `car ${v.id} ${Math.hypot(v.x - g.self!.x, v.z - g.self!.z).toFixed(1)} m off, driver ${v.driver}, occupant ${v.occupant}, speed ${v.speed.toFixed(1)}` : `nothing boardable`;
  });
  await page.locator('.tc-use').tap();
  await expect.poll(() => game((g) => g.touch.driving), { timeout: 15_000, message: `never got in (${before})` }).toBe(true);
  // At the wheel: the driving buttons only, and the way out.
  await expect(page.locator('.tc-gas')).toBeVisible();
  await expect(page.locator('.tc-brake')).toBeVisible();
  await expect(page.locator('.tc-use')).toHaveText('EXIT');
  await expect(page.locator('.tc-crouch')).toBeHidden();
  await expect(page.locator('.tc-jump')).toBeHidden();
  await expect(page.locator('.tc-more')).toBeHidden();
  await page.locator('.tc-use').tap();
  await expect.poll(() => game((g) => g.touch.driving), { timeout: 15_000 }).toBe(false);
  await expect(page.locator('.tc-jump')).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

test('phone: holding FIRE and dragging turns the view; the minimap opens the map; CROUCH taps crouch and holds prone', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const game = <T>(fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
  const cdp = await context.newCDPSession(page);
  const centre = async (sel: string) => {
    const r = (await page.locator(sel).boundingBox())!;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  for (const sel of ['.tc-fire']) {
    const c = await centre(sel);
    const yaw0 = await game((g) => g.yaw);
    await touch(cdp, 'touchStart', [{ ...c, id: 1 }]);
    for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', [{ x: c.x + i * 12, y: c.y, id: 1 }]);
    await page.waitForTimeout(200);
    await touch(cdp, 'touchEnd', []);
    expect(Math.abs((await game((g) => g.yaw)) - yaw0), `${sel} drag turns the view`).toBeGreaterThan(0.2);
  }

  // Crouch: a tap crouches, a hold goes prone.
  const cr = await centre('.tc-crouch');
  await touch(cdp, 'touchStart', [{ ...cr, id: 2 }]);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => game((g) => g.touch.stance), { timeout: 10_000 }).toBe(1);
  await touch(cdp, 'touchStart', [{ ...cr, id: 2 }]);
  await page.waitForTimeout(700);
  await touch(cdp, 'touchEnd', []);
  await expect.poll(() => game((g) => g.touch.stance), { timeout: 10_000 }).toBe(2);

  // The minimap is the map button.
  await expect(page.locator('.mp.on')).toHaveCount(0);
  await page.locator('.mm').tap();
  await expect(page.locator('.mp.on')).toHaveCount(1);
  expect(errors).toEqual([]);
  await context.close();
});
