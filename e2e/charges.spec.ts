import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// A room of its own: everyone starts on the street a few metres behind a parked car (CAR_AT), with no traffic or
// pedestrians to wander onto a mine.
const PORT = 8826;
const SERVER = `http://127.0.0.1:${PORT}`;
const CAR = { x: -2, z: 1 };
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0', SPAWN: '-2,8,0', CAR_AT: `${CAR.x},${CAR.z},0` }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Charge { id: number; owner: number; kind: number; hold: number; target: number; armed: boolean; x: number; y: number; z: number }
interface GameDebug {
  snapshots: number;
  playerId: number;
  self: { x: number; z: number } | null;
  vehicles: { id: number; x: number; z: number; wrecked: boolean }[];
  weapon: number;
  charges: Charge[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
  aim(x: number, y: number, z: number): boolean;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const tap = (page: Page, code: string) => page.evaluate(async (code) => {
  const g = (window as unknown as { __game: GameDebug }).__game;
  g.press(code, true);
  await new Promise((r) => setTimeout(r, 150));
  g.press(code, false);
}, code);

/** 6 is the throwables column: each press draws the next carried there (grenade, Molotov, C4, mine). Press until C4 is out. */
async function pickC4(page: Page): Promise<void> {
  for (const next of [13, 14, 11]) {
    await tap(page, 'Digit6');
    await expect.poll(() => game(page, (g) => g.weapon)).toBe(next);
  }
}

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

test('C4 thrown onto a car and a mine laid are seen by both players, and the detonator blows the car up for both', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await join(a);
  await join(b);
  const idA = await game(a, (g) => g.playerId);
  // On a loaded runner the parked car can reach B a few snapshots after the join: wait for it rather than read once.
  const findCar = () => game(b, (g) => g.vehicles.find((v) => Math.abs(v.x - -2) < 0.5 && Math.abs(v.z - 1) < 0.5));
  await expect.poll(findCar, { timeout: 30_000 }).toBeTruthy();
  const car = (await findCar())!;

  // C4 (6, the throwables, pressed until it comes round: grenade, Molotov, C4) lobbed at the car's boot: it sticks to the car, for A and for B.
  await pickC4(a);
  await game(a, (g) => g.aim(-2, 1.0, 3.0));
  await a.waitForTimeout(500);
  await tap(a, 'Mouse0');
  const onCar = (page: Page) => page.evaluate(([id, owner]) => (window as unknown as { __game: GameDebug }).__game.charges.some((c) => c.kind === 0 && c.hold === 2 && c.target === id && c.owner === owner), [car.id, idA]);
  await expect.poll(() => onCar(a)).toBe(true);
  await expect.poll(() => onCar(b)).toBe(true);

  // A mine laid at A's feet, facing away from the car: both see it, and it goes live.
  await tap(a, 'Digit6');
  await expect.poll(() => game(a, (g) => g.weapon)).toBe(12);
  await game(a, (g) => g.setYaw(Math.PI / 2));
  await a.waitForTimeout(500);
  await tap(a, 'Mouse0');
  await expect.poll(() => game(b, (g) => g.charges.some((c) => c.kind === 1 && c.armed))).toBe(true);

  // The detonator (G) with the mine in hand: the C4 goes, the car with it, for both; the mine is left lying.
  await tap(a, 'KeyG');
  for (const page of [a, b]) {
    await expect.poll(() => game(page, (g) => g.charges.filter((c) => c.kind === 0).length)).toBe(0);
    await expect.poll(() => page.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.vehicles.find((v) => v.id === id)?.wrecked ?? true, car.id)).toBe(true);
    expect(await game(page, (g) => g.charges.filter((c) => c.kind === 1).length)).toBe(1);
  }
  expect(errors).toEqual([]);
});

test('right-click with C4 in hand sets off every C4 we have out, and shows the hint', async ({ page }) => {
  test.setTimeout(180_000);
  await join(page);
  await pickC4(page);
  await game(page, (g) => g.aim(-2, 1.0, 3.0));
  await page.waitForTimeout(500);
  await tap(page, 'Mouse0');
  await expect.poll(() => game(page, (g) => g.charges.filter((c) => c.kind === 0).length)).toBe(1);
  await expect(page.locator('.hud-c4')).toBeVisible();
  await page.screenshot({ path: '/tmp/c4-hint.png' });
  await tap(page, 'Mouse2');
  await expect.poll(() => game(page, (g) => g.charges.filter((c) => c.kind === 0).length)).toBe(0);
});
