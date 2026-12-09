import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 60_000 });

// A quiet world where the player starts 6 m over the first ring of Palma Plunge (a hoop 84 m up beside the
// Palma de Sal), falling: through the ring, then the canopy, then down short of the pad.
const PORT = 8860;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', MARINE: '0', POLICE: '0', SPAWN: '-105,44,0,90' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  skydive: { you: { phase: string; course: number; gate: number; medal: number; rank: number; lastTime: number } | null; board: { player: number; time: number }[]; text: string };
  press: (code: string, down: boolean) => void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

test('a player falls through the first ring, opens the canopy and lands: the run is timed and the result shown', async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 120_000 }).toBeGreaterThan(2);
  // The fall starts at once; the ring is 6 m below the start, so the run is on within a second or two.
  // The HUD says "ring N of 3" only while the run is between the first ring and the last one's height, and on a slow client the
  // server steps the fall itself, so that is a few seconds of wall time. Read the phase and the text in the same evaluate: separate
  // round trips (a poll, a key press, a second poll) can each take a second or two and let the window pass.
  await expect.poll(() => game(page, (g) => (g.skydive.you?.phase === 'running' ? g.skydive.text : '')), { timeout: 120_000 }).toContain('ring');
  await game(page, (g) => g.press('Space', true));
  await game(page, (g) => g.press('Space', false));
  await expect.poll(() => game(page, (g) => g.skydive.you?.phase ?? ''), { timeout: 120_000 }).not.toBe('running');
  const you = await game(page, (g) => g.skydive.you);
  // A straight drop takes the first ring (and the second), then lands short of the last one: the run ends as a timed failure and says why.
  // Steering onto the pad (a finished, ranked run) is covered by rules.test.ts and the server's skydive.test.ts.
  expect(you).toMatchObject({ phase: 'failed', course: 2 });
});
