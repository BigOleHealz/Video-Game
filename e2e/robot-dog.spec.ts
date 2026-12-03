import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A room of its own on an empty street: no traffic, pedestrians, dogs or sea life to walk into the line of fire.
const PORT = 8846;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', MARINE: '0', SPAWN: '-2,8,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Robot {
  id: number;
  owner: number;
  kind: number;
  state: number;
  x: number;
  z: number;
  ammo?: number;
  drawn?: { feet: { swinging: boolean }[]; stand: number; steps: number };
}
interface GameDebug {
  snapshots: number;
  playerId: number;
  self: { x: number; z: number; health?: number } | null;
  health: number;
  robots: Robot[];
  flyingDrone: { id: number; kind: number } | null;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const tap = (page: Page, code: string) => page.evaluate(async (code) => {
  const g = (window as unknown as { __game: GameDebug }).__game;
  g.press(code, true);
  await new Promise((r) => setTimeout(r, 150));
  g.press(code, false);
}, code);

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

test('the robot dog walks out on L, trots for both players with its legs stepping, and comes back on L', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await join(a);
  await join(b);
  const idA = await game(a, (g) => g.playerId);

  await tap(a, 'KeyL');
  // A is walking it (their camera is the robot's), and B sees it standing in the street.
  await expect.poll(() => game(a, (g) => g.flyingDrone?.kind ?? -1)).toBe(2);
  await expect.poll(() => game(b, (g) => g.robots.length)).toBe(1);
  const robot = (await game(b, (g) => g.robots[0]!))!;
  expect(robot.owner).toBe(idA);

  // Walk it north: B sees it move, and its legs step (footfalls counted by B's gait).
  const steps0 = robot.drawn?.steps ?? 0;
  await game(a, (g) => g.setYaw(0));
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyW', true));
  await expect.poll(async () => {
    const r = await game(b, (g) => g.robots[0] ?? null);
    return r ? robot.z - r.z : 0;
  }, { timeout: 60_000 }).toBeGreaterThan(2.5);
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyW', false));
  expect((await game(b, (g) => g.robots[0]?.drawn?.steps ?? 0)) - steps0).toBeGreaterThan(4);
  // A's body stood where it was.
  const self = (await game(a, (g) => g.self))!;
  expect(Math.hypot(self.x + 2, self.z - 8)).toBeLessThan(1);

  // L again: back to the body, and it sits down for both.
  await tap(a, 'KeyL');
  await expect.poll(() => game(a, (g) => g.flyingDrone)).toBeNull();
  await expect.poll(() => game(b, (g) => g.robots[0]?.state ?? -1)).toBe(2);
  expect(errors).toEqual([]);
});
