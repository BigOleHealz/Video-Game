import { expect, test, type Page } from '@playwright/test';

interface AudioStats {
  state: string;
  loaded: string[];
  voices: number;
  played: Record<string, number>;
  muted: boolean;
}
interface GameDebug {
  snapshots: number;
  press(code: string, down: boolean): void;
}

const audio = (page: Page): Promise<AudioStats | undefined> => page.evaluate(() => (window as unknown as { __audio?: AudioStats }).__audio);

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
}

test('a second player\'s gunfire is heard after the first tap', async ({ browser, request }) => {
  test.setTimeout(240_000);
  // The sounds come from the asset build, which CI's e2e job does not run. Check before loading any page,
  // so a skipped run adds no cold page loads to the other specs.
  const manifest = await request.get('http://127.0.0.1:5173/game-assets/manifest.json').then((r) => r.json()).catch(() => null) as { audio?: unknown } | null;
  test.skip(!manifest?.audio, 'needs `pnpm assets`');
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a), join(b)]);

  await expect.poll(async () => (await audio(b))?.loaded.length ?? 0, { timeout: 60_000 }).toBeGreaterThanOrEqual(15);
  // The gunfire's indoor tails and the tyre squeal decode with the rest. The tank's, the boats' and the jets' recordings
  // do not: they are fetched when one is heard, to keep them out of the first download.
  await expect.poll(async () => (await audio(b))?.loaded ?? [], { timeout: 60_000 }).toEqual(expect.arrayContaining(['carbine-room', 'sidearm-room', 'tire-squeal']));
  expect((await audio(b))?.loaded).not.toEqual(expect.arrayContaining(['tank-turbine']));
  expect((await audio(b))?.loaded).not.toEqual(expect.arrayContaining(['jetski-run']));
  // Tap to unlock (a click on the page, as on a phone). Real browsers keep the context suspended until then.
  await b.mouse.click(480, 270);
  await expect.poll(async () => (await audio(b))?.state, { timeout: 30_000 }).toBe('running');

  // A holds the trigger until B has heard it (a slow runner may sample a short hold with no fire input at all),
  // as the near take or the far one.
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('Mouse0', true));
  await expect.poll(async () => {
    const played = (await audio(b))?.played ?? {};
    return (played.carbine ?? 0) + (played['carbine-far'] ?? 0);
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  // The gun-handling set is fetched the first time a gun is heard, and what it plays: a casing tinkling, the round landing.
  await expect.poll(async () => (await audio(b))?.loaded ?? [], { timeout: 60_000 }).toEqual(expect.arrayContaining(['reload-carbine', 'casing-hard', 'bullet-concrete']));
  await expect.poll(async () => {
    const played = (await audio(b))?.played ?? {};
    return Object.entries(played).filter(([k]) => k.startsWith('casing-')).reduce((n, [, v]) => n + v, 0);
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  await expect.poll(async () => {
    const played = (await audio(b))?.played ?? {};
    return (played['bullet-concrete'] ?? 0) + (played['bullet-dirt'] ?? 0) + (played['bullet-wood'] ?? 0) + (played['bullet-body'] ?? 0) + (played['water-pop'] ?? 0);
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('Mouse0', false));
  // A reloads: B hears it, fitted to the weapon's reload time.
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyR', true));
  await expect.poll(async () => (await audio(b))?.played['reload-carbine'] ?? 0, { timeout: 60_000 }).toBeGreaterThan(0);
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyR', false));

  // M opens the map and must leave the sound alone (it used to mute too, and the mute stuck across reloads).
  await b.keyboard.press('KeyM');
  await b.waitForTimeout(300);
  expect((await audio(b))?.muted).toBe(false);
  await b.keyboard.press('KeyM');
  // N mutes and unmutes, and so does the sound button.
  await b.keyboard.press('KeyN');
  await expect.poll(async () => (await audio(b))?.muted, { timeout: 30_000 }).toBe(true);
  await expect(b.locator('.snd:not(.radio)')).toHaveText(/SOUND OFF/);
  await b.locator('.snd:not(.radio)').click();
  await expect.poll(async () => (await audio(b))?.muted, { timeout: 30_000 }).toBe(false);
  await expect(b.locator('.snd:not(.radio)')).toHaveText(/SOUND ON/);

  // Leaving the page frees the audio context.
  await b.evaluate(() => dispatchEvent(new Event('pagehide')));
  expect(await audio(b)).toBeUndefined();
  expect(errors).toEqual([]);
});
