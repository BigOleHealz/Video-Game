import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// Like the casino test, the heist gets a world of its own: no traffic or pedestrians in the way, and police off,
// so officers answering the alarm can't shoot the robber on the way to the drop-off (heat is covered by unit tests).
const PORT = 8789;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface BankView {
  vault: string;
  alarm: boolean;
  loot: number;
  carriers: { id: number; value: number }[];
  you: { bag: number; bagging: number };
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  health: number;
  cash: number;
  self: { x: number; z: number } | null;
  bank: BankView | null;
  bankRoom: boolean;
  bankPrompt: { action: string | null; item?: number } | null;
  heistBags: number;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  bankAction(action: number, item?: number): void;
}

// Action codes are BankActionCode in shared/net/bank-codec.ts: Rob 1, Collect 2, Drill 3, Charge 4, Restart 5, Cut 6, Grab 7.
const CHARGE = 4;
const GRAB = 7;

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const bankAction = (page: Page, action: number, item = 0) => page.evaluate(([code, it]) => (window as unknown as { __game: GameDebug }).__game.bankAction(code!, it), [action, item]);

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/**
 * Walks to within `reach` metres of each point in turn, steering at it as it goes. A slow client can carry the player
 * a metre past the last point after W comes up (the vault's prompts need 1.05 m), so it checks where the player
 * came to rest and steps back in, up to five times.
 *
 * The last 4 m are walked at walking pace (Alt): the poll re-aims and samples the distance only every few hundred
 * milliseconds on a busy runner, and at the 3.4 m/s default pace the player crossed more than twice `reach` between
 * samples, so they overshot, turned and overshot again without ever being sampled within reach (#89: 0.79 to 1.28 m
 * short of the vault door for the full 90 s with nothing in the way). At 1.6 m/s a pass through the point is always
 * sampled within reach. Reading, aiming and the keys go in one evaluate, so there's no round trip between them.
 */
async function walk(page: Page, points: [number, number][], reach = 1, sprint = false): Promise<void> {
  if (sprint) await game(page, (g) => g.press('ShiftLeft', true));
  const track: string[] = [];
  const approach = async (x: number, z: number, within: number, last: boolean) => {
    await expect
      .poll(
        async () => {
          const d = await page.evaluate(([tx, tz, near, slow]) => {
            const g = (window as unknown as { __game: GameDebug }).__game;
            const s = g.self!;
            const away = Math.hypot(s.x - tx!, s.z - tz!);
            const careful = !!slow && away < 4;
            if (careful) g.press('ShiftLeft', false);
            g.press('AltLeft', careful);
            g.setYaw(Math.atan2(-(tx! - s.x), -(tz! - s.z)));
            g.press('KeyW', away >= near!);
            return away;
          }, [x, z, within, last ? 1 : 0]);
          track.push(d.toFixed(2));
          if (track.length > 40) track.shift();
          return d;
        },
        { timeout: 90_000, intervals: [100] },
      )
      .toBeLessThan(within)
      .catch((e: Error) => {
        throw new Error(`${e.message}
heading for (${x}, ${z}); last distances: ${track.join(' ')}`);
      });
  };
  for (const [i, [x, z]] of points.entries()) {
    const last = i === points.length - 1;
    await approach(x, z, last ? reach : Math.max(reach, 1.5), last);
    if (!last) continue;
    if (sprint) await game(page, (g) => g.press('ShiftLeft', false));
    for (let tries = 0; tries < 5; tries++) {
      await game(page, (g) => g.press('KeyW', false));
      await page.waitForTimeout(400);
      const s = (await game(page, (g) => g.self))!;
      if (Math.hypot(s.x - x, s.z - z) < reach) break;
      await approach(x, z, reach, true);
    }
  }
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('AltLeft', false));
  if (sprint) await game(page, (g) => g.press('ShiftLeft', false));
  await page.waitForTimeout(400);
}

/** Waits for the bank prompt to offer `action`; if it doesn't, the failure says where the player stood. */
async function prompted(page: Page, action: string): Promise<void> {
  await expect.poll(() => game(page, (g) => g.bankPrompt?.action)).toBe(action).catch(async (e: Error) => {
    throw new Error(`${e.message}\nplayer at ${JSON.stringify(await game(page, (g) => g.self))}, prompt ${JSON.stringify(await game(page, (g) => g.bankPrompt))}`);
  });
}

const tapUse = async (page: Page): Promise<void> => {
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(120);
  await game(page, (g) => g.press('KeyE', false));
};

test('a robber blows the vault, bags a cart and cashes it in at the garage while another player watches', async ({ browser }) => {
  test.setTimeout(300_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await join(a);
  await join(b);

  // Across avenue 0 on the street-27 sidewalk to the bank's door, and in.
  await Promise.all(
    [a, b].map(async (page) => {
      await walk(page, [[6.5, 33.6], [-19, 33.6]], 1.2, true);
      await tapUse(page);
      await expect.poll(() => game(page, (g) => g.bankRoom), { timeout: 20_000 }).toBe(true);
    }),
  );
  // Both clients have the branch as the server has it.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault)).toBe('sealed');

  // A walks up to the vault door and plants a charge; B stays across the lobby.
  await walk(a, [[-10.2, 146]], 0.6);
  await prompted(a, 'drill');
  await bankAction(a, CHARGE);
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault)).toBe('fuse');
  expect(await game(b, (g) => g.bank?.alarm)).toBe(true);
  // Five seconds later it blows: the door opens for everyone, and the robber next to it is hurt.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault), { timeout: 20_000 }).toBe('open');
  expect(await game(a, (g) => g.health)).toBeLessThan(100);

  // Through the door to the first cash cart, and bag it.
  await walk(a, [[-7.2, 146], [-6.5, 141.5]], 0.5);
  await prompted(a, 'grab');
  const item = (await game(a, (g) => g.bankPrompt?.item))!;
  await bankAction(a, GRAB, item);
  await expect.poll(() => game(a, (g) => g.bank?.you.bag), { timeout: 20_000 }).toBe(200);
  const robber = await game(a, (g) => g.playerId);
  // B sees the cart gone, A carrying the bag, and the bag on A's back.
  await expect.poll(() => game(b, (g) => g.bank?.carriers)).toEqual([{ id: robber, value: 200 }]);
  expect((await game(b, (g) => g.bank!.loot)) & (1 << item)).not.toBe(0);
  await expect.poll(() => game(b, (g) => g.heistBags)).toBe(1);

  // Out of the vault and the branch, then down avenue 0 to Bayfront Motor Works.
  await walk(a, [[-7.2, 146], [-10.5, 146], [-19, 151]], 0.8);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.bankRoom), { timeout: 20_000 }).toBe(false);
  const before = await game(a, (g) => g.cash);
  await walk(a, [[0, 33.6], [0, 63], [12, 63]], 1.5, true);
  await expect.poll(() => game(a, (g) => g.bank?.you.bag), { timeout: 20_000 }).toBe(0);
  await expect.poll(() => game(a, (g) => g.cash), { timeout: 20_000 }).toBe(before + 200);
  await expect.poll(() => game(b, (g) => g.bank?.carriers.length)).toBe(0);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
