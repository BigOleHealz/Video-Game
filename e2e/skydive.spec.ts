import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 60_000 });

// A quiet world where the player starts 6 m over the first ring of Maravela Hop (a hoop 34 m up in the avenue beside the
// Hotel Maravela), falling: through the ring, then the canopy, then down onto the pad.
const PORT = 8860;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', MARINE: '0', POLICE: '0', SPAWN: '-2,-27,0,40' }, stdio: 'ignore' });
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

test('a player falls through the first ring, opens the canopy and lands on the pad: the run is timed, ranked and shown', async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await (await browser.newContext({ viewport: { width: 480, height: 270 } })).newPage();
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 120_000 }).toBeGreaterThan(2);
  // The fall starts at once; the ring is 6 m below the start, so the run is on within a second or two.
  await expect.poll(() => game(page, (g) => g.skydive.you?.phase ?? ''), { timeout: 120_000 }).toBe('running');
  await game(page, (g) => g.press('Space', true));
  await expect.poll(() => game(page, (g) => g.skydive.text)).toContain('ring');
  await game(page, (g) => g.press('Space', false));
  await expect.poll(() => game(page, (g) => g.skydive.you?.phase ?? ''), { timeout: 120_000 }).not.toBe('running');
  const you = await game(page, (g) => g.skydive.you);
  // Landed with the canopy near the first ring's line: inside the pad, a finished and ranked run.
  expect(you).toMatchObject({ phase: 'finished', course: 1, rank: 1 });
  expect(you!.lastTime).toBeGreaterThan(0);
  await expect.poll(() => game(page, (g) => g.skydive.text)).toContain('Maravela Hop');
});
