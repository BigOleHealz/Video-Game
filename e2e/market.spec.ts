import { spawn, type ChildProcess } from 'node:child_process';
import { COUNTER_SIZE, MARKET_ALLEY, STALLS } from '../packages/shared/src/market';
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
 * Walks to within `reach` metres of each point in turn, steering at it as it goes. For the open streets: it steers
 * every poll, so a page that reacts a few hundred ms late wanders off its line by a metre or more.
 */
async function walk(page: Page, points: [number, number][], reach = 1, sprint = false): Promise<void> {
  if (sprint) await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  const face = (sx: number, sz: number, x: number, z: number) =>
    page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - sx, z - sz]);
  for (const [i, [x, z]] of points.entries()) {
    const last = i === points.length - 1;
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
          const left = Math.hypot(s.x - x, s.z - z);
          // Close in at walking pace, and if it still isn't closing in, stop, face the point and go again. Steered at a
          // point every poll, a page that reacts a few hundred ms late orbits it about a metre out and never arrives
          // (towers.spec's walkTo had the same and does the same).
          const near = left < target + 2;
          if (near !== walking) {
            walking = near;
            await game(page, near ? (g) => g.press('AltLeft', true) : (g) => g.press('AltLeft', false));
          }
          best = Math.min(best, left);
          stalled = left > best - 0.05 ? stalled + 1 : 0;
          if (near && stalled >= 8) {
            await game(page, (g) => g.press('KeyW', false));
            await face(s.x, s.z, x, z);
            await page.waitForTimeout(400);
            await game(page, (g) => g.press('KeyW', true));
            stalled = 0;
            best = Infinity;
            return left;
          }
          await face(s.x, s.z, x, z);
          return left;
        },
        { timeout: 120_000, intervals: [100] },
      )
      .toBeLessThan(target)
      .catch(async (e: Error) => {
        const s = (await game(page, (g) => g.self))!;
        throw new Error(`stuck at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) on the way to (${x}, ${z}); last polls ${trail.join(' ')}\n${e.message}`);
      });
    if (walking && !last) await game(page, (g) => g.press('AltLeft', false));
  }
  // Let go of W first: letting go of the walk key first broke into a run for as long as the page took to answer.
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('AltLeft', false));
  if (sprint) await game(page, (g) => g.press('ShiftLeft', false));
  await page.waitForTimeout(400);
}

/**
 * One straight step at walking pace along x or z, facing exactly that way: walks until the shopper reaches `to` (or the
 * game serves them at `stall`), lets go, and waits until they stand still. Nothing steers on the way, so a page that
 * reacts late overshoots along the line, never off it; and it watches from inside the page, letting go on the frame
 * nearest `to` (allowing for the coast to a stop), so even a page that draws a frame every half second, walking most
 * of a metre a frame, stops within half a frame's walk of it.
 */
async function step(page: Page, axis: 'x' | 'z', to: number, stall = -1): Promise<{ x: number; z: number }> {
  return page.evaluate(
    async ([axis, to, stall]) => {
      const g = (window as unknown as { __game: GameDebug & { self: { x: number; z: number; vx: number; vz: number } } }).__game;
      const at = () => g.self[axis as 'x' | 'z'];
      const sign = Math.sign((to as number) - at());
      // yaw 0 faces -Z, π/2 faces -X.
      g.setYaw(axis === 'x' ? (sign > 0 ? -Math.PI / 2 : Math.PI / 2) : sign > 0 ? Math.PI : 0);
      g.press('AltLeft', true);
      g.press('KeyW', true);
      const until = (done: () => boolean) =>
        new Promise<void>((resolve) => {
          const t0 = performance.now();
          const id = setInterval(() => {
            if (done() || performance.now() - t0 > 30_000) {
              clearInterval(id);
              resolve();
            }
          }, 20);
        });
      // How far the last frame moved the shopper, and the coast from a walk to a stop (WALK_SPEED / ACCELERATION in
      // shared/movement).
      let last = at();
      let frame = 0;
      const coast = 1.6 / 12;
      await until(() => {
        if (g.marketPanel?.stall === stall) return true;
        const now = at();
        if (now !== last) {
          frame = Math.abs(now - last);
          last = now;
        }
        return ((to as number) - now) * sign <= frame / 2 + coast;
      });
      g.press('KeyW', false);
      g.press('AltLeft', false);
      await until(() => Math.hypot(g.self.vx, g.self.vz) < 0.02);
      return { x: g.self.x, z: g.self.z };
    },
    [axis, to, stall] as const,
  );
}

