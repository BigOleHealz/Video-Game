import { expect, test, type Page } from './fixtures';

interface Animal {
  id: number;
  species: number;
  x: number;
  y: number;
  z: number;
}

const animals = (page: Page) => page.evaluate(() => ((window as unknown as { __game: { marine: Animal[] } }).__game.marine ?? []).map((a) => ({ id: a.id, species: a.species, x: a.x, y: a.y, z: a.z })));
/** The animals as a page last drew them, and the tick it drew them at. */
const sample = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game: { marine: Animal[]; marineTick: number } }).__game;
  return { tick: g.marineTick, seen: (g.marine ?? []).map((a) => ({ id: a.id, species: a.species, x: a.x, y: a.y, z: a.z })) };
});
/** The animals as one page would draw them at server tick `tick`: both pages are asked about the same tick. */
const sampleAt = (page: Page, tick: number) => page.evaluate((t) => (window as unknown as { __game: { marineAt(t: number): Animal[] } }).__game.marineAt(t), tick);

async function join(page: Page): Promise<void> {
  await page.goto('http://127.0.0.1:5173/?play&quality=low');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
}

test('two players see the same sea life in the same places', async ({ browser }) => {
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [a, b] = await Promise.all(contexts.map((c) => c.newPage()));
  const errors: string[] = [];
  for (const page of [a!, b!]) page.on('pageerror', (e) => errors.push(e.message));
  await Promise.all([join(a!), join(b!)]);
  // Both spawn on the mainland, within sending range of the same animals (the manatees by its seawalls at least).
  await expect.poll(async () => (await animals(a!)).length, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await animals(b!)).length, { timeout: 20_000 }).toBeGreaterThan(0);
  // On a busy runner one page can lag the other by many ticks, so compare them at one tick: the older of the two last drawn.
  const [{ tick: tickA }, { tick: tickB }] = await Promise.all([sample(a!), sample(b!)]);
  const tick = Math.min(tickA, tickB);
  const [seenA, seenB] = await Promise.all([sampleAt(a!, tick), sampleAt(b!, tick)]);
  const shared = seenA.filter((x) => seenB.some((y) => y.id === x.id));
  expect(shared.length).toBeGreaterThan(0);
  for (const x of shared) {
    const y = seenB.find((o) => o.id === x.id)!;
    expect(y.species).toBe(x.species);
    // At the same tick the slowest swimmers (manatees) agree to well under 1.5 m.
    if (x.species === 2) expect(Math.hypot(x.x - y.x, x.z - y.z), `at tick ${tick}`).toBeLessThan(1.5);
  }
  expect(errors).toEqual([]);
  await Promise.all(contexts.map((c) => c.close()));
});
