import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Browser, type Page } from './fixtures';
import { BLAST_RADIUS } from '../packages/shared/src/combat';
import { PLACES } from '../packages/shared/src/world/places';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// Real Miami's polygon buildings (F6 #1574, docs/DESTRUCTION.md "Miami's polygon buildings"): a blockout building is one
// solid prism until it is first hit; a blast cuts it into chunks on the server, every client cuts the same building from
// the chunk ids (sim.onPolyWake), draws it with a mesh of its own and gives its prediction the chunk colliders, so a
// player walks through the hole with no snap back, and the other players see them inside. Towers topple, everything
// rebuilds once nobody is near, and leaving the room frees it all. Each world on a server of its own and a free port: no
// traffic, pedestrians or police; the blast and the topple are the server's (BLAST_AT, TOPPLE_AT), timed from the moment
// a player's arrival wakes the Miami zone.

interface Place {
  x: number;
  z: number;
  look: { x: number; z: number };
}
const place = (id: string): Place => {
  const p = PLACES.find((q) => q.id === id);
  if (!p || p.x === undefined || p.z === undefined || !p.look) throw new Error(`no place ${id}`);
  return { x: p.x, z: p.z, look: p.look };
};
/** A turned two-storey Brickell low-rise (bk-w255188229): the player starts 22 m out, square on to its 30 m wall; `look` is on the wall, at its middle. */
const LOWRISE = place('miami-blast-lowrise');
/** The 30 m Brickell tower (bk-w294683622), from 45 m off its long side; about 680 m from the low-rise. */
const TOWER = place('miami-blast-tower');
const TOWER_ID = 'bk-w294683622';

/** The low-rise wall's outward normal (the place faces the wall square on). */
const out = (() => {
  const d = Math.hypot(LOWRISE.x - LOWRISE.look.x, LOWRISE.z - LOWRISE.look.z);
  return { x: (LOWRISE.x - LOWRISE.look.x) / d, z: (LOWRISE.z - LOWRISE.look.z) / d };
})();
/** How far a point is in past the wall's plane, along its inward normal (negative: outside). */
const inward = (p: { x: number; z: number }): number => -((p.x - LOWRISE.look.x) * out.x + (p.z - LOWRISE.look.z) * out.z);
/** The yaw that walks square on into the wall (forward is (-sin yaw, -cos yaw)). */
const INTO_WALL = Math.atan2(out.x, out.z);
/** The rocket's burst: half a metre out from the wall's middle, 1.5 m up (as the measurements in docs/DESTRUCTION.md). */
const BLAST = { x: LOWRISE.look.x + out.x * 0.5, y: 1.5, z: LOWRISE.look.z + out.z * 0.5 };
/** Out of the blast's reach, measured from the wall (the burst is half a metre out and 1.5 m up). */
const CLEAR = BLAST_RADIUS + 2;

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

/** A game server of the test's own on a free port (as tower-floors.spec.ts), with the given extra env. */
async function startServer(env: Record<string, string>): Promise<{ url: string; stop: () => void }> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', ...env },
    stdio: 'ignore',
    detached: true,
  });
  const stop = (): void => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  };
  await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
  return { url, stop };
}

interface Cut {
  id: string;
  chunks: number;
  down: number;
  handingOver: boolean;
  toppled: boolean;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; y: number; z: number } | null;
  health: number;
  remotes: { id: number; x: number; z: number }[];
  mounds: number;
  lightKeyChanges: number;
  miami: { view: boolean; coast: boolean; hold: boolean; colliders: number; buildingTiles: number };
  miamiPoly: {
    destruction: boolean | null;
    on: boolean;
    cut: Cut[];
    held: { tables: number; chunks: number; colliderWait: number; excluded: number };
    pendingTopples: number[];
    meshes: { meshes: number; pending: number; falling: number } | null;
    list: { id: string; triangles: number; falling: boolean }[];
    massingCut: number;
  };
  press(code: string, down: boolean): void;
  setYaw(v: number): void;
}
interface Left {
  miamiPoly: { tables: number; chunks: number; pending: number; excluded: number; view: boolean };
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const poly = (page: Page) => game(page, (g) => g.miamiPoly);
/** What a page's simulation has cut, as `id:down` sorted (the same on every client once their snapshots agree). */
const cutOf = (page: Page) => game(page, (g) => g.miamiPoly.cut.map((c) => `${c.id}:${c.down}${c.toppled ? ':toppled' : ''}`).sort().join(','));

/** A player's page in a browser of its own (multiplayer.spec.ts: pages of one browser share its software renderer). */
async function player(browser: Browser): Promise<Page> {
  const own = await browser.browserType().launch();
  return (await own.newContext({ viewport: { width: 640, height: 360 } })).newPage();
}

/** Joins at a place link (`?play` too, so the fixtures hold the other pages' frames while it joins) and waits for Miami to be in and the hold to end. */
async function join(page: Page, url: string, at: string): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&at=${at}&quality=low&server=${encodeURIComponent(url)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 120_000 }).toBeGreaterThan(2);
  await expect.poll(() => game(page, (g) => g.miami), { timeout: 90_000 }).toMatchObject({ coast: true, hold: false });
  await expect.poll(() => game(page, (g) => Math.min(g.miami.colliders, g.miami.buildingTiles)), { timeout: 90_000 }).toBeGreaterThan(0);
  // The room allows Miami's destruction, and the prediction has the polygon source.
  await expect.poll(() => game(page, (g) => ({ destruction: g.miamiPoly.destruction, on: g.miamiPoly.on })), { timeout: 90_000 }).toEqual({ destruction: true, on: true });
  return game(page, (g) => g.playerId);
}

