import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 60_000 });

// A world of its own where everyone starts 900 m over the mainland, falling: room to light the jet wing and fly it.
const PORT = 8861;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', SPAWN: '6.5,36,0,900' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Remote { id: number; mode?: number; side?: number; wingThrottle?: number; wingFuel?: number }
interface GameDebug {
  snapshots: number;
  playerId: number;
  remotes: Remote[];
  jetWings: { drawn: number; sounding: number; own: { y: number; speed: number; throttle: number; fuel: number } | null };
  chutes: { open: number; prompt: string | null };
  press: (code: string, down: boolean) => void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const press = (page: Page, code: string, down: boolean) => page.evaluate(([c, d]) => (window as unknown as { __game: GameDebug }).__game.press(c as string, d as boolean), [code, down]);

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

test('a jet wing lit by one player flies under power, and the other player sees its turbines and then the canopy', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  await Promise.all([join(a), join(b)]);
  const aId = await game(a, (g) => g.playerId);
  await b.evaluate((id) => { (window as unknown as { aId: number }).aId = id; }, aId);
  // Both clients live: the other one already sees this one falling.
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    return g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId)?.mode ?? null;
  }), { message: 'the other client sees the fall', timeout: 90_000 }).toBe(6);
  // X in the fall lights it, and the turbines spool up to cruise and burn fuel.
  await expect.poll(() => game(a, (g) => g.chutes.prompt ?? ''), { message: 'the fall offers the jet wing', timeout: 90_000 }).toContain('X jet wing');
  await press(a, 'KeyX', true);
  await press(a, 'KeyX', false);
  await expect.poll(() => game(a, (g) => (g.jetWings.own?.throttle ?? 0) > 10), { message: 'the turbines spool up', timeout: 60_000 }).toBe(true);
  await expect.poll(() => game(a, (g) => g.chutes.prompt ?? '')).toContain('Fuel');
  // The other client gets the flight with its throttle and fuel, and draws the wing (on a dev capsule too, before the model loads).
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    const them = g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId);
    return them?.mode === 6 && (them.wingThrottle ?? 0) > 0 && (them.wingFuel ?? 0) > 0;
  }), { message: 'the other client gets the jet wing, its throttle and fuel in the snapshot', timeout: 90_000 }).toBe(true);
  await expect.poll(() => game(b, (g) => g.jetWings.drawn), { message: 'the other client draws the wing', timeout: 90_000 }).toBeGreaterThanOrEqual(1);
  // Space opens the parachute; the other client sees the canopy.
  await press(a, 'Space', true);
  await expect.poll(() => game(a, (g) => g.chutes.open)).toBeGreaterThanOrEqual(1);
  await press(a, 'Space', false);
  await expect.poll(() => b.evaluate(() => {
    const g = (window as unknown as { __game: GameDebug; aId: number }).__game;
    const them = g.remotes.find((p) => p.id === (window as unknown as { aId: number }).aId);
    return them?.side === 1 && g.chutes.open >= 1;
  })).toBe(true);
});
