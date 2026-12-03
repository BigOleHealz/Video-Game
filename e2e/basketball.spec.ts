import { spawn, type ChildProcess } from 'node:child_process';
import { devices, expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own that starts everyone on Harbor Key's basketball court (SPAWN), so nobody walks 300 m first.
// No traffic, pedestrians or police. The court regulars are posted regardless of PEDS.
const PORT = 8795;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '46,-256,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Shot {
  serial: number;
  side: number;
  by: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}
interface Court {
  phase: number;
  turn: number;
  scores: [number, number];
  players: number[];
  regulars: number[];
  holder: number;
  shot: Shot | null;
  pass: { serial: number; from: number; to: number } | null;
  result: { serial: number; points: number; flags: number } | null;
  cleared: boolean;
  clock: number;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  court: Court | null;
  courtCharge: number;
  courtPrompt: string | null;
  ball: { x: number; y: number; z: number };
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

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

// The rim (HOOP in shared/leisure/basketball).
const HOOP = { x: 48.5, z: -263.7 };

test('two players take a side each on the Harbor Key court (three a side), pass with their regulars, guard, and both see the same shot and score', async ({ browser }) => {
  test.setTimeout(300_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  const b = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  const idA = await game(a, (g) => g.playerId);
  const idB = await game(b, (g) => g.playerId);
  // Both stand on the court: the prompt offers a game, and the regulars are playing each other.
  await expect.poll(() => game(a, (g) => g.courtPrompt)).toContain('basketball');
  expect((await game(a, (g) => g.court!.regulars)).every((r) => r > 0)).toBe(true);

  await tap(a, 'KeyE');
  await expect.poll(() => game(a, (g) => g.court?.players)).toEqual([idA, 0, 0, 0, 0, 0]);
  await tap(b, 'KeyE');
  // Three a side: B takes Sunset, and each player has two regulars as teammates; the two they replaced sit out.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.court?.players)).toEqual([idA, 0, 0, idB, 0, 0]);
  await expect.poll(() => game(b, (g) => g.court?.regulars.map((r) => r > 0))).toEqual([false, true, true, false, true, true]);

  // When A has the ball, B is on defence: B's prompt says how to guard.
  await expect.poll(() => game(a, (g) => g.court?.holder), { timeout: 60_000 }).toBe(idA);
  await expect.poll(() => game(b, (g) => g.courtPrompt)).toContain('Defence');

  // When A has the ball, R passes it to the regular they face, and R again at once calls for it back (a one-two). A
  // guard can steal from a player who stands still, so if the ball is gone before the pass, wait for it to come back.
  // The return pass is the second pass after the taps (a steal and a feed would be only one).
  const mates = await game(a, (g) => g.court!.regulars.slice(1, 3));
  let serial = 0;
  await expect(async () => {
    await expect.poll(() => game(a, (g) => g.court?.holder), { timeout: 60_000 }).toBe(idA);
    const before = await game(a, (g) => g.court?.pass?.serial ?? 0);
    await tap(a, 'KeyR');
    await tap(a, 'KeyR');
    await expect.poll(() => game(a, (g) => g.court?.pass), { timeout: 5_000 }).toMatchObject({ serial: before + 2, to: idA });
    expect(mates).toContain(await game(a, (g) => g.court!.pass!.from));
    serial = before + 2;
  }).toPass({ timeout: 150_000 });
  // The other client sees it too.
  await expect.poll(() => game(b, (g) => g.court?.pass?.serial ?? 0)).toBeGreaterThanOrEqual(serial);
  await expect.poll(() => game(a, (g) => g.court?.holder)).toBe(idA);

  // Whoever has the ball faces the hoop and shoots: hold Fire, then let go. A guard reaches in 2.2 s after the catch
  // and every 2.25 s after that, and on a slow runner (a few frames a second) the charge rises slowly, so let go as
  // soon as it starts: any charge launches a shot. If the ball is stolen first anyway, wait for a player to have it
  // again and shoot then. (Charging to 0.3 from the test's side lost to the guard every time at 3 fps.)
  let shooter = a;
  let watcher = b;
  let holder = 0;
  type Shot = NonNullable<NonNullable<GameDebug['court']>['shot']>;
  let shot: Shot | null = null;
  await expect(async () => {
    await expect.poll(async () => [idA, idB].includes((await game(a, (g) => g.court?.holder)) ?? 0), { timeout: 60_000 }).toBe(true);
    holder = (await game(a, (g) => g.court!.holder))!;
    [shooter, watcher] = holder === idA ? [a, b] : [b, a];
    // A new possession has to be taken back past the arc first (both start beyond it, at the spawn).
    await expect.poll(() => game(shooter, (g) => g.court?.cleared), { timeout: 10_000 }).toBe(true);
    const before = await game(shooter, (g) => Math.max(g.court?.shot?.serial ?? 0, g.court?.result?.serial ?? 0));
    // Face the hoop, hold Fire and let go on the first frame that counts a charge, all in the page: a round trip per
    // step from here takes longer than the guard's grace on a slow runner.
    const charged = await shooter.evaluate(async ([id, hx, hz]) => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      const me = g.self!;
      g.setYaw(Math.atan2(-(hx! - me.x), -(hz! - me.z)));
      g.press('Mouse0', true);
      try {
        const end = performance.now() + 8_000;
        while (performance.now() < end) {
          if (g.court?.holder !== id) return false;
          if (g.courtCharge > 0) return true;
          await new Promise((r) => requestAnimationFrame(r));
        }
        return false;
      } finally {
        g.press('Mouse0', false);
      }
    }, [holder, HOOP.x, HOOP.z]);
    expect(charged, 'the shot charged before a steal').toBe(true);
    // The player's own shot launches (kept as soon as it's seen: a quick make can settle before the next look).
    await expect
      .poll(async () => {
        const s = await game(shooter, (g) => g.court?.shot ?? null);
        if (s && s.by === holder && s.serial > before) shot = s;
        return shot !== null;
      }, { intervals: [50], timeout: 5_000 })
      .toBe(true);
  }).toPass({ timeout: 150_000 });
  // Both clients get the same launch, so they fly the same ball, and the same result.
  await expect.poll(() => game(watcher, (g) => g.court?.shot?.serial ?? g.court?.result?.serial)).toBe(shot!.serial);
  // The watcher draws the ball up in the air on its way to the rim.
  await expect.poll(() => game(watcher, (g) => g.ball.y), { intervals: [50], timeout: 20_000 }).toBeGreaterThan(2.2);
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.court?.result?.serial)).toBe(shot!.serial);
  const scores = await game(shooter, (g) => g.court!.scores);
  await expect.poll(() => game(watcher, (g) => g.court?.scores)).toEqual(scores);
  // A make goes to the other side, who take it out from under the rim (a miss is a live ball: anyone can rebound it).
  const made = ((await game(shooter, (g) => g.court!.result!.flags)) & 1) !== 0;
  if (made) await expect.poll(() => game(a, (g) => g.court?.holder)).toBe(holder === idA ? idB : idA);

  // B leaves with E again, and Sunset's regular walks back on.
  await tap(b, 'KeyE');
  await expect.poll(() => game(a, (g) => g.court?.players)).toEqual([idA, 0, 0, 0, 0, 0]);
  await expect.poll(() => game(a, (g) => g.court?.regulars[3])).toBeGreaterThan(0);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});

test('phone: on the court the buttons read PLAY, then LEAVE, SHOOT and PASS', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect(page.locator('.tc-use')).toHaveText('PLAY');
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('LEAVE');
  await expect(page.locator('.tc-fire')).toHaveText('SHOOT');
  await expect(page.locator('.tc-reload')).toHaveText('PASS');
  await expect(page.locator('.tc-reload')).toBeVisible();
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('PLAY');
  expect(errors).toEqual([]);
  await context.close();
});