const self = async (page: Page) => (await game(page, (g) => g.self))!;

/**
 * Whether the asset build is there (`pnpm assets`: dist-assets). Without it (CI's e2e jobs don't build it) the client
 * has no kit materials and never builds real Miami's view (main.ts: `if (kit)`), so there is no mesh of a cut building
 * to read: what the meshes show is asserted only with the build (as multiplayer.spec.ts does for avatars' models), and
 * by miami-poly-view.test.ts everywhere. The simulation's side (what is cut, what is down, the colliders the walks
 * meet, topples, mounds, the rebuild, what leaving frees) is asserted either way.
 */
const BUILT = existsSync('dist-assets/manifest.json'); // (Playwright runs from the repository's root.)

/**
 * With the asset build: waits for the page's Miami view to hold its cut buildings' layer (the lazy view chunk with the
 * blockout's data in: `miamiPoly.meshes` is null until then; the prediction is in long before it). False without the
 * build: nothing of the view to wait for.
 */
async function viewReady(page: Page): Promise<boolean> {
  if (!BUILT) return false;
  await expect.poll(async () => (await poly(page)).meshes !== null, { timeout: 240_000, intervals: [1000] }).toBe(true);
  return true;
}

/**
 * Walks `page`'s player with `keys` held at `yaw`, sampling its distance in past the wall every half second, until
 * `done(samples)` says so. Returns the samples (the keys are let go).
 */
async function walk(page: Page, yaw: number, keys: string[], done: (d: number[]) => boolean, timeout = 60_000): Promise<number[]> {
  const samples = [inward(await self(page))];
  await page.evaluate(`window.__game.setYaw(${yaw})`);
  await page.evaluate(`(${((ks: string[]) => ks.forEach((k) => (window as unknown as { __game: GameDebug }).__game.press(k, true))).toString()})(${JSON.stringify(keys)})`);
  try {
    await expect
      .poll(async () => {
        samples.push(inward(await self(page)));
        return done(samples);
      }, { timeout, intervals: [500] })
      .toBe(true);
  } finally {
    await page.evaluate(`(${((ks: string[]) => ks.forEach((k) => (window as unknown as { __game: GameDebug }).__game.press(k, false))).toString()})(${JSON.stringify(keys)})`);
  }
  return samples;
}
/** No move over the last three seconds of samples (a software-rendered frame can take a second or two). */
const stalled = (d: number[]): boolean => d.length > 6 && Math.max(...d.slice(-6)) - Math.min(...d.slice(-6)) < 0.05;
/** The largest step back (against the walk) in a run of samples: a snap back shows here. */
const worstStepBack = (d: number[]): number => {
  let most = -Infinity;
  let worst = 0;
  for (const v of d) {
    worst = Math.max(worst, most - v);
    most = Math.max(most, v);
  }
  return worst;
};

/** Walks square on into the wall until it stops; returns the samples. The wall stands where it is walked into. */
async function walkIntoWall(page: Page): Promise<number[]> {
  const d = await walk(page, INTO_WALL, ['KeyW'], (s) => (stalled(s) && s[s.length - 1]! > -3) || s[s.length - 1]! > 2);
  // Stopped at the wall: the body's half-width out from it, never past it on the way (a walk through and a snap back).
  expect(d[d.length - 1]!).toBeLessThan(0);
  expect(d[d.length - 1]!).toBeGreaterThan(-1);
  expect(Math.max(...d)).toBeLessThan(0.05);
  return d;
}

/** Walks in through the hole in the wall's middle and on into the building until something inside stops it. */
async function walkThroughHole(page: Page): Promise<number[]> {
  const d = await walk(page, INTO_WALL, ['KeyW'], (s) => s[s.length - 1]! > 3 && stalled(s));
  // Well in past the wall's plane, and never set back on the way (the prediction and the server agreed on the hole).
  expect(d[d.length - 1]!).toBeGreaterThan(3);
  expect(worstStepBack(d)).toBeLessThan(0.1);
  return d;
}

