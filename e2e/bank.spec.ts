import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// Like the casino test, the heist gets a world of its own: no traffic or pedestrians in the way, and police off,
// so officers answering the alarm can't shoot the robber on the way to the drop-off (heat is covered by unit tests).
// Players start on the avenue sidewalk outside Biscayne Mutual's Harbor Key branch (shared/bank/geometry.ts), facing
// its bronze doors, with a getaway car parked at the kerb facing up avenue 0 towards the causeway.
const PORT = 8789;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '-5,-172,1.5708', CAR_AT: '-4,-177.5,3.1416' }, stdio: 'ignore' });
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
  holdup: boolean;
  keycard: number;
  dial: number;
  you: { bag: number; bagging: number; dialTarget: number };
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  health: number;
  cash: number;
  self: { x: number; z: number; vx?: number; vz?: number; vehicle?: number } | null;
  bank: BankView | null;
  bankPrompt: { action: string | null; item?: number } | null;
  bankDial: { open: boolean; value: number };
  aiming: boolean;
  heistBags: number;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  bankAction(action: number, item?: number): void;
}

// Action codes are BankActionCode in shared/net/bank-codec.ts: Rob 1, Collect 2, Drill 3, Charge 4, Restart 5, Cut 6, Grab 7,
// Keycard 8, Dial 9.
const CHARGE = 4;
const CUT = 6;
const GRAB = 7;
const KEYCARD = 8;
const DIAL = 9;

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const bankAction = (page: Page, action: number, item = 0) => page.evaluate(([code, it]) => (window as unknown as { __game: GameDebug }).__game.bankAction(code!, it), [action, item]);

async function join(page: Page, server = SERVER): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(server)}`);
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
            const s = g.self;
            // Between snapshots after a reconnect there is briefly no player: keep polling.
            if (!s) return 999;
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
      .catch(async (e: Error) => {
        const at = await game(page, (g) => g.self).catch(() => null);
        throw new Error(`${e.message}
