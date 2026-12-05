import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// The casino test walks across the map for minutes and fills a room, so it gets a world of its own:
// no traffic or pedestrians in the way, and no extra players for the other specs to count.
// The shoe is seeded so the deal is the same every run. Whatever it deals, the test copes: a dealer natural ends the round
// at once, an ace up stops at the insurance offer, and it checks the player's record as well as the phases it sees.
const PORT = 8788;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  // Real players start at $0; the test bets from a $500 stake. The shoe is seeded, so the deal is the same every run.
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', STARTING_CASH: '500', CASINO_SEED: '1' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface CasinoView {
  inside: boolean;
  phase: string;
  active: number;
  dealer: number[];
  seats: { player: number; state: string; hands: { cards: number[] }[]; outcome: string }[];
  you: { seat: number; cash: number; notice?: number; record: { wins: number; losses: number; pushes: number }; slot: { seq: number; reels: number[]; stake: number; payout: number } };
  roulette: { phase: string; winning: number; history: number[]; bets: { spot: number; amount: number }[]; table: { spot: number; amount: number }[]; staked: number; returned: number };
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number; mode?: number } | null;
  casino: CasinoView | null;
  casinoRoom: boolean;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  casinoAction(action: number, arg?: number): void;
}

// Action codes are CasinoActionCode in shared/net/casino-codec.ts: Bet 1, Hit 2, Stand 3, Double 4, Leave 5, Sit 6, Spin 7, Chip 8, ClearChips 9, Split 10, Insurance 11, DeclineInsurance 12, Surrender 13, Tip 14.
const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Walks to within `reach` metres of a point, steering at it as it goes. */
async function walkTo(page: Page, x: number, z: number, reach = 1, sprint = false): Promise<void> {
  // Face the point before setting off: a slow runner takes a second or more between page calls, and W held with the view
  // still turned the way the last walk ended once walked a player arriving in the lobby straight back out of its doorway.
  const start = (await game(page, (g) => g.self))!;
  await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - start.x, z - start.z]);
  if (sprint) await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  let tick = 0;
  let last: unknown = null;
  const trail: number[][] = [];
  await expect
    .poll(
      async () => {
        const s = (await game(page, (g) => g.self))!;
        last = s;
        // The last few positions (x, z, feet height, move mode), for the message if the walk sticks.
        trail.push([Math.round(s.x * 10) / 10, Math.round(s.z * 10) / 10, Math.round(s.y * 100) / 100, s.mode ?? 0]);
        if (trail.length > 40) trail.shift();
        const d = Math.hypot(s.x - x, s.z - z);
        // Each poll waits on a frame, which takes a few hundred ms on a slow runner: at running pace (3.4 m/s) one poll
        // steps past a small reach and the player circles the point. Close in, walk (Alt) and step in taps.
        const near = d < reach + 1.5;
        await page.evaluate(
          ([dx, dz, slow, hold]) => {
            const g = (window as unknown as { __game: GameDebug }).__game;
            g.setYaw(Math.atan2(-dx!, -dz!));
            g.press('AltLeft', slow === 1);
            g.press('KeyW', hold === 1);
          },
          [x - s.x, z - s.z, near && !sprint ? 1 : 0, near && d < reach + 0.6 && (tick++ & 1) === 1 ? 0 : 1],
        );
        return d;
      },
      { timeout: 90_000, intervals: [100] },
    )
    .toBeLessThan(reach)
    .catch(async (e: Error) => {
      const c = await game(page, (g) => ({ inside: g.casino?.inside, room: g.casinoRoom })).catch(() => null);
      throw new Error(`walkTo(${x}, ${z}) stuck at ${JSON.stringify(last)} casino ${JSON.stringify(c)}\ntrail ${JSON.stringify(trail)}\n${e.message}`);
    });
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('AltLeft', false));
  if (sprint) await game(page, (g) => g.press('ShiftLeft', false));
}

const tapUse = async (page: Page): Promise<void> => {
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(120);
  await game(page, (g) => g.press('KeyE', false));
};