/** The other page sees player `id` where that player's own client has them, give or take the interpolation. */
async function seenAt(viewer: Page, id: number, at: { x: number; z: number }): Promise<void> {
  await expect
    .poll(async () => {
      const them = (await game(viewer, (g) => g.remotes.map((r) => ({ id: r.id, x: r.x, z: r.z })))).find((r) => r.id === id);
      return them ? Math.hypot(them.x - at.x, them.z - at.z) < 1 : false;
    }, { timeout: 30_000 })
    .toBe(true);
}

/** Leaves the room for the home screen (the menu's Leave, as lobby.spec.ts) and returns what the world left behind. */
async function leave(page: Page): Promise<Left> {
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  await page.locator('.sm-leave').click();
  await expect(page.locator('.home-play')).toBeVisible();
  return page.evaluate(() => (window as unknown as { __gameLeft: Left }).__gameLeft);
}
const NOTHING_LEFT: Left = { miamiPoly: { tables: 0, chunks: 0, pending: 0, excluded: 0, view: false } };

test.describe.serial('a Miami low-rise blown open', () => {
  let server: { url: string; stop: () => void } | undefined;
  /** The three players, each in a browser of its own, kept from the first test to the second (the rebuild needs players who saw the hole). */
  let browsers: Browser[] = [];
  let [a, b, c] = [] as Page[];
  /** What the blast cut, as `id:down`, once it settled. */
  let blown = '';

  // The blast goes off 75 s after the first player's arrival wakes the zone: time for the second to join and for the
  // first to walk to the wall and back out of its reach. A destroyed building stands up 20 s after its last damage once
  // nobody is within 150 m (never while the first test's players stand there).
  test.beforeAll(async ({ browser }) => {
    server = await startServer({ BLAST_AT: `${BLAST.x},${BLAST.y},${BLAST.z},75`, REBUILD_AFTER: '20' });
    browsers = await Promise.all([0, 1, 2].map(() => browser.browserType().launch()));
    [a, b, c] = await Promise.all(browsers.map(async (x) => (await x.newContext({ viewport: { width: 640, height: 360 } })).newPage()));
  });
  test.afterAll(async () => {
    await Promise.all(browsers.map((x) => x.close().catch(() => undefined)));
    server?.stop();
  });

  test('a blast cuts the building alike on both screens; a player walks through the hole, and so does a late joiner', async () => {
    test.setTimeout(540_000);
    const { url } = server!;
    const [aId] = await Promise.all([join(a!, url, 'miami-blast-lowrise'), join(b!, url, 'miami-blast-lowrise')]);
    for (const p of [a!, b!]) expect((await poly(p)).cut).toEqual([]);

    // Before the blast the wall is solid: the walk stops at it. Then back out of the blast's reach.
    expect(inward(await self(a!))).toBeLessThan(-20);
    await walkIntoWall(a!);
    await walk(a!, INTO_WALL, ['KeyS'], (s) => s[s.length - 1]! < -CLEAR - 1);
    // Still whole (the blast had not gone off yet: else the walk proved nothing).
    for (const p of [a!, b!]) expect((await poly(p)).cut).toEqual([]);

    // The server's blast cuts the low-rise on both screens: the same building, the same chunks down, handed over.
    await expect.poll(async () => (await poly(a!)).cut.length, { timeout: 120_000 }).toBeGreaterThan(0);
    for (const p of [a!, b!]) await expect.poll(async () => (await poly(p)).cut.every((x) => !x.handingOver)).toBe(true);
    blown = await cutOf(a!);
    expect(blown).toMatch(/^bk-w255188229:[1-9]\d*$/);
    await expect.poll(() => cutOf(b!)).toBe(blown);
    for (const p of [a!, b!]) {
      // Drawn by a mesh of its own, and let go of by the massing; every chunk collider in.
      if (await viewReady(p)) {
        await expect.poll(async () => (await poly(p)).meshes?.pending ?? -1, { timeout: 60_000 }).toBe(0);
        const drawn = await poly(p);
        expect(drawn.list.map((m) => m.id)).toEqual(['bk-w255188229']);
        expect(drawn.massingCut).toBe(1);
      }
      await expect.poll(async () => (await poly(p)).held.colliderWait).toBe(0);
      expect(await game(p, (g) => g.lightKeyChanges)).toBe(0);
    }

    // A walks in through the hole, with no snap back, and B sees them inside.
    await walkThroughHole(a!);
    await seenAt(b!, aId, await self(a!));
    expect(await cutOf(a!)).toBe(blown);

    // A late joiner gets the same building cut, the same chunks down, and walks in through the hole at once.
    const cId = await join(c!, url, 'miami-blast-lowrise');
    await expect.poll(() => cutOf(c!)).toBe(blown);
    await expect.poll(async () => (await poly(c!)).cut.every((x) => !x.handingOver)).toBe(true);
    await walkThroughHole(c!);
    await seenAt(a!, cId, await self(c!));
    for (const p of [a!, b!, c!]) expect(await game(p, (g) => g.lightKeyChanges)).toBe(0);
  });

  test('once nobody is within 150 m the low-rise stands whole again on both screens, its wall solid', async () => {
    test.setTimeout(480_000);
    expect(blown).not.toBe('');
    const { url } = server!;
    // A and C go to the tower's place link, 680 m off, while B still stands by the low-rise (so it can't stand up yet): they join a
    // room whose low-rise is cut.
    await Promise.all([join(a!, url, 'miami-blast-tower'), join(c!, url, 'miami-blast-tower')]);
    for (const p of [a!, c!]) {
      const at = await self(p);
      expect(Math.hypot(at.x - TOWER.x, at.z - TOWER.z)).toBeLessThan(5);
      expect(Math.hypot(at.x - LOWRISE.look.x, at.z - LOWRISE.look.z)).toBeGreaterThan(600);
      await expect.poll(() => cutOf(p)).toBe(blown);
    }
    // B leaves for the home screen with the hole in view: the world frees every table, chunk, exclusion and mesh of it.
    expect(await leave(b!)).toEqual(NOTHING_LEFT);
    // Nobody is within 150 m now: the rebuild, on both screens. Nothing cut, the massing has every building back.
    for (const p of [a!, c!]) {
      await expect.poll(async () => (await poly(p)).cut, { timeout: 90_000 }).toEqual([]);
      if (await viewReady(p)) {
        const s = await poly(p);
        expect(s.massingCut).toBe(0);
        expect(s.list).toEqual([]);
      }
    }
    // B comes back to the low-rise and finds its wall solid where the hole was.
    await join(b!, url, 'miami-blast-lowrise');
    expect((await poly(b!)).cut).toEqual([]);
    await walkIntoWall(b!);
    expect((await poly(b!)).cut).toEqual([]);
  });
});

