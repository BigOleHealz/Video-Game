import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A tower's upper floors: the server blows a hole in tower-c2 (by the spawn) a few seconds after the room opens. The
// player there sees it happen and their client starts drawing the tower's upper floors as chunks, with rooms behind the
// hole; a player who joins afterwards gets the same. A world of its own on a free port: no traffic, pedestrians or police.
let server: ChildProcess | undefined;
let url = '';

/** tower-c2 (x 8..24, z 36..52), its first destructible storey (from 11.65 m up), on its west face over the spawn. */
const BLAST = '8,13.4,42,12';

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
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', BLAST_AT: BLAST },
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

interface Tower {
  id: string;
  down: number;
  chunked: boolean;
}
interface GameDebug {
  snapshots: number;
  kit: boolean;
  skins: number;
  towers: { list: Tower[]; reloads: number; reloadMs: number };
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

const tower = (page: Page) => game(page, (g) => g.towers.list.find((t) => t.id === 'tower-c2')!);

test("a blast takes a hole out of a tower's upper floors, for the player there and for one who joins later", async ({ browser }) => {
  test.setTimeout(300_000);
  const viewport = { width: 480, height: 270 };
  const a = await (await browser.newContext({ viewport })).newPage();
  await join(a);
  // CI's e2e runs without the built assets: no kit, every chunk a plain box. The drawing checks need the kit.
  const kit = await game(a, (g) => g.kit);
  // Whole until the blast: drawn with the kit city, like any building.
  const before = await tower(a);
  if (before.down === 0) expect(before.chunked).toBe(false);
  await expect.poll(async () => (await tower(a)).down, { timeout: 90_000 }).toBeGreaterThan(0);
  // Its cell now draws the upper floors chunked (rooms behind the hole), the storeys below still whole.
  if (kit) await expect.poll(async () => (await tower(a)).chunked).toBe(true);
  const down = (await tower(a)).down;
  const towers = await game(a, (g) => g.towers);
  test.info().annotations.push({ type: 'reload', description: `${towers.reloads} cell rebuilds, last ${towers.reloadMs.toFixed(1)} ms` });
  // A hole, not the tower's top: the rest of its upper floors stand.
  expect(down).toBeLessThan(40);
  // Someone who joins after it gets the same hole, drawn the same way.
  const b = await (await browser.newContext({ viewport })).newPage();
  await join(b);
  await expect.poll(async () => (await tower(b)).down).toBe(down);
  if (kit) await expect.poll(async () => (await tower(b)).chunked).toBe(true);
  // The towers nobody touched stay in the kit city.
  for (const p of [a, b]) {
    const others = (await game(p, (g) => g.towers.list)).filter((t) => t.id !== 'tower-c2');
    expect(others.filter((t) => t.down !== 0 || t.chunked)).toEqual([]);
  }
});
