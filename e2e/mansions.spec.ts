import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// The mansions are destructible: the server blows a hole in Palazzo Mare's portico a few seconds after the room opens.
// The player standing in front sees the house hide what fell (its own merged meshes, no rebuild of geometry), and a
// player who joins afterwards gets the same hole. A world of its own on a free port: no traffic, pedestrians or police.
let server: ChildProcess | undefined;
let url = '';

/** Palazzo Mare's portico, between its middle columns, 12 s in; the players stand on the forecourt in front of it. */
const BLAST = '30,1.5,-456,12';
const SPAWN = '31,-436,3.14';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', BLAST_AT: BLAST, SPAWN },
    stdio: 'ignore',
    detached: true,
  });
  await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
});

interface Mansion {
  id: string;
  down: number;
  chunks: number;
  drawn: number;
}
interface GameDebug {
  snapshots: number;
  mansions: Mansion[];
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

const palazzo = (page: Page) => game(page, (g) => g.mansions.find((m) => m.id === 'palazzo')!);

test('a blast takes a hole out of a mansion, drawn for the player there and for one who joins later', async ({ browser }) => {
  test.setTimeout(300_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  await join(a);
  const before = await palazzo(a);
  expect(before.chunks).toBeGreaterThan(500);
  if (before.down === 0) expect(before.drawn).toBe(1);
  await expect.poll(async () => (await palazzo(a)).down, { timeout: 90_000 }).toBeGreaterThan(0);
  // What fell is no longer drawn.
  await expect.poll(async () => (await palazzo(a)).drawn).toBeLessThan(1);
  const { down, drawn } = await palazzo(a);
  // A hole, not the house.
  expect(down).toBeLessThan(40);
  expect(drawn).toBeGreaterThan(0.9);
  // Someone who joins after it gets the same hole, drawn the same way.
  const b = await (await browser.newContext({ viewport })).newPage();
  await join(b);
  await expect.poll(async () => (await palazzo(b)).down).toBe(down);
  await expect.poll(async () => (await palazzo(b)).drawn).toBeCloseTo(drawn, 4);
  // Casa Luma, untouched, stands whole.
  for (const p of [a, b]) expect(await game(p, (g) => g.mansions.find((m) => m.id === 'casa')!.down)).toBe(0);
});
