import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life (a shark would make it a different test), and players
// start on the East Quay jetty head (x 85..97.5, z -428..-423), on the deck south of the fish stall's counter (the second diver stands 1.2 m south of the first), and dive off its south edge, facing the reef to the east (yaw -π/2 looks down +x).
const PORT = 8798;
const SERVER = `http://127.0.0.1:${PORT}`;
const MODE_SWIM = 1;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', SPAWN: '88,-425,-1.5708' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number; mode?: number } | null;
  cash: number;
  fishMarket: { bag: { kind: number; lengthCm: number }[]; stallBuilt: boolean };
  reef: { drawn: number; state: { speared: { key: number }[]; you: { catches: number; points: number } } | null; prompt: string | null; lastCatch: string | null };
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  aimFish(): number;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

/** Over the jetty's parapet into the water (pushing against it vaults it), then dives until the speargun is ready (its line shows). */
async function dive(page: Page): Promise<void> {
  // Face south, off the deck's edge (north is the fish stall's counter).
  await game(page, (g) => g.setYaw(Math.PI));
  await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(() => game(page, (g) => g.self?.mode ?? 0), { timeout: 30_000 }).toBe(MODE_SWIM);
  await game(page, (g) => g.press('ShiftLeft', false));
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('KeyC', true));
  await expect.poll(() => game(page, (g) => g.reef.prompt), { timeout: 15_000 }).toMatch(/^Speargun/);
  await page.waitForTimeout(300);
  await game(page, (g) => g.press('KeyC', false));
}

test('a diver spears a reef fish and carries it in the catch bag; the other diver sees it gone from the school', async ({ browser }) => {
  test.setTimeout(180_000);
  const viewport = { width: 480, height: 270 };
  const open = async () => {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    return context.newPage();
  };
  const a = await open();
  const b = await open();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);
  await dive(a);
  await dive(b);
  // Both see the schools.
  await expect.poll(() => game(b, (g) => g.reef.drawn), { timeout: 30_000 }).toBeGreaterThan(20);
  const cash = await game(a, (g) => g.cash);

  // Swim at the nearest fish, holding Fire once it's in reach: the speargun fires each reload until one is speared.
  // A diver who drifts up to the surface dives again, and one who swims into the jetty and climbs out vaults back in:
  // the speargun only works under water.
  const lastSeen = () => a.evaluate(() => (window as unknown as { diag?: string }).diag ?? 'nothing yet');
  await expect
    .poll(
      async () => {
        await game(a, (g) => {
          const d = g.aimFish();
          const ready = /^Speargun/.test(g.reef.prompt ?? '');
          // Climbed out onto the jetty: walk at the fish standing up (C there is crouch, and a crouched player can't
          // vault the parapet back into the water). In the water, C dives.
          const swimming = g.self?.mode === 1;
          g.press('KeyC', swimming && !ready);
          g.press('ShiftLeft', !swimming);
          g.press('KeyW', d > 4 || !swimming);
          g.press('Mouse0', ready && d < 7);
          const s = g.self;
          (window as unknown as { diag: string }).diag = `${d.toFixed(1)} m from the nearest fish, prompt ${g.reef.prompt}, at ${s ? [s.x, s.y, s.z].map((n) => n.toFixed(1)).join(', ') : '?'}, ${swimming ? 'swimming' : 'on foot'}`;
        });
        return game(a, (g) => g.reef.state?.you.catches ?? 0);
      },
      { timeout: 60_000, intervals: [50] },
    )
    .toBeGreaterThan(0)
    .catch(async (e: Error) => {
      throw new Error(`${e.message}\nThe diver, last seen: ${await lastSeen()}`);
    });
  await game(a, (g) => g.press('Mouse0', false));
  await game(a, (g) => g.press('KeyW', false));
  await game(a, (g) => g.press('KeyC', false));
  await game(a, (g) => g.press('ShiftLeft', false));

  // A's banner, wallet and tally; B is told the fish is gone (it restocks in 45 s).
  await expect.poll(() => game(a, (g) => g.reef.lastCatch)).toMatch(/cm · \+\d+ pts · worth \$\d+/);
  // Nothing is paid at the reef: the fish waits in the bag for the fish market's stall.
  await expect.poll(() => game(a, (g) => g.fishMarket.bag.length)).toBeGreaterThan(0);
  expect(await game(a, (g) => g.cash)).toBe(cash);
  expect(await game(a, (g) => g.fishMarket.stallBuilt)).toBe(true);
  const speared = await game(a, (g) => g.reef.state!.speared.map((f) => f.key));
  expect(speared.length).toBeGreaterThan(0);
  await expect.poll(() => game(b, (g) => g.reef.state?.speared.map((f) => f.key) ?? [])).toEqual(expect.arrayContaining(speared));
  expect(await game(b, (g) => g.reef.lastCatch)).toBeNull();
  expect(errors).toEqual([]);
});
