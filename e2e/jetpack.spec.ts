import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A quiet world of its own (no traffic, pedestrians, police or sea life), the testing armory, where everyone owns a
// jetpack, players starting on the military base's spine road.
const PORT = 8851;
const SERVER = `http://127.0.0.1:${PORT}`;
const FALL = 6;
const JET_SIDE = 2;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', DOGS: '0', SPAWN: '-179,-166,1.5708' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface Remote {
  id: number;
  y: number;
  mode?: number;
  side?: number;
  jetpack?: boolean;
  jetThrust?: number;
}

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number; mode?: number; side?: number; jetpack?: boolean; jetFuel?: number } | null;
  remotes: Remote[];
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('a player puts the jetpack on and flies; the other sees them in the air with the exhaust lit, then they land', async ({ browser }) => {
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
  const [id] = await Promise.all([join(a), join(b)]);

  // V puts the pack on (everyone owns one in the testing armory).
  // (The gear switches listen for real key presses, not the game's input hook.)
  await a.keyboard.press('v');
  await expect.poll(() => game(a, (g) => !!g.self?.jetpack)).toBe(true);

  // Space lifts off and, held, climbs.
  await game(a, (g) => g.press('Space', true));
  await expect.poll(() => game(a, (g) => (g.self?.mode === 6 && g.self.side === 2 ? g.self.y : 0))).toBeGreaterThan(4);
  await expect
    .poll(async () => {
      const r = (await game(b, (g) => g.remotes)).find((p) => p.id === id);
      return !!r && r.mode === FALL && r.side === JET_SIDE && !!r.jetpack && (r.jetThrust ?? 0) > 0 && r.y > 3;
    })
    .toBe(true);
  await game(a, (g) => g.press('Space', false));

  // Burning fuel in the air, then C lets them down onto the road.
  await expect.poll(() => game(a, (g) => g.self?.jetFuel ?? 3600)).toBeLessThan(3600);
  await game(a, (g) => g.press('KeyC', true));
  await expect.poll(() => game(a, (g) => g.self?.mode ?? 0), { timeout: 45_000 }).toBe(0);
  await game(a, (g) => g.press('KeyC', false));
  await expect.poll(async () => (await game(b, (g) => g.remotes)).find((p) => p.id === id)?.mode ?? 0).toBe(0);
  expect(errors).toEqual([]);
});
