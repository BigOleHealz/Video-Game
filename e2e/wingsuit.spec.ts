import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 60_000 });

// A world of its own where everyone starts 900 m over the mainland, falling: room to spread a wingsuit and fly it.
const PORT = 8830;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', SPAWN: '6.5,36,0,900' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Remote { id: number; mode?: number; side?: number; vy?: number; wingPitch?: number }
interface GameDebug {
  snapshots: number;
  playerId: number;
  remotes: Remote[];
  wingsuits: { flying: number; own: { y: number; vy: number } | null };
  chutes: { open: number; prompt: string | null };
  press: (code: string, down: boolean) => void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const press = (page: Page, code: string, down: boolean) => page.evaluate(([c, d]) => (window as unknown as { __game: GameDebug }).__game.press(c as string, d as boolean), [code, down]);

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

test('a wingsuit spread by one player flies, and the other player sees the suit and then the canopy out of it', async ({ browser }) => {
  test.setTimeout(360_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await Promise.all([join(a), join(b)]);
  const aId = await game(a, (g) => g.playerId);
  await b.evaluate((id) => { (window as unknown as { aId: number }).aId = id; }, aId);
  // Both clients live: the other one already sees this one falling.
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    return g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId)?.mode ?? null;
  }), { timeout: 90_000 }).toBe(6);
  // Shift in the fall spreads it.
  await press(a, 'ShiftLeft', true);
  await expect.poll(() => game(a, (g) => g.wingsuits.own !== null)).toBe(true);
  await press(a, 'ShiftLeft', false);
  // It's a glide on the server: the other client gets it with its sink rate, and draws the suit.
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    const them = g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId);
    return them?.side === 2 && typeof them.vy === 'number';
  }), { message: 'the other client gets the glide in the snapshot', timeout: 90_000 }).toBe(true);
  await expect.poll(() => game(b, (g) => g.wingsuits.flying), { message: 'the other client draws the suit', timeout: 90_000 }).toBeGreaterThanOrEqual(1);
  // Space opens the parachute out of the glide; the other client sees the canopy.
  await press(a, 'Space', true);
  await expect.poll(() => game(a, (g) => g.chutes.open)).toBeGreaterThanOrEqual(1);
  await press(a, 'Space', false);
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    const them = g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId);
    return them?.side === 1 && g.chutes.open >= 1;
  })).toBe(true);
});
