import { spawn, type ChildProcess } from 'node:child_process';
import { devices, expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own that starts everyone on the south half of Harbor Key's volleyball court (SPAWN). No traffic,
// pedestrians or police. The four beach athletes are posted regardless of PEDS.
const PORT = 8796;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '59,-228,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Flight {
  serial: number;
  tick: number;
  duration: number;
  from: number[];
  to: number[];
  lift: number;
  slot: number;
  kind: string;
}
interface Volley {
  phase: number;
  scores: [number, number];
  players: number[];
  athletes: number[];
  server: number;
  flight: Flight | null;
  point: { serial: number; winner: number; reason: string } | null;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  volley: Volley | null;
  volleyPrompt: string | null;
  volleyDetail: string | null;
  volleyBall: { x: number; y: number; z: number } | null;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

/**
 * Every flight a page draws, by serial, and whether a frame drew the ball mid-flight (off the hand and the sand, between
 * its two ends). Checked frame by frame from before the serve: a serve is in the air for about 1.3 s, less than a busy
 * CI runner's pages take to answer a few polls, so reading the flight or the ball afterwards once caught the ball
 * already down, or the next serve's flight (#1151).
 */
interface Seen { flight: Flight; mid: boolean }
async function recordFlights(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __game: GameDebug; __flights: Record<number, Seen> };
    w.__flights = {};
    const frame = (): void => {
      const f = w.__game.volley?.flight;
      const ball = w.__game.volleyBall;
      if (f) {
        const seen = (w.__flights[f.serial] ??= { flight: f, mid: false });
        const [z0, z1] = [Math.min(f.from[2]!, f.to[2]!), Math.max(f.from[2]!, f.to[2]!)];
        if (ball && ball.y > 1 && ball.z > z0 + 1 && ball.z < z1 - 1) seen.mid = true;
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
const flightsSeen = (page: Page) => page.evaluate(() => Object.values((window as unknown as { __flights: Record<number, Seen> }).__flights));

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Taps a key for one input sample. */
async function tap(page: Page, code: string): Promise<void> {
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, true), code);
  await page.waitForTimeout(150);
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, false), code);
}

// The court's centre and its south baseline (VOLLEY_COURT in shared/leisure/volleyball).
const COURT_Z = -232;
const SOUTH_BASELINE = COURT_Z + 8;

/** Walks a player to just behind the south baseline, where they may serve: 0.3 to 1.3 m past it. */
async function walkBehindBaseline(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.setYaw(0));
  for (let i = 0; i < 60; i++) {
    const z = await game(page, (g) => g.self!.z);
    if (z < SOUTH_BASELINE + 0.3) await tap(page, 'KeyS');
    else if (z > SOUTH_BASELINE + 1.3) await tap(page, 'KeyW');
    else return;
    await page.waitForTimeout(250);
  }
  throw new Error('could not reach the baseline');
}

