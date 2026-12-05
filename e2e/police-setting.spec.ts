import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// The police are in the world but start off for every player; P and the settings menu switch them, and the choice
// is carried to the next visit. A server of its own, left at its defaults (no POLICE_ON).
const PORT = 8811;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '22', MARINE: '0', DOGS: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  wanted: { phase: string; stars: number } | null;
  press(code: string, down: boolean): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const phase = (page: Page) => game(page, (g) => g.wanted?.phase ?? null);

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

test('police start off; P and the settings menu switch them, and the choice comes back next visit', async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext();
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);

  // Off to begin with, and the hint says how to turn them on.
  await expect.poll(() => phase(page)).toBe('off');
  await expect(page.locator('.hud-wanted')).toContainText('POLICE OFF');

  // P turns them on, and off.
  await game(page, (g) => g.press('KeyP', true));
  await game(page, (g) => g.press('KeyP', false));
  await expect.poll(() => phase(page)).toBe('clear');
  await game(page, (g) => g.press('KeyP', true));
  await game(page, (g) => g.press('KeyP', false));
  await expect.poll(() => phase(page)).toBe('off');

  // The menu: the switch shows off, and flipping it turns them on.
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  const police = page.locator('.sm-row[data-setting=police]');
  await expect(police).toBeVisible();
  await expect(police).toHaveAttribute('aria-checked', 'false');
  await police.click();
  await expect.poll(() => phase(page)).toBe('clear');
  await expect(police).toHaveAttribute('aria-checked', 'true');
  // P while the menu is open moves the same switch.
  await game(page, (g) => g.press('KeyP', true));
  await game(page, (g) => g.press('KeyP', false));
  await expect(police).toHaveAttribute('aria-checked', 'false');
  await police.click();
  await expect(police).toHaveAttribute('aria-checked', 'true');
  await page.locator('.sm-resume').click();
  await expect(page.locator('.sm')).toBeHidden();

  // A new visit starts with them on, as chosen.
  await join(page);
  await expect.poll(() => phase(page)).toBe('clear');

  // And off again sticks the same way.
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  await page.locator('.sm-row[data-setting=police]').click();
  await expect.poll(() => phase(page)).toBe('off');
  await join(page);
  await expect.poll(() => phase(page)).toBe('off');
  await page.waitForTimeout(2500);
  expect(await phase(page)).toBe('off');
  expect(errors).toEqual([]);
});
