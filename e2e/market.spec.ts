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
 * `onLine` holds each leg to the straight line from where it starts: it steers at a point a metre ahead on the line, and
 * when the shopper has drifted more than half a metre off it, at the line half a metre back, so drift is taken out as it
 * builds instead of being steered round (a lagging page aimed at the end point drifted 1.3 m north into the gap behind
 * Nora's counter and pushed on its back: "stuck at (11.50, -185.43)", three CI runs on 2026-12-11).
 */
async function walk(page: Page, points: [number, number][], reach = 1, sprint = false, arrived?: (g: GameDebug) => boolean, onLine = false): Promise<void> {
  if (sprint) await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  const face = (sx: number, sz: number, x: number, z: number) =>
    page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - sx, z - sz]);
  let start = (await game(page, (g) => g.self))!;
  for (const [i, [x, z]] of points.entries()) {
    const last = i === points.length - 1;
    const from = { x: start.x, z: start.z };
    const len = Math.max(1e-6, Math.hypot(x - from.x, z - from.z));
    const ux = (x - from.x) / len;
    const uz = (z - from.z) / len;
    /** Where to steer from (sx, sz): the end point, or on `onLine` legs a point on the line (see above). */
    const aimAt = (sx: number, sz: number): [number, number] => {
      if (!onLine) return [x, z];
      const along = (sx - from.x) * ux + (sz - from.z) * uz;
      const off = Math.abs((sx - from.x) * uz - (sz - from.z) * ux);
      const t = Math.min(len, Math.max(0, along + (off > 0.5 ? -0.5 : 1)));
      return t >= len ? [x, z] : [from.x + ux * t, from.z + uz * t];
    };
    const target = last ? reach : Math.max(reach, 1.5);
    // The last positions polled, for the failure message: circling a point and pressing on something in the way look
    // the same in one final position.
    const trail: string[] = [];
    let walking = false;
    let best = Infinity;
    let stalled = 0;
    await expect
      .poll(
        async () => {
          const s = (await game(page, (g) => g.self))!;
          trail.push(`${s.x.toFixed(2)},${s.z.toFixed(2)}`);
          if (trail.length > 12) trail.shift();
          if (last && arrived && (await game(page, arrived))) {
            // Stop, let the shopper settle, and only then call it arrived: a lagging page sees "served" while still
            // walking past the counter's end, and a stop there coasts out of reach.
            await game(page, (g) => g.press('KeyW', false));
            await page.waitForTimeout(600);
            if (await game(page, arrived)) return 0;
            await game(page, (g) => g.press('KeyW', true));
          }
          const left = Math.hypot(s.x - x, s.z - z);
          // Close in at walking pace, and if it still isn't closing in, stop, face the point and go again. Steered at a
          // point every poll, a page that reacts a few hundred ms late orbits it about a metre out and never arrives
          // (CI: "stuck at (7.68, -186.11)" and "(6.57, -187.88) on the way to (6.5, -186.7)", 1.1 m out after two
          // minutes; towers.spec's walkTo had the same and does the same).
          // An `onLine` leg walks all the way: at a run, a page that reacts a few hundred ms late orbits the point a
          // metre ahead on the line instead of following it (CI: circling 1.2 m round (6.8, -185.7), "stuck at
          // (6.60, -186.15) on the way to (11.5, -186.7)", PR #1657).
          const near = onLine || left < target + 2;
          if (near !== walking) {
            walking = near;
            await game(page, near ? (g) => g.press('AltLeft', true) : (g) => g.press('AltLeft', false));
          }
          best = Math.min(best, left);
          stalled = left > best - 0.05 ? stalled + 1 : 0;
          if (near && stalled >= 8) {
            await game(page, (g) => g.press('KeyW', false));
            await face(s.x, s.z, ...aimAt(s.x, s.z));
            await page.waitForTimeout(400);
            await game(page, (g) => g.press('KeyW', true));
            stalled = 0;
            best = Infinity;
            return left;
          }
          await face(s.x, s.z, ...aimAt(s.x, s.z));
          return left;
        },
        { timeout: 120_000, intervals: [100] },
      )
      .toBeLessThan(target)
      .catch(async (e: Error) => {
        const s = (await game(page, (g) => g.self))!;
        throw new Error(`stuck at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) on the way to (${x}, ${z}); last polls ${trail.join(' ')}\n${e.message}`);
      });
    if (walking) await game(page, (g) => g.press('AltLeft', false));
    start = { ...start, x, z };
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
  // Sprint up the sidewalk to just short of the alley's mouth, walk the last metres to the alley's line, then walk
  // straight in along z -186.7 until the game serves the shopper at Nora's counter (stall 2).
  // - That line keeps clear of both halls' corners (x 8, z -185 and -189), and runs 0.45 m in front of Nora's counter
  //   front (z -186.25), so nothing on it can lead round the counter's ends. A leg aimed into the counter from the
  //   side let a lagging page slip past the counter's end into the gap behind it (0.75 m to the wall), where it pushed
  //   on the counter's back from the keeper's side and was never served (at 6x CPU throttling, stuck at (11.50, -185.43);
  //   CI's two-minute failures 1.51 m and 1.12 m short were most likely this or the halls' corners).
  // - On it, Nora's front is 0.45 m off and Isabel's (z -187.75) 1.05 m, so Nora serves; drift north toward Isabel's
  //   just isn't "arrived", and the walk steers back.
  // - The walk ends when the game serves the shopper, not at a distance from a point: a slow runner steering with a few
  //   hundred ms of lag rides on past any point by a metre, but stays in front of a 2.2 m counter.
  await walk(a, [[6.5, -150], [6.5, -183]], 2.5, true);
  await walk(a, [[6.5, -186.7]], 0.6);
  await walk(a, [[11.5, -186.7]], 0.6, false, (g) => g.marketPanel?.stall === 2, true);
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
