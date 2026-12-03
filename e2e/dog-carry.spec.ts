import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life. Players start in the avenue facing -z, and one timid
// dog is tied up a metre in front of them (DOG_AT), close enough to pick up without walking.
const PORT = 8841;
const SERVER = `http://127.0.0.1:${PORT}`;
const DOG = { x: -2, z: 9 };
// DogAct.Carried and DogAct.Thrown (shared/dogs.ts).
const CARRIED = 7;
const THROWN = 8;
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
  x: number;
  y: number;
  z: number;
  act: number;
  owner: number;
  health: number;
  down: boolean;
}

interface GameDebug {
  playerId: number;
  snapshots: number;
  dogs: DogState[];
  dogPrompt: string | null;
  dogsThrownSeen: number[];
  press(code: string, down: boolean): void;
  aim(x: number, y: number, z: number): boolean;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('one player picks up the dog and throws it: the other sees it in their arms, then flying, then landing', async ({ browser }) => {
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
  const [aId] = await Promise.all([join(a), join(b)]);
  await expect.poll(() => game(b, (g) => g.dogs.length)).toBe(1);

  // A looks down at the dog: the prompt offers it, and E picks it up. B sees it in A's arms.
  // Both start on the same spot, so they shove apart and A can end up out of reach: A steps up to the dog until the
  // prompt offers it.
  await expect
    .poll(async () => {
      await game(a, (g) => g.aim(-2, 0.3, 9));
      const prompt = await game(a, (g) => g.dogPrompt);
      if (prompt !== 'Press E to pick up the dog · X to stomp') {
        await game(a, (g) => g.press('KeyW', true));
        await a.waitForTimeout(90);
        await game(a, (g) => g.press('KeyW', false));
      }
      return prompt;
    }, { intervals: [400] })
    .toBe('Press E to pick up the dog · X to stomp');
  await game(a, (g) => g.press('KeyE', true));
  await a.waitForTimeout(150);
  await game(a, (g) => g.press('KeyE', false));
  await expect.poll(() => game(b, (g) => ({ act: g.dogs[0]?.act, owner: g.dogs[0]?.owner }))).toEqual({ act: CARRIED, owner: aId });
  await expect.poll(() => game(a, (g) => g.dogPrompt)).toBe('Click to throw the dog · E to put it down');

  // A throws it up the avenue: B sees it in the air, then down on the street well up the avenue, alive.
  await game(a, (g) => g.aim(-2, 1.6, -20));
  await a.waitForTimeout(200);
  await game(a, (g) => g.press('Mouse0', true));
  await a.waitForTimeout(300);
  await game(a, (g) => g.press('Mouse0', false));
  await expect.poll(async () => {
    const act = await game(b, (g) => g.dogs[0]?.act);
    return act !== THROWN && act !== CARRIED;
  }).toBe(true);
  // B saw it in flight (recorded off the wire, so a slow frame can't skip it).
  const dogId = await game(b, (g) => g.dogs[0]!.id);
  expect(await game(b, (g) => g.dogsThrownSeen)).toContain(dogId);
  const landed = await game(b, (g) => g.dogs[0]!);
  expect(DOG.z - landed.z).toBeGreaterThan(3);
  expect(landed.health).toBeGreaterThan(0);
  // Both see it in the same place.
  await expect.poll(async () => {
    const [pa, pb] = await Promise.all([game(a, (g) => g.dogs[0]!), game(b, (g) => g.dogs[0]!)]);
    return Math.hypot(pa.x - pb.x, pa.z - pb.z);
  }).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});
