import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life, and players start on the East Quay jetty head beside the
// dive desk (which sells the scuba set, then the rod), facing the reef to the east (yaw -π/2 looks down +x).
const PORT = 8873;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', STARTING_CASH: '1000', SPAWN: '90.6,-426.1,-1.5708' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface Fight {
  tension: number;
  running: boolean;
  warning: boolean;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  cash: number;
  fishMarket: { bag: unknown[] };
  fishing: { state: { phase: number; fight: Fight | null } | null; ready: boolean; prompt: string; banner: string; anglers: number[]; rodTip: number[] | null };
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const STRIKE = 2;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('an angler buys a rod, casts off the jetty, fights a fish in and is paid; another player sees the line', async ({ browser }) => {
  test.setTimeout(240_000);
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 480, height: 270 } });
    contexts.push(context);
    return context.newPage();
  };
  const a = await open();
  const b = await open();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  const [aId] = await Promise.all([join(a), join(b)]);

  // The dive desk offers the scuba set first, then the diver scooter, then the rod: U buys each.
  await a.keyboard.press('KeyU');
  await expect.poll(() => game(a, (g) => g.cash)).toBe(700);
  await a.keyboard.press('KeyU');
  await expect.poll(() => game(a, (g) => g.cash)).toBe(100);
  await a.keyboard.press('KeyU');
  await expect.poll(() => game(a, (g) => g.fishing.ready)).toBe(true);
  expect(await game(a, (g) => g.cash)).toBe(0);
  await expect.poll(() => game(a, (g) => g.fishing.prompt)).toMatch(/to cast/);

  // Cast, wait for a strike, set the hook and play the fish (reel unless it runs or the line is near breaking). A fish lost
  // to a snapped line (the angler here reacts a round trip late) is cast for again.
  const cash = await game(a, (g) => g.cash);
  for (let attempt = 0; attempt < 3 && !/\+\$/.test(await game(a, (g) => g.fishing.banner)); attempt++) {
    await game(a, (g) => g.press('Mouse0', true));
    await a.waitForTimeout(1500);
    await game(a, (g) => g.press('Mouse0', false));
    await expect.poll(() => game(a, (g) => g.fishing.prompt)).toMatch(/Waiting for a bite/);
    await expect.poll(() => game(a, (g) => g.fishing.rodTip !== null)).toBe(true);
    // The other player sees the angler with a rod and a line out.
    await expect.poll(() => game(b, (g) => g.fishing.anglers)).toContain(aId);
    await expect.poll(() => game(a, (g) => g.fishing.state?.phase), { timeout: 70_000, intervals: [100] }).toBe(STRIKE);
    await a.evaluate(() => {
      const OUT_ = 1;
      const STRIKE_ = 2;
      const FIGHT_ = 3;
      const g = (window as unknown as { __game: GameDebug }).__game;
      // Until the line comes in (Idle). A strike missed by a page that reacts late ("the fish spat the hook") puts the
      // lure back out, waiting for the next bite: keep watching then too, or nobody sets the hook on that bite and the
      // test waited out its 150 s with the lure in the water (CI: phase 1 at the end).
      const timer = setInterval(() => {
        const s = g.fishing.state;
        if (!s || (s.phase !== STRIKE_ && s.phase !== FIGHT_)) {
          g.press('Mouse0', false);
          if (!s || s.phase !== OUT_) clearInterval(timer);
          return;
        }
        const f = s.fight;
        g.press('Mouse0', s.phase === STRIKE_ || (!!f && !f.running && !f.warning && f.tension < 0.8));
      }, 33);
    });
    await expect.poll(() => game(a, (g) => g.fishing.state?.phase), { timeout: 150_000, intervals: [250] }).toBe(0);
    await a.waitForTimeout(500);
  }
  await expect.poll(() => game(a, (g) => g.fishing.banner), { timeout: 5_000 }).toMatch(/cm · .* kg · \+\$/);
  // The catch goes into the fish market's bag, to be sold at the stall.
  await expect.poll(() => game(a, (g) => g.fishMarket.bag.length)).toBeGreaterThan(0);
  expect(await game(a, (g) => g.cash)).toBe(cash);
  expect(errors).toEqual([]);
});
