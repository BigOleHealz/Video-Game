import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own where everyone starts at four stars, so the police helicopter comes straight out.
const PORT = 8797;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', STARTING_HEAT: '10' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Heli { id: number; x: number; y: number; z: number; light: number; down: boolean }
interface GameDebug {
  snapshots: number;
  playerId: number;
  wanted: { stars: number; phase: string } | null;
  helis: Heli[];
  helisDrawn: number;
  heliSnap: { tick: number; helis: Heli[] };
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

test('a four-star suspect brings out the police helicopter, and both players see the same one in the same place', async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  // Sequential on purpose: B joins after A's helicopter is up, to see the same one.
  await join(a);
  await expect.poll(() => game(a, (g) => g.wanted?.stars ?? 0)).toBeGreaterThanOrEqual(4);
  // A's helicopter comes out at once, from well out of sight, and is drawn.
  await expect.poll(() => game(a, (g) => g.helis.length)).toBeGreaterThan(0);
  expect((await game(a, (g) => g.helis[0]!)).y).toBeGreaterThan(20);
  await expect.poll(() => game(a, (g) => g.helisDrawn)).toBeGreaterThan(0);
  await join(b);
  // B sees the same helicopters as A: the same ids, in the same places. Compared by the last snapshot
  // each client received, allowing for how far one can fly between the two snapshots' ticks.
  let seen = '';
  await expect.poll(async () => {
    const [sa, sb] = [await game(a, (g) => g.heliSnap), await game(b, (g) => g.heliSnap)];
    // A helicopter covers at most HELI_SPEED (30 m/s) x one tick (1/30 s) = 1 m per tick.
    const slack = 2 + Math.abs(sa.tick - sb.tick);
    seen = JSON.stringify({ a: sa, b: sb });
    return sa.helis.filter((h) => sb.helis.some((o) => o.id === h.id && Math.hypot(o.x - h.x, o.y - h.y, o.z - h.z) < slack)).length;
  }, { message: 'no helicopter in common' }).toBeGreaterThan(0).catch((e: Error) => {
    throw new Error(`${e.message}\n${seen}`);
  });
  await expect.poll(() => game(b, (g) => g.helisDrawn)).toBeGreaterThan(0);
  // It flies: within a few seconds a helicopter has moved a long way (in towards its suspect, or round them).
  const before = await game(a, (g) => g.helis);
  await expect.poll(async () => {
    const now = await game(a, (g) => g.helis);
    return Math.max(0, ...now.map((h) => {
      const was = before.find((o) => o.id === h.id);
      return was ? Math.hypot(h.x - was.x, h.z - was.z) : 0;
    }));
  }, { timeout: 20_000 }).toBeGreaterThan(30);
  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