test('two players walk into the casino, sit at the blackjack table and play a hand together', async ({ browser }) => {
  test.setTimeout(480_000);
  // A small viewport keeps two software-rendered pages fast enough to walk in.
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  // Down the avenue to the street along the south side of the block, then west to Palma de Sal's door.
  for (const page of [a, b]) {
    // West along z = 53.6, clear of the street palm at (-16, 54.4) (knockable props, #333): a walk straight down z = 54.5
    // met it dead centre and stuck there.
    await walkTo(page, 6.5, 53.6, 2, true);
    await walkTo(page, -48, 53.6, 4, true);
    await page.waitForTimeout(500);
    // Round the fountain: down the sidewalk, in along the west side of the forecourt, to the door.
    await walkTo(page, -77, 62, 1.5);
    await walkTo(page, -108, 62, 1.5);
    await walkTo(page, -111.6, 46, 0.9);
    await page.waitForTimeout(600);
    // One at a time, so the second player isn't blocked by the first standing at the door.
    await tapUse(page);
    await expect.poll(() => game(page, (g) => g.casino?.inside ?? false), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => game(page, (g) => g.casinoRoom), { timeout: 20_000 }).toBe(true);
    await expect.poll(() => game(page, (g) => g.casinoRoom)).toBe(true);
  }

  // Up to the table, then take seats.
  for (const page of [a, b]) {
    await walkTo(page, -62, 150.6, 1.5);
    await page.waitForTimeout(600);
    await game(page, (g) => g.setYaw(0));
  }
  await game(a, (g) => g.casinoAction(6, 0));
  await game(b, (g) => g.casinoAction(6, 1));
  await expect.poll(() => game(a, (g) => g.casino?.you.seat)).toBe(0);
  await expect.poll(() => game(b, (g) => g.casino?.you.seat)).toBe(1);
  // Each sees both of them in their seats.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.casino?.seats.filter((s) => s.player !== 0).length)).toBe(2);

  // The seated player holds still.
  const seatedAt = (await game(a, (g) => g.self))!;
  await game(a, (g) => g.press('KeyW', true));
  await a.waitForTimeout(500);
  await game(a, (g) => g.press('KeyW', false));
  const after = (await game(a, (g) => g.self))!;
  expect(Math.hypot(after.x - seatedAt.x, after.z - seatedAt.z)).toBeLessThan(0.3);

  // Practice hands cost nothing; the deal waits for both.
  await game(a, (g) => g.casinoAction(1, 0));
  await a.waitForTimeout(300);
  expect(await game(a, (g) => g.casino?.phase)).toBe('betting');
  await game(b, (g) => g.casinoAction(1, 10));
  // The deal is immediate. A dealer blackjack (about 1 deal in 21) settles it in the same tick, so the table can go
  // straight from betting to result, and a dealer ace stops at the insurance offer first. The result shows for 3.5 s, and a
  // starved software-rendering runner can take longer than that between two polls, so a hand also counts as played once
  // it is in the player's record: the record can't be missed the way a phase can.
  const played = (page: Page): Promise<number> => game(page, (g) => (g.casino ? g.casino.you.record.wins + g.casino.you.record.losses + g.casino.you.record.pushes : 0)) as Promise<number>;
  let dealt: string | undefined;
  try {
    await expect
      .poll(async () => ((dealt = await game(a, (g) => g.casino?.phase)) !== 'betting' ? 'dealt' : (await played(a)) > 0 ? 'dealt' : 'betting'), { intervals: [100] })
      .toBe('dealt');
  } catch (error) {
    // If this ever flakes again, say what both clients saw (table, seats, the server's notice code) instead of just a timeout.
    const seen = await Promise.all([a, b].map((page) => game(page, (g) => g.casino)));
    throw new Error(`the table never dealt after both bets: ${JSON.stringify(seen)}`, { cause: error });
  }
  expect(['playing', 'insurance', 'dealer', 'result', 'betting']).toContain(dealt);

  if (dealt === 'playing' || dealt === 'insurance') {
    // B's $10 is on the table while the hand is live.
    await expect.poll(() => game(b, (g) => g.casino?.you.cash)).toBe(490);
    // Both clients see the same table, with the dealer's hole card hidden.
    for (const page of [a, b]) {
      const view = (await game(page, (g) => g.casino))!;
      expect(view.dealer).toHaveLength(2);
      expect(view.dealer[1]).toBe(-1);
      expect(view.seats[0]!.hands[0]!.cards.length).toBeGreaterThanOrEqual(2);
    }
    const viewA = (await game(a, (g) => g.casino))!;
    const viewB = (await game(b, (g) => g.casino))!;
    expect(viewB.seats.map((s) => s.hands.map((h) => h.cards))).toEqual(viewA.seats.map((s) => s.hands.map((h) => h.cards)));
  }

  // Play it through: nobody takes insurance, and whoever's turn it is stands, until the hand has been played out.
  await expect
    .poll(
      async () => {
        const v = (await game(a, (g) => g.casino))!;
        if (v.phase === 'insurance') {
          await game(a, (g) => g.casinoAction(12));
          await game(b, (g) => g.casinoAction(12));
        }
        if (v.phase === 'playing') await game(v.active === 0 ? a : b, (g) => g.casinoAction(3));
        const done = (await played(a)) > 0 && (await played(b)) > 0;
        return v.phase === 'result' || (done && v.phase === 'betting') ? 'over' : v.phase;
      },
      { timeout: 45_000, intervals: [250] },
    )
    .toBe('over');
  for (const page of [a, b]) {
    const v = (await game(page, (g) => g.casino))!;
    // Still showing the result: the dealer's hole card is turned and the seat has an outcome.
    if (v.phase === 'result') {
      expect(v.dealer.every((c) => c >= 0)).toBe(true);
      expect(v.seats[0]!.outcome).not.toBe('none');
    }
    // Either way the books have the hand: one win, loss or push.
    expect(await played(page)).toBe(1);
  }

  // Stand up and walk out the back door.
  await game(a, (g) => g.casinoAction(5));
  await game(b, (g) => g.casinoAction(5));
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.casino?.you.seat)).toBe(-1);

  // Slots: player A walks to a machine on the north bank (SLOT_MACHINES[2] in shared: x -64.2, front at z 143.45) and spins.
  // The reels are the server's roll, so the test checks the books rather than a particular result.
  await expect.poll(() => game(a, (g) => g.casino?.you.seat)).toBe(-1);
  await walkTo(a, -64.2, 143.45, 0.7);
  await a.waitForTimeout(600);
  const before = (await game(a, (g) => g.casino!.you))!;
  // The second spin goes out in the same page call as the first: a slow runner takes seconds between page calls,
  // longer than the 1.5 s cooldown, which made a spin sent "at once" a legal second spin.
  await game(a, (g) => {
    g.casinoAction(7, 10);
    g.casinoAction(7, 10);
  });
  await expect.poll(() => game(a, (g) => g.casino?.you.slot.seq), { timeout: 15_000 }).toBe(before.slot.seq + 1);
  const spun = (await game(a, (g) => g.casino!.you))!;
  expect(spun.slot.stake).toBe(10);
  expect(spun.slot.reels).toHaveLength(3);
  expect(spun.cash).toBe(before.cash - 10 + spun.slot.payout);
  // The second spin was refused: the cooldown holds until the reels stop.
  await a.waitForTimeout(400);
  expect((await game(a, (g) => g.casino!.you.slot.seq))!).toBe(before.slot.seq + 1);

  // Roulette: A walks east along the bank side, round to the south of the roulette table, and puts two chips down.
  // The wheel's number is the server's roll, so the test checks the books: what was staked, what came back, the history.
  await walkTo(a, -64.2, 145, 1);
  await walkTo(a, -58, 145, 1);
  await walkTo(a, -58, 150.2, 1);
  await walkTo(a, -54.5, 149.6, 1);
  // Let the server catch up to where the client stopped before the chips go down.
  await a.waitForTimeout(1500);
  const cashBefore = (await game(a, (g) => g.casino!.you.cash))!;
  await game(a, (g) => g.casinoAction(8, 17));
  await game(a, (g) => g.casinoAction(8, 37));
  try {
    await expect.poll(() => game(a, (g) => g.casino?.roulette.bets.length), { timeout: 15_000 }).toBe(2);
  } catch (error) {
    const seen = await game(a, (g) => ({ self: g.self, casino: g.casino }));
    throw new Error(`the roulette chips never landed: ${JSON.stringify(seen)}`, { cause: error });
  }
  expect(await game(a, (g) => g.casino!.you.cash)).toBe(cashBefore - 20);
  // The felt shows everyone's chips, so a player's own show on it too.
  expect((await game(a, (g) => g.casino!.roulette.table))!).toEqual([{ spot: 17, amount: 10 }, { spot: 37, amount: 10 }]);
  // The clock runs 15 s, then the wheel spins 6 s, then the result shows.
  await expect.poll(() => game(a, (g) => g.casino?.roulette.phase), { timeout: 40_000, intervals: [250] }).toBe('spin');
  const spinning = (await game(a, (g) => g.casino!.roulette))!;
  expect(spinning.winning).toBeGreaterThanOrEqual(0);
  expect(spinning.winning).toBeLessThanOrEqual(36);
  // Chips are refused once the wheel is going.
  await game(a, (g) => g.casinoAction(8, 5));
  await a.waitForTimeout(300);
  expect((await game(a, (g) => g.casino!.roulette.bets.length))!).toBe(2);
  await expect.poll(() => game(a, (g) => g.casino?.roulette.phase), { timeout: 30_000, intervals: [250] }).toBe('result');
  const done = (await game(a, (g) => g.casino!))!;
  expect(done.roulette.history[0]).toBe(spinning.winning);
  expect(done.roulette.staked).toBe(20);
  // Straight up pays 360, red pays 20: the return is one of the four combinations.
  expect([0, 20, 360, 380]).toContain(done.roulette.returned);
  expect(done.you.cash).toBe(cashBefore - 20 + done.roulette.returned);

  // Player A comes back past the west end of the roulette table and through the archway.
  await walkTo(a, -58, 150.2, 1);
  await walkTo(a, -58, 154.5, 1);
  // The high-limit salon on the south wall: its machines take $100, not the floor's $10.
  // The machines play from 1.5 m of their fronts (SLOT_REACH) and the nearest salon machine is 2 m along, so 1 m of the
  // spot in front of the first is plenty; 0.6 m was tighter than a slow runner's step and stalled at 0.8 m.
  await walkTo(a, -57.5, 156.3, 1);
  await a.waitForTimeout(1200);
  const salonBefore = (await game(a, (g) => g.casino!.you))!;
  await game(a, (g) => g.casinoAction(7, 10));
  await a.waitForTimeout(400);
  expect((await game(a, (g) => g.casino!.you.slot.seq))!).toBe(salonBefore.slot.seq);
  await game(a, (g) => g.casinoAction(7, 100));
  await expect.poll(() => game(a, (g) => g.casino?.you.slot.seq), { timeout: 15_000 }).toBe(salonBefore.slot.seq + 1);
  const salonSpin = (await game(a, (g) => g.casino!.you))!;
  expect(salonSpin.slot.stake).toBe(100);
  expect(salonSpin.cash).toBe(salonBefore.cash - 100 + salonSpin.slot.payout);
  await walkTo(a, -58, 154.5, 1);
  await walkTo(a, -62, 154.5, 1);
  // A leaves with Use from the pad, stopping well short of the doorway's walk-out line: overshooting it used to put the
  // player back on the street, where the same Use press took them straight back in through the front door.
  await walkTo(a, -62, 169.3, 0.6); // CASINO_EXIT_WALK.z is 170.9
  await a.waitForTimeout(600);
  expect((await game(a, (g) => g.casino !== null))!).toBe(true);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.casino === null), { timeout: 30_000 }).toBe(true);
  // B just walks out through the doorway, the way the doors work now.
  await walkTo(b, -62, 168, 1);
  await game(b, (g) => {
    g.setYaw(Math.PI);
    g.press('KeyW', true);
  });
  await expect.poll(() => game(b, (g) => g.casino === null), { timeout: 30_000 }).toBe(true);
  await game(b, (g) => g.press('KeyW', false));
  for (const page of [a, b]) {
    await page.waitForTimeout(1000);
    const out = (await game(page, (g) => ({ self: g.self, inside: g.casino !== null })))!;
    expect(out.inside).toBe(false);
    expect(out.self.z).toBeLessThan(80);
  }
  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
