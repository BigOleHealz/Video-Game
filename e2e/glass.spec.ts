import { expect, test, type Page } from './fixtures';

interface Pane {
  id: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  width: number;
  broken: boolean;
}

interface GameDebug {
  snapshots: number;
  self: { x: number; z: number } | null;
  glass: { broken: number; shards: number; panes: number };
  panes(x: number, y: number, z: number, r: number): Pane[];
  aim(x: number, y: number, z: number): boolean;
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

const brokenOn = (page: Page, pane: Pane) =>
  page.evaluate((p) => (window as unknown as { __game: GameDebug }).__game.panes(p.x, 2, p.z, 6).find((q) => q.id === p.id)?.broken ?? null, pane);

test('a shot window breaks for the shooter, for someone watching, and for someone who joins later', async ({ browser }) => {
  // Three clients join one after another, and a cold CI runner takes up to half a minute each.
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  // Every client leaves when the test ends, pass or fail: players left standing at the spawn get in the way of the
  // next spec's shots.
  const pages = [a, b];
  try {
    const errors: string[] = [];
    for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
    await Promise.all([join(a), join(b)]);

    // The nearest ground-floor pane A has a clear shot at that nobody broke yet (the server outlives tests).
    const pane = await game(a, (g) => {
      const me = g.self!;
      const near = g.panes(me.x, 1.5, me.z, 40).filter((p) => p.y === 0 && !p.broken);
      near.sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z));
      for (const p of near) {
        const mx = p.x + (p.dx * p.width) / 2;
        const mz = p.z + (p.dz * p.width) / 2;
        if (Math.hypot(mx - me.x, mz - me.z) > 4 && g.aim(mx, 1.8, mz)) return p;
      }
      return null;
    });
    expect(pane).not.toBeNull();
    expect(await brokenOn(b, pane!)).toBe(false);

    // Keep aiming at the pane while the trigger is held, as drive-by.spec does: the aim is worked out from where A stands
    // once, so a nudge (a pedestrian or B bumping A at the crowded spawn) swings every later round off the pane.
    // The wait is counted in rounds A fired, not seconds: a starved CI runner draws a frame every 2-4 s, and the client
    // sends at most a quarter second of input a frame, so 10 s once let only 9 of the carbine's rounds out and the pane
    // went a moment after the wait gave up (#1151). A full magazine at it must break it (three hits do).
    const aimAtPane = (p: Pane) =>
      a.evaluate((q) => (window as unknown as { __game: GameDebug }).__game.aim(q.x + (q.dx * q.width) / 2, 1.8, q.z + (q.dz * q.width) / 2), p);
    const ammo = () => a.evaluate(() => (window as unknown as { __game: { ammo: number } }).__game.ammo);
    await aimAtPane(pane!);
    let last = await ammo();
    await game(a, (g) => g.press('Mouse0', true));
    let rounds = 0;
    const giveUp = Date.now() + 60_000;
    while (rounds < 30 && Date.now() < giveUp && !(await brokenOn(a, pane!))) {
      await aimAtPane(pane!);
      const now = await ammo();
      if (now < last) rounds += last - now;
      last = now;
      await a.waitForTimeout(250);
    }
    // The last rounds' break comes back with a later snapshot.
    await expect.poll(() => brokenOn(a, pane!), { message: `the pane breaks for the shooter (${rounds} rounds fired)`, timeout: 5_000 }).toBe(true);
    await game(a, (g) => g.press('Mouse0', false));
    await expect.poll(() => brokenOn(b, pane!), { timeout: 10_000 }).toBe(true);

    // A joiner is caught up on the log. A leaves first, so a cold runner draws two clients, not three.
    await a.context().close();
    const c = await (await browser.newContext()).newPage();
    pages.push(c);
    c.on('pageerror', (e) => errors.push(e.message));
    await join(c);
    await expect.poll(() => brokenOn(c, pane!), { timeout: 10_000 }).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(pages.map((p) => p.context().close().catch(() => undefined)));
  }
});
