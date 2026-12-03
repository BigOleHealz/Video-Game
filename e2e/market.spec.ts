import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own, like the casino and bank tests: no traffic or pedestrians on the long walk to Harbor Key,
// police off, and $100 each to shop with. The shopkeepers are posted regardless of PEDS.
const PORT = 8790;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', STARTING_CASH: '100', BRIDGES: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Stock {
  snack: number;
  wrap: number;
  tape: number;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  cash: number;
  self: { x: number; z: number } | null;
  market: { stalls: { down: boolean; stock: Stock }[]; you: { items: Stock } } | null;
  marketPanel: { stall: number; title: string; buttons: { action: number; item: number }[] } | null;
  marketNotice: string;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  marketAction(action: number, stall: number, item: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/**
 * Walks to within `reach` metres of each point in turn, steering at it as it goes. `arrived` ends the last leg early: it is
 * the game's own answer to "is the shopper at the counter", which a distance to a point can't give on a slow page that
 * reacts a few hundred milliseconds late and so rides back and forth along a counter 2.2 m wide.
 */
async function walk(page: Page, points: [number, number][], reach = 1, sprint = false, arrived?: (g: GameDebug) => boolean): Promise<void> {
  if (sprint) await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  for (const [i, [x, z]] of points.entries()) {
    const last = i === points.length - 1;
    await expect
      .poll(
        async () => {
          const s = (await game(page, (g) => g.self))!;
          await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
          if (last && arrived && (await game(page, arrived))) {
            // Stop, let the shopper settle, and only then call it arrived: a lagging page sees "served" while still
            // walking past the counter's end, and a stop there coasts out of reach.
            await game(page, (g) => g.press('KeyW', false));
            await page.waitForTimeout(600);
            if (await game(page, arrived)) return 0;
            await game(page, (g) => g.press('KeyW', true));
          }
          return Math.hypot(s.x - x, s.z - z);
        },
        { timeout: 120_000, intervals: [100] },
      )
      .toBeLessThan(last ? reach : Math.max(reach, 1.5));
  }
  await game(page, (g) => g.press('KeyW', false));
  if (sprint) await game(page, (g) => g.press('ShiftLeft', false));
  await page.waitForTimeout(400);
}

// MarketActionCode in shared/market: Buy 1, Take 2, TakeAll 3, Use 4. Goods in order: snack 0, wrap 1, tape 2.
const BUY = 1;
const USE = 4;
const SNACK = 0;

test('a shopper walks over the causeway to Harbor Key Market and buys a snack, and the other player sees the stock go', async ({ browser }) => {
  test.setTimeout(360_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  // Both clients have the four counters as the server stocks them.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.market?.stalls.map((s) => s.stock.snack))).toEqual([0, 2, 6, 0]);

  // North up avenue 0's east sidewalk, over the causeway onto Harbor Key, and into the alley between the market halls
  // to the counter on its south side (stall 2, Nora's).
  // The last few metres at a walk: a sprint overshoots the counter while a slow software-rendered page answers.
  // Keep to the south half of the alley (z -186.6): at its middle (-187) Nora's and Isabel's counter fronts are
  // nearly equally far, and a few centimetres of drift north handed the shopper to Isabel's (CI: stall 0, not 2).
  await walk(a, [[6.5, -150], [6.5, -186.6]], 2.5, true);
  // Into the alley, north of Nora's counter front (z -186.25), before turning for it. The sprint leg can stop up to 2.5 m
  // short, south of that line (z -185.x), and from there the straight line to the counter stays south of its front and
  // runs into the counter's west end (x 10.4), where the shopper stood pressing on it, 1.4 m from the point and never
  // served (CI: 1.51 m for two minutes).
  await walk(a, [[9, -186.8]], 0.6);
  // The last step aims into Nora's counter (its customer edge is z -186.25), so the counter stops the shopper with their
  // back to Isabel's: at the counter (z about -186.55) Nora's front is 0.3 m away and Isabel's 1.2 m. Aiming at a point
  // in the open alley let a 0.6 m reach end up to z -187.2, past the middle, where Isabel's counter is nearer.
  // The walk ends when the game serves the shopper at Nora's counter (stall 2), not at a distance from one point: the
  // counter is 2.2 m wide, and a slow runner steering with a few hundred ms of lag rode past x 11.5 by a metre (CI: 0.92
  // to 1.09 m from the point, a metre from Nora's counter front the whole time).
  await walk(a, [[11.5, -186.2]], 0.6, false, (g) => g.marketPanel?.stall === 2);
  await expect.poll(() => game(a, (g) => g.marketPanel?.stall)).toBe(2);
  const title = await game(a, (g) => g.marketPanel!.title);
  expect(title).toContain('Nora');

  await a.evaluate(([action, stall, item]) => (window as unknown as { __game: GameDebug }).__game.marketAction(action!, stall!, item!), [BUY, 2, SNACK]);
  await expect.poll(() => game(a, (g) => g.market?.you.items.snack)).toBe(1);
  await expect.poll(() => game(a, (g) => g.cash), { timeout: 20_000 }).toBe(92);
  expect(await game(a, (g) => g.marketNotice)).toBe('Bought it.');
  // B, back at the spawn, sees Nora's stall one snack down; B's own pockets are still empty.
  await expect.poll(() => game(b, (g) => g.market?.stalls[2]!.stock.snack)).toBe(5);
  expect(await game(b, (g) => g.market?.you.items.snack)).toBe(0);

  // At full health the snack stays in the pocket, with the reason shown.
  await a.evaluate(([action, stall, item]) => (window as unknown as { __game: GameDebug }).__game.marketAction(action!, stall!, item!), [USE, 0, SNACK]);
  await expect.poll(() => game(a, (g) => g.marketNotice)).toBe('You already have full health.');
  expect(await game(a, (g) => g.market?.you.items.snack)).toBe(1);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
