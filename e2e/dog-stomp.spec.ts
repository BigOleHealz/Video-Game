import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 60_000 });

// A world of its own: no traffic, pedestrians, police or sea life. Players start in the avenue facing -z, and one timid
// dog is tied up a metre in front of them (DOG_AT), close enough to stomp without walking.
const PORT = 8842;
const SERVER = `http://127.0.0.1:${PORT}`;
const DOG = { x: -2, z: 9 };
// DogAct.Pinned (shared/dogs.ts).
const PINNED = 10;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', DOGS: '0', POLICE: '0', MARINE: '0', SPAWN: '-2,10,0', DOG_AT: `${DOG.x},${DOG.z},${Math.PI / 2}` },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface DogState {
  id: number;
  act: number;
  owner: number;
  health: number;
}

interface GameDebug {
  playerId: number;
  snapshots: number;
  dogs: DogState[];
  dogPrompt: string | null;
  stomp: { active: { player: number; dog: number; t: number | null }[]; started: number; landed: number; lock: number };
  press(code: string, down: boolean): void;
  aim(x: number, y: number, z: number): boolean;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('X beside a dog stomps its head: both players see it held down, then dead, and the stomper is free again', async ({ browser }) => {
  test.setTimeout(240_000);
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
  const [aId] = await Promise.all([join(a), join(b)]);
  await expect.poll(() => game(b, (g) => g.dogs.length)).toBe(1);

  // A steps up to the dog until the prompt offers the stomp.
  await expect
    .poll(async () => {
      await game(a, (g) => g.aim(-2, 0.3, 9));
      const prompt = await game(a, (g) => g.dogPrompt);
      if (!prompt?.includes('X to stomp')) {
        await game(a, (g) => g.press('KeyW', true));
        await a.waitForTimeout(90);
        await game(a, (g) => g.press('KeyW', false));
      }
      return prompt;
    }, { intervals: [400] })
    .toBe('Press E to pick up the dog · X to stomp');

  await game(a, (g) => g.press('KeyX', true));
  await a.waitForTimeout(150);
  await game(a, (g) => g.press('KeyX', false));

  // Both see the stomp begin (A's own press holds A still meanwhile), and B sees the dog pinned under A.
  await expect.poll(() => game(b, (g) => g.stomp.started)).toBeGreaterThan(0);
  await expect.poll(() => game(a, (g) => g.stomp.started)).toBeGreaterThan(0);
  expect(await game(b, (g) => g.stomp.active.map((s) => s.player))).toEqual([aId]);

  // The boot comes down and the dog dies on both screens; then the stomp is over and A is free.
  await expect.poll(() => game(b, (g) => g.dogs[0]!.health)).toBe(0);
  await expect.poll(() => game(a, (g) => g.dogs[0]!.health)).toBe(0);
  await expect.poll(() => game(a, (g) => g.stomp.active.length)).toBe(0);
  await expect.poll(() => game(b, (g) => g.stomp.active.length)).toBe(0);
  expect(await game(a, (g) => g.stomp.lock)).toBe(0);
  expect(await game(a, (g) => g.stomp.landed)).toBeGreaterThan(0);
  expect(await game(b, (g) => g.dogs[0]!.act)).not.toBe(PINNED);
  // Nothing left to stomp: no prompt for the dead dog.
  expect(await game(a, (g) => g.dogPrompt)).toBeNull();
  expect(errors).toEqual([]);
});
