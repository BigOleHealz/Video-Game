import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, devices, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: the street armory (a bat and no guns), $5,000 each to shop with, and everyone starting at the
// gun store's counter in Ocean Deco, facing the display cases. The clerk is posted regardless of PEDS.
const PORT = 8874;
const SERVER = `http://127.0.0.1:${PORT}`;
const COUNTER = { x: -17.2, z: -202.4, yaw: Math.PI / 2 };
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', DOGS: '0', ARMORY: 'street', STARTING_CASH: '5000', SPAWN: `${COUNTER.x},${COUNTER.z},${COUNTER.yaw}` }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Card {
  index: number;
  name: string;
  buttons: { action: number; price: number | null }[];
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  cash: number;
  weapon: number;
  owned: number;
  remotes: { id: number; weapon: number; owned?: number }[];
  gunStore: { prompt: boolean; open: boolean; notice: string; cards: Card[]; state: { armor: number; bought: number } | null };
  gunStoreOpen(): void;
  gunStoreBuy(item: number, action?: number): void;
  gunStoreConfirmMs: number;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

const SMG = 18;
const SMG_ITEM = 2;
const ARMOR_ITEM = 8;

test('one player buys a gun at the counter, the other sees it in their hands, and a phone buys armor by touch', async ({ browser }) => {
  test.setTimeout(240_000);
  const desk = await browser.newContext();
  const phone = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const a = await desk.newPage();
  const b = await phone.newPage();
  await join(a);
  await join(b);
  const aId = await game(a, (g) => g.playerId);

  // A: at the counter with a bat and $5,000; the menu shows the SMG at its price.
  await expect.poll(() => game(a, (g) => g.gunStore.prompt)).toBe(true);
  expect(await game(a, (g) => g.cash)).toBe(5000);
  expect((await game(a, (g) => g.owned)) & (1 << SMG)).toBe(0);
  await game(a, (g) => g.gunStoreOpen());
  await expect.poll(() => game(a, (g) => g.gunStore.open)).toBe(true);
  const card = (await game(a, (g) => g.gunStore.cards))[SMG_ITEM]!;
  expect(card.name).toBe('SMG');
  expect(card.buttons[0]!.price).toBe(2500);
  await a.evaluate((item) => (window as unknown as { __game: GameDebug }).__game.gunStoreBuy(item), SMG_ITEM);

  // The server sells it: $2,500 gone, the SMG carried, in hand and bought (kept on death).
  await expect.poll(() => game(a, (g) => g.cash)).toBe(2500);
  await expect.poll(() => game(a, (g) => g.owned & (1 << 18))).not.toBe(0);
  await expect.poll(() => game(a, (g) => g.weapon)).toBe(SMG);
  await expect.poll(() => game(a, (g) => g.gunStore.state?.bought ?? 0)).toBe(1 << SMG);

  // B sees A holding it.
  await expect.poll(() => b.evaluate((id) => (window as unknown as { __game: GameDebug }).__game.remotes.find((r) => r.id === id)?.weapon ?? -1, aId), { timeout: 60_000 }).toBe(SMG);

  // B, on a phone: the prompt's SHOP button opens the sheet; a tap on Buy arms it, a second tap confirms.
  await expect.poll(() => game(b, (g) => g.gunStore.prompt)).toBe(true);
  await b.locator('.gs-prompt button', { hasText: 'SHOP' }).tap();
  await expect(b.locator('.gs-sheet')).toBeVisible();
  // Software rendering can take longer than the 3 s confirm window between two taps.
  await game(b, (g) => { g.gunStoreConfirmMs = 120_000; });
  await b.locator('.gs-tab', { hasText: 'Armor' }).tap();
  const buy = b.locator(`.gs-card[data-item="${ARMOR_ITEM}"] .gs-buy`);
  await buy.tap();
  await expect(buy).toHaveText(/Confirm \$1,500/);
  await buy.tap();
  await expect.poll(() => game(b, (g) => g.cash)).toBe(3500);
  await expect.poll(() => game(b, (g) => g.gunStore.state?.armor ?? 0)).toBe(50);
  // A's purse is untouched by B's purchase.
  expect(await game(a, (g) => g.cash)).toBe(2500);
  await b.locator('.gs-close').tap();
  await expect(b.locator('.gs-sheet')).toBeHidden();
});