/** Steps along `axis` until the shopper stands between `lo` and `hi` on it, aiming at the middle. */
async function stepInto(page: Page, axis: 'x' | 'z', lo: number, hi: number): Promise<void> {
  const trail: string[] = [];
  for (let i = 0; i < 8; i++) {
    const s = (await game(page, (g) => g.self))!;
    trail.push(`${s.x.toFixed(2)},${s.z.toFixed(2)}`);
    if (s[axis] >= lo && s[axis] <= hi) return;
    await step(page, axis, (lo + hi) / 2);
  }
  throw new Error(`couldn't stop with ${axis} between ${lo} and ${hi}: stopped at ${trail.join(' ')}`);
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

  // North up avenue 0's east sidewalk, over the causeway onto Harbor Key, to the alley between the market halls, then
  // to Nora's counter (stall 2) on the alley's south side in straight steps, each from a standstill:
  // - west of the halls' corners (x 8), north into the strip between Nora's and Isabel's counter fronts;
  // - east along it until Nora serves the shopper, or failing that (nearer Isabel's, who serves first there) until level
  //   with Nora's counter, then south into its front.
  // The shopper is 0.3 m round, so anywhere on the strip clears Isabel's counter, and walking east they are served
  // before they could touch the end of Nora's. The alley used to be walked steering at points like the street, and on a
  // slow runner that ended in the 0.75 m gap behind Nora's counter, pushing on its back from the keeper's side, never
  // served ("stuck at (11.50, -185.43)", #1636): the shopper ran on north past the alley's line for as long as the page
  // took to answer, the lagging steer back crossed the line and ran on toward the south hall's wall, and the next steer
  // east slid along the counter's back.
  const nora = STALLS[2]!;
  const isabel = STALLS[0]!;
  const noraFront = nora.z + nora.side * (COUNTER_SIZE.d / 2);
  const isabelFront = isabel.z + isabel.side * (COUNTER_SIZE.d / 2);
  const served = () => game(a, (g) => g.marketPanel?.stall);
  await walk(a, [[6.5, -150], [6.5, -183]], 2.5, true);
  await stepInto(a, 'x', MARKET_ALLEY.west - 2.5, MARKET_ALLEY.west - 0.8);
  await stepInto(a, 'z', isabelFront + 0.35, noraFront - 0.05);
  await step(a, 'x', nora.x, nora.id);
  if ((await served()) !== nora.id) {
    await stepInto(a, 'x', nora.x - (COUNTER_SIZE.w / 2 - 0.3), nora.x + (COUNTER_SIZE.w / 2 - 0.3));
    await step(a, 'z', nora.z, nora.id);
  }
  await expect.poll(() => game(a, (g) => g.marketPanel?.stall)).toBe(2);
  const title = await game(a, (g) => g.marketPanel!.title);
  expect(title).toContain('Nora');

  await a.evaluate(([action, stall, item]) => (window as unknown as { __game: GameDebug }).__game.marketAction(action!, stall!, item!), [BUY, 2, SNACK]);
  // A reply is on screen for 2.5 s: look for it first and often, or a slow page's polls outlast it.
  await expect.poll(() => game(a, (g) => g.marketNotice), { intervals: [100] }).toBe('Bought it.');
  await expect.poll(() => game(a, (g) => g.market?.you.items.snack)).toBe(1);
  await expect.poll(() => game(a, (g) => g.cash), { timeout: 20_000 }).toBe(92);
  // B, back at the spawn, sees Nora's stall one snack down; B's own pockets are still empty.
  await expect.poll(() => game(b, (g) => g.market?.stalls[2]!.stock.snack)).toBe(5);
  expect(await game(b, (g) => g.market?.you.items.snack)).toBe(0);

  // At full health the snack stays in the pocket, with the reason shown.
  await a.evaluate(([action, stall, item]) => (window as unknown as { __game: GameDebug }).__game.marketAction(action!, stall!, item!), [USE, 0, SNACK]);
  await expect.poll(() => game(a, (g) => g.marketNotice), { intervals: [100] }).toBe('You already have full health.');
  expect(await game(a, (g) => g.market?.you.items.snack)).toBe(1);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