test.describe('a Miami tower toppled', () => {
  let server: { url: string; stop: () => void } | undefined;
  // Its base band's walls on its own +u side knocked out 40 s after the first player's arrival wakes the zone.
  test.beforeAll(async () => {
    server = await startServer({ TOPPLE_AT: `${TOWER_ID},0,40` });
  });
  test.afterAll(() => server?.stop());

  test('a tower topples on both screens, lies where it fell, and a late joiner sees it down', async ({ browser }) => {
    test.setTimeout(540_000);
    const { url } = server!;
    const a = await player(browser);
    const b = await player(browser);
    await Promise.all([join(a, url, 'miami-blast-tower'), join(b, url, 'miami-blast-tower')]);
    for (const p of [a, b]) {
      // At the place link, the tower still standing (the topple had not gone off yet: else nobody saw it fall).
      const at = await self(p);
      expect(Math.hypot(at.x - TOWER.x, at.z - TOWER.z)).toBeLessThan(5);
      expect((await poly(p)).cut).toEqual([]);
    }
    const tower = (p: Page) => game(p, (g) => g.miamiPoly.cut.find((c) => c.id === 'bk-w294683622') ?? null);

    // Down on both: toppled, every topple started (none kept back), the block landed and its mound laid.
    for (const p of [a, b]) {
      await expect.poll(async () => (await tower(p))?.toppled ?? false, { timeout: 120_000 }).toBe(true);
      await expect.poll(async () => (await poly(p)).pendingTopples, { timeout: 60_000 }).toEqual([]);
      if (await viewReady(p)) await expect.poll(async () => (await poly(p)).meshes?.falling ?? -1, { timeout: 120_000 }).toBe(0);
      await expect.poll(() => game(p, (g) => g.mounds), { timeout: 60_000 }).toBeGreaterThan(0);
    }
    const down = await cutOf(a);
    await expect.poll(() => cutOf(b)).toBe(down);
    const t = (await tower(a))!;
    expect(t.down).toBeGreaterThan(t.chunks / 2);

    // A late joiner gets it down too.
    const c = await player(browser);
    await join(c, url, 'miami-blast-tower');
    await expect.poll(() => cutOf(c)).toBe(down);
    await expect.poll(async () => (await poly(c)).pendingTopples).toEqual([]);
    await expect.poll(() => game(c, (g) => g.mounds), { timeout: 60_000 }).toBeGreaterThan(0);
    for (const p of [a, b, c]) expect(await game(p, (g) => g.lightKeyChanges)).toBe(0);

    // Leaving with a toppled tower in view frees it all too.
    for (const p of [a, b, c]) expect(await leave(p)).toEqual(NOTHING_LEFT);
  });
});
