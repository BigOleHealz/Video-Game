import { expect, test, type Page } from './fixtures';

interface Animal {
  id: number;
  species: number;
  x: number;
  y: number;
  z: number;
}

const animals = (page: Page) => page.evaluate(() => ((window as unknown as { __game: { marine: Animal[] } }).__game.marine ?? []).map((a) => ({ id: a.id, species: a.species, x: a.x, y: a.y, z: a.z })));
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
  // Compare both pages at one tick that both still hold snapshots either side of. On a busy runner one page can lag the
  // other by seconds: the older page's last drawn tick can already be evicted from the newer page's buffer, which then
  // clamps to its oldest frame and reports where the animal was later (CI: manatees 1.6 and 2.2 m apart).
  const span = (page: Page) => page.evaluate(() => (window as unknown as { __game: { snapshotSpan(): [number, number] } }).__game.snapshotSpan());
  let tick = 0;
  await expect
    .poll(async () => {
      const [[oldA, newA], [oldB, newB]] = await Promise.all([span(a!), span(b!)]);
      const from = Math.max(oldA, oldB);
      const to = Math.min(newA, newB);
      // The middle of the overlap leaves a second or so either side for snapshots arriving while we ask.
      tick = (from + to) / 2;
      return to - from;
    }, { timeout: 20_000 })
    .toBeGreaterThan(10);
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