heading for (${x}, ${z}) from ${JSON.stringify(at)}; last distances: ${track.join(' ')}`);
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

/** Inside the branch's walls (shared/bank/geometry.ts inBankRoom). */
const inBank = async (page: Page): Promise<boolean> => {
  const s = await game(page, (g) => g.self);
  return !!s && s.x > -28 && s.x < -9 && s.z > -186 && s.z < -169;
};

test('a robber blows the vault, bags a cart and cashes it in at the garage while another player watches', async ({ browser }) => {
  test.setTimeout(480_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  // Through the bronze doors into the banking hall: A to the middle of the hall, B by the lounge.
  await Promise.all(
    [
      [a, [[-15, -174.5]]],
      [b, [[-11.5, -174.5], [-12, -172]]],
    ].map(async ([page, path]) => {
      // Square on to the doors first, so nobody clips the wall beside them.
      await walk(page as Page, [[-7.4, -174.5]], 0.6);
      await walk(page as Page, path as [number, number][], 1);
      await expect.poll(() => inBank(page as Page)).toBe(true);
    }),
  );
  // Both clients have the branch as the server has it.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault)).toBe('sealed');

  // A goes through the staff gate at the north end of the teller counter to the vault door and plants a charge.
  // Waypoints get 1.5 m of slack, so the tight turns (the gate, the vault doorway) are walks of their own.
  await walk(a, [[-18, -179.4]], 0.8);
  await walk(a, [[-21.6, -179.45]], 0.5);
  await walk(a, [[-24, -178.9]], 0.6);
  await prompted(a, 'drill');
  await bankAction(a, CHARGE);
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault)).toBe('fuse');
  expect(await game(b, (g) => g.bank?.alarm)).toBe(true);
  // Five seconds later it blows: the door opens for everyone, and the robber next to it is hurt.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault), { timeout: 20_000 }).toBe('open');
  expect(await game(a, (g) => g.health)).toBeLessThan(100);

  // Through the round door to the cash cart against the vault's west wall, and bag it.
  await walk(a, [[-24, -180.9]], 0.5);
  await walk(a, [[-25.95, -181.4]], 0.6);
  await walk(a, [[-25.95, -182.4]], 0.5);
  await prompted(a, 'grab');
  const item = (await game(a, (g) => g.bankPrompt?.item))!;
  await bankAction(a, GRAB, item);
  await expect.poll(() => game(a, (g) => g.bank?.you.bag), { timeout: 20_000 }).toBe(200);
  const robber = await game(a, (g) => g.playerId);
  // B sees the cart gone, A carrying the bag, and the bag on A's back.
  await expect.poll(() => game(b, (g) => g.bank?.carriers)).toEqual([{ id: robber, value: 200 }]);
  expect((await game(b, (g) => g.bank!.loot)) & (1 << item)).not.toBe(0);
  await expect.poll(() => game(b, (g) => g.heistBags)).toBe(1);

  // Out of the vault, back through the staff gate and the front doors, then down avenue 0 over the causeway to Bayfront
  // Motor Works on the mainland.
  await walk(a, [[-24, -180.9]], 0.5);
  await walk(a, [[-24, -178.6]], 0.6);
  await walk(a, [[-21.6, -179.45]], 0.5);
  await walk(a, [[-18, -179.4]], 0.8);
  await walk(a, [[-15, -174.5], [-7.4, -174.5]], 1);
  await expect.poll(() => inBank(a)).toBe(false);
  const before = await game(a, (g) => g.cash);
  // Into the getaway car and straight up avenue 0 over the causeway to the mainland, brake, and walk the last stretch.
  await walk(a, [[-5.6, -177.5]], 1.2);
  await game(a, (g) => g.press('KeyE', true));
  await a.waitForTimeout(150);
  await game(a, (g) => g.press('KeyE', false));
  await expect.poll(() => game(a, (g) => g.self?.vehicle ?? 0)).toBeGreaterThan(0);
  await game(a, (g) => g.press('KeyW', true));
  await expect.poll(() => game(a, (g) => g.self?.z ?? -999), { timeout: 120_000, intervals: [200] }).toBeGreaterThan(-5);
  await game(a, (g) => g.press('KeyW', false));
  await game(a, (g) => g.press('KeyS', true));
  await expect.poll(() => game(a, (g) => Math.hypot(g.self?.vx ?? 9, g.self?.vz ?? 9)), { timeout: 30_000, intervals: [100] }).toBeLessThan(2);
  await game(a, (g) => g.press('KeyS', false));
  await game(a, (g) => g.press('Space', true));
  await expect.poll(() => game(a, (g) => Math.hypot(g.self?.vx ?? 9, g.self?.vz ?? 9)), { timeout: 30_000, intervals: [200] }).toBeLessThan(0.3);
  await game(a, (g) => g.press('Space', false));
  await game(a, (g) => g.press('KeyE', true));
  await a.waitForTimeout(150);
  await game(a, (g) => g.press('KeyE', false));
  await expect.poll(() => game(a, (g) => g.self?.vehicle ?? 0)).toBe(0);
  const parked = (await game(a, (g) => g.self))!;
  await walk(a, [[parked.x + 3, parked.z], [3, 63], [12, 63]], 1.5, true);
  await expect.poll(() => game(a, (g) => g.bank?.you.bag), { timeout: 20_000 }).toBe(0);
  await expect.poll(() => game(a, (g) => g.cash), { timeout: 20_000 }).toBe(before + 200);
  await expect.poll(() => game(b, (g) => g.bank?.carriers.length)).toBe(0);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});

test('the quiet job: cut the alarm, hold the bank up, take the manager\'s keycard and crack the vault dial with no alarm', async ({ browser }) => {
  test.setTimeout(420_000);
  // A world of its own, so the vault isn't still time-locked from the loud job.
  const port = 8812;
  const url = `http://127.0.0.1:${port}`;
  const quietServer = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '-15,-174.5,1.5708' },
    stdio: 'ignore',
  });
  try {
    await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
    const viewport = { width: 480, height: 270 };
    const a = await (await browser.newContext({ viewport })).newPage();
    const b = await (await browser.newContext({ viewport })).newPage();
    const errors: string[] = [];
    for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
    await join(a, url);
    await join(b, url);

    // Both start in the banking hall (the walk in is the loud job's test); B stays there. A goes through the security
    // room door and cuts the alarm panel.
    await walk(a, [[-18, -179.4]], 0.8);
    await walk(a, [[-18.6, -179.3]], 0.5);
    await walk(a, [[-18.6, -181.2]], 0.5);
    await walk(a, [[-19.2, -183.2]], 0.6);
    await prompted(a, 'cut');
    await bankAction(a, CUT);
    await expect.poll(() => game(b, (g) => g.bank?.holdup === false && g.bank?.alarm === false)).toBe(true);

    // Gun up in the branch: a hold-up. Everyone gets down; the alarm stays quiet because the panel is cut.
    await game(a, (g) => { g.aiming = true; });
    for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.holdup)).toBe(true);
    await game(a, (g) => { g.aiming = false; });
    expect(await game(b, (g) => g.bank?.alarm)).toBe(false);

    // Out of the security room, into the manager's glass office for the keycard.
    await walk(a, [[-18.6, -181.2]], 0.5);
    await walk(a, [[-18.6, -179]], 0.6);
    await walk(a, [[-12.4, -179]], 0.6);
    await walk(a, [[-12.4, -181.3]], 0.6);
    await prompted(a, 'keycard');
    await bankAction(a, KEYCARD);
    const robber = await game(a, (g) => g.playerId);
    for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.keycard)).toBe(robber);

    // Round through the staff gate to the vault door, and crack the dial with the keys, as a player would.
    await walk(a, [[-12.4, -179]], 0.6);
    await walk(a, [[-18, -179.4]], 0.8);
    await walk(a, [[-21.6, -179.45]], 0.5);
    await walk(a, [[-24, -178.9]], 0.6);
    await prompted(a, 'dial');
    await a.keyboard.press('KeyE');
    await expect.poll(() => game(a, (g) => g.bankDial.open)).toBe(true);
    for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault)).toBe('dialing');
    // The dial's own keys: a turn moves it, and E tries the number showing (a miss, most likely: two are allowed).
    await a.keyboard.press('ArrowRight');
    await a.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => game(a, (g) => g.bankDial.value)).toBe(6);
    await a.keyboard.press('KeyE');
    await a.waitForTimeout(2000);
    // Then each number as the dial sends it, once the server has answered the last try.
    for (let tries = 0; tries < 6 && (await game(a, (g) => g.bank?.vault)) === 'dialing'; tries++) {
      const step = (await game(a, (g) => g.bank?.dial))!;
      await bankAction(a, DIAL, await game(a, (g) => g.bank!.you.dialTarget));
      await expect.poll(() => game(a, (g) => (g.bank?.vault === 'dialing' ? g.bank.dial : 99)), { timeout: 60_000 }).toBeGreaterThan(step);
    }
    for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.bank?.vault), { timeout: 60_000 }).toBe('open');
    // The dial closes itself, nobody heard a thing, and the robber is unhurt (no charge).
    await expect.poll(() => game(a, (g) => g.bankDial.open)).toBe(false);
    expect(await game(b, (g) => g.bank?.alarm)).toBe(false);
    expect(await game(a, (g) => g.health)).toBe(100);

    // In through the round door to the west cart, and bag it.
    await walk(a, [[-24, -180.9]], 0.5);
    await walk(a, [[-25.95, -181.4]], 0.6);
    await walk(a, [[-25.95, -182.4]], 0.5);
    await prompted(a, 'grab');
    const item = (await game(a, (g) => g.bankPrompt?.item))!;
    await bankAction(a, GRAB, item);
    await expect.poll(() => game(a, (g) => g.bank?.you.bag), { timeout: 20_000 }).toBe(200);
    await expect.poll(() => game(b, (g) => g.bank?.carriers)).toEqual([{ id: robber, value: 200 }]);
    expect(await game(b, (g) => g.bank?.alarm)).toBe(false);

    expect(errors).toEqual([]);
    await a.context().close();
    await b.context().close();
  } finally {
    quietServer.kill('SIGTERM');
  }
});