test('two players join beach volleyball, one serves, and both see the same ball and point', async ({ browser }) => {
  test.setTimeout(240_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  await Promise.all([recordFlights(a), recordFlights(b)]);
  const idA = await game(a, (g) => g.playerId);
  const idB = await game(b, (g) => g.playerId);
  // On the sand the prompt offers a game, and the four athletes are playing.
  await expect.poll(() => game(a, (g) => g.volleyPrompt)).toContain('volleyball');
  expect((await game(a, (g) => g.volley!.athletes)).every((id) => id > 0)).toBe(true);

  // Both join on the south half (Coral). The first player in starts a new game with Coral serving, so one of them
  // serves at once. A slow software-rendered client can run out the serve clock, and Surf's athletes then keep the
  // serve while nobody on Coral plays, so a failed try leaves and rejoins for a fresh game.
  let serving: Page | null = null;
  let slot = -1;
  let serve: Flight | null = null;
  for (let attempt = 0; attempt < 3 && !serving; attempt++) {
    if (attempt > 0) {
      for (const page of [a, b]) await tap(page, 'KeyE');
      await expect.poll(() => game(a, (g) => g.volley?.players.filter((id) => id > 0).length)).toBe(0);
    }
    await tap(a, 'KeyE');
    await expect.poll(() => game(a, (g) => g.volley?.players.includes(g.playerId))).toBe(true);
    await tap(b, 'KeyE');
    for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.volley?.players.filter((id) => id > 0).sort())).toEqual([idA, idB].sort());
    await expect.poll(() => game(a, (g) => g.volley!.phase)).toBe(0);
    const id = await game(a, (g) => g.volley!.players[g.volley!.server]!);
    expect([idA, idB]).toContain(id);
    slot = await game(a, (g) => g.volley!.server);
    expect(slot).toBeGreaterThanOrEqual(2);
    const page = id === idA ? a : b;
    if (attempt === 0) await expect.poll(() => game(page, (g) => g.volleyDetail)).toContain('Step behind your back line');
    // Both step back over the baseline: facing north, S walks south, in short taps so nobody overshoots off the sand.
    await Promise.all([a, b].map((p) => walkBehindBaseline(p)));
    // Still in the game (the sand runs a few metres past the lines).
    await expect.poll(() => game(a, (g) => g.volley?.players.filter((n) => n > 0).length)).toBe(2);
    const ready = await expect
      .poll(() => game(page, (g) => g.volleyDetail))
      .toContain('Your serve')
      .then(() => true, () => false);
    if (!ready) continue;
    const before = Math.max(0, ...(await flightsSeen(page)).map((f) => f.flight.serial));
    // Hold to charge (the meter fills), let go about four fifths of the way: a good deep serve.
    await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('Mouse0', true));
    await page.waitForTimeout(950);
    await page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('Mouse0', false));
    const ours = async () => (await flightsSeen(page)).find((f) => f.flight.serial > before && f.flight.kind === 'serve' && f.flight.slot === slot)?.flight;
    const served = await expect
      .poll(async () => !!(await ours()), { timeout: 5_000 })
      .toBe(true)
      .then(() => true, () => false);
    if (served) {
      serving = page;
      serve = (await ours())!;
    }
  }
  expect(serving).not.toBeNull();
  const watcher = serving === a ? b : a;

  // Both clients get the same flight, so they draw the same ball over the net.
  expect(serve!.to[2]).toBeLessThan(COURT_Z);
  const watched = async () => (await flightsSeen(watcher)).find((f) => f.flight.serial === serve!.serial) ?? null;
  await expect.poll(async () => (await watched())?.flight ?? null).toEqual(serve);
  await expect.poll(async () => (await watched())?.mid ?? false, { message: 'the watcher draws the serve in the air between its ends' }).toBe(true);
  await expect.poll(async () => (await flightsSeen(serving!)).find((f) => f.flight.serial === serve!.serial)?.mid ?? false).toBe(true);
  // Surf's athletes pass, set and attack it back; nobody on Coral plays it, so it comes down for Surf's point; both see it.
  await expect.poll(() => game(a, (g) => g.volley?.point?.serial ?? 0), { timeout: 60_000 }).toBeGreaterThan(0);
  const point = (await game(a, (g) => g.volley!.point))!;
  await expect.poll(() => game(b, (g) => g.volley?.point)).toEqual(point);
  const scores = await game(a, (g) => g.volley!.scores);
  await expect.poll(() => game(b, (g) => g.volley?.scores)).toEqual(scores);
  expect(scores[0] + scores[1]).toBeGreaterThan(0);

  // B leaves with E again, and their athlete walks back on.
  await tap(b, 'KeyE');
  await expect.poll(() => game(a, (g) => g.volley?.players.filter((id) => id > 0))).toEqual([idA]);
  await expect.poll(() => game(a, (g) => g.volley!.athletes.filter((id) => id > 0).length)).toBe(3);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});

test('phone: on the sand the buttons read PLAY, then LEAVE, SERVE or HIT, and OVER', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect(page.locator('.tc-use')).toHaveText('PLAY');
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('LEAVE');
  await expect(page.locator('.tc-fire')).toHaveText(/SERVE|HIT/);
  await expect(page.locator('.tc-reload')).toHaveText('OVER');
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('PLAY');
  expect(errors).toEqual([]);
  await context.close();
});
