import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { PLACES } from '../packages/shared/src/world/places';

/**
 * The slice's client budgets (docs/PLAN.md, Budgets): first download, draw calls, triangles and
 * texture memory per tier, and no growth in JS heap or GPU resources over a soak that includes
 * a car crash, a collapse and debris. Frame time is reported, not gated: CI renders with
 * SwiftShader on the CPU, so its frame time says nothing about a laptop GPU.
 */
const ORIGIN = 'http://127.0.0.1:8788';
const MB = 1e6;
const BUDGETS = {
  medium: { drawCalls: 800, triangles: 3_000_000, textureMb: 600 },
  low: { drawCalls: 300, triangles: 800_000, textureMb: 250 },
} as const;
const FIRST_DOWNLOAD_MB = 15;
/**
 * Screenshot cameras ([x, y, z, targetX, targetY, targetZ]) out on the water and up in the air, where the whole bay is in
 * view, and on Lantern Point's streets. Each looks at a point 25 m ahead, where a player would stand: cells stream and the sun's shadow box centres there.
 * Low read 1.2M triangles at the north drop-off before detail ranges (small-cull.ts addRange).
 */
const VIEWS = {
  'the bay off the city': [-30, 3, -100, -22, 2, -76],
  'the north drop-off': [-60, 2, -600, -60, 1, -575],
  'a jetpack over the spawn': [10, 62, 40, 5, 56, 18],
  'a helicopter over the bay': [-100, 150, -200, -85, 141, -182],
  // At street level on Lantern Point, among the mansions, palms, park beds and the marina: Low read 1.1-1.9M here
  // (Palazzo Mare's interior drawn from the street, every park plant and dock cleat in one draw, cruisers at full LOD).
  'Lantern Point: Palazzo Mare from the south street': [31, 3, -500, 31, 2, -476],
  'Lantern Point: the east avenue by Palazzo Mare': [49, 3, -500, 49, 2, -470],
  'Lantern Point: the middle street looking east': [-10, 3, -437, 15, 2, -437],
  'Lantern Point: Casa Luma from the north street': [-43, 3, -375, -43, 2, -400],
  'Lantern Point: the marina spine': [70, 3, -440, 82, 2, -460],
  'Lantern Point: the west avenue': [-49, 3, -380, -49, 2, -410],
} as const;
/**
 * Real Miami's perf positions (docs/miami/ARCHITECTURE.md, #1577): place links, so they follow Miami wherever its origin
 * is. Each is measured looking four ways at eye height, since the worst way isn't the place's own (Ocean Drive's is west,
 * across South Beach, not up the drive), and gated on the worst. Low draws are held under MAIN_DRAWS here, not just the
 * 300 budget, so MI6/MI7's facades have their room.
 */
const MIAMI_VIEWS = ['ocean-drive', 'brickell-ave'] as const;
const MAIN_DRAWS = 270;
/** Heap may settle a little (caches, JIT); a leak grows with every chunk and lap. */
const HEAP_GROWTH_MB = 5;

interface RenderInfo {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  texturesSize: number;
  renderTargets: number;
  programs: number;
}

const results: Record<string, unknown> = {};
const game = <T>(page: Page, body: string) => page.evaluate(`(() => { const g = window.__game; ${body} })()`) as Promise<T>;

async function open(page: Page, tier: 'low' | 'medium'): Promise<{ cdp: CDPSession; bytes: () => number; loadMs: number }> {
  const cdp = await page.context().newCDPSession(page);
  let bytes = 0;
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  cdp.on('Network.loadingFinished', (e: { encodedDataLength: number }) => { bytes += e.encodedDataLength; });
  const started = Date.now();
  // Pinned to full night: the room's clock would otherwise put each run at a different hour, and night is the costly
  // end of the day (lamp lights, light pools, headlights).
  await page.goto(`${ORIGIN}/?play&quality=${tier}&time=21.5`);
  // A wait for the join, not a budget (none is set on load time; loadMs is reported). Main's green Medium runs on CI took
  // 45 to 66 s to their third snapshot (SwiftShader building the first frame's ~120 programs, first-load-profile), so a
  // 60 s wait failed on the slower runners with nothing wrong. A hang still fails here.
  await expect.poll(() => game<number>(page, 'return g?.snapshots ?? 0'), { timeout: 120_000 }).toBeGreaterThan(2);
  // One call for both: each call waits for the frame in progress, and a Medium frame takes seconds under SwiftShader.
  const { assets, kit } = await game<{ assets: boolean; kit: boolean }>(page, 'return { assets: g.assets, kit: g.kit }');
  expect(assets).toBe(true);
  // Buildings must come from the kit, never the grey-box fallback.
  expect(kit, 'buildings drawn from the kit').toBe(true);
  // Let late loads (textures, clips) land before counting.
  await page.waitForTimeout(3000);
  return { cdp, bytes: () => bytes, loadMs: Date.now() - started };
}

/**
 * Waits for what loads in the background after the first frames: the street furniture (started now rather than after eight
 * seconds of play, a minute or more of SwiftShader frames on CI), and the
 * pedestrian and officer cast with the sidearm (each drawn once far under the world for two frames). Then loads every
 * car style the tier carries (normally each on first sight) and waits for their out-of-sight warm-up frames. Counted
 * before these land, Low read ~190 draws; after, ~270: whether a run's sample fell before or after them decided it.
 * Returns the bytes downloaded before the car styles, which a player wouldn't have fetched yet.
 */
async function settle(page: Page, bytes: () => number): Promise<number> {
  await game(page, 'g.loadFurniture()');
  await expect.poll(() => game<boolean>(page, 'return g.props.furnitureReady'), { timeout: 120_000 }).toBe(true);
  await expect.poll(() => game<boolean>(page, 'return g.pedsWarm'), { timeout: 180_000 }).toBe(true);
  const before = bytes();
  await game(page, 'g.loadCarStyles()');
  await expect.poll(() => game<boolean>(page, 'return g.carRoofs.every((f) => f.onGpu)'), { timeout: 120_000 }).toBe(true);
  return before;
}

type Groups = Record<string, { main: number; shadow: number; triangles: number; shadowTriangles?: number }>;

/** The worst frame's counts over a short window, since shadow and post passes vary by frame. */
async function worstFrame(page: Page, ms = 1500): Promise<RenderInfo> {
  return (await sampleFrames(page, ms, false)).worst;
}

/**
 * {@link worstFrame}, plus the draws in the sampled frame with the most draws by top-level scene group, split into the
 * view and shadow passes, so a report can say where draws went (perf/draw-report.mjs). The groups are counted in the
 * same frames as the worst frame's counts, rather than in two more frames of their own: under SwiftShader a Medium
 * frame takes 5 to 11 s on CI, and the separate pass cost the Medium test four or more frames of its 360 s.
 */
async function worstFrameAndGroups(page: Page, ms = 1500): Promise<{ worst: RenderInfo; groups: Groups }> {
  return sampleFrames(page, ms, true);
}

async function sampleFrames(page: Page, ms: number, withGroups: boolean): Promise<{ worst: RenderInfo; groups: Groups }> {
  return page.evaluate(async ({ ms, withGroups }) => {
    type Geo = { index: { count: number } | null; attributes: { position?: { count: number } }; drawRange: { start: number; count: number } };
    type Obj = { name: string; type: string; parent: Obj | null; isMesh?: boolean; geometry?: Geo; count?: number; onBeforeRender: (...a: unknown[]) => void };
    type Counts = Record<string, { main: number; shadow: number; triangles: number; shadowTriangles?: number }>;
    type Hook = (this: Obj, r: unknown, s: unknown, camera: { isOrthographicCamera?: boolean }) => void;
    const g = (window as unknown as { __game: { renderInfo(): RenderInfo; scene: Obj & { traverse(f: (o: Obj) => void): void } } }).__game;
    // Each render item counts as the draw that issues it, hooked on the meshes' shared onBeforeRender.
    let hooked: { onBeforeRender: Hook } | null = null;
    let original: Hook | null = null;
    let counts: Counts = {};
    if (withGroups) {
      const scene = g.scene;
      let proto: Record<string, unknown> | null = null;
      scene.traverse((o) => {
        if (proto || !o.isMesh) return;
        let p = Object.getPrototypeOf(o) as Record<string, unknown> | null;
        while (p && !Object.prototype.hasOwnProperty.call(p, 'onBeforeRender')) p = Object.getPrototypeOf(p) as Record<string, unknown> | null;
        proto = p;
      });
      const topOf = (o: Obj): Obj => {
        let top = o;
        while (top.parent && top.parent !== scene) top = top.parent;
        return top;
      };
      if (proto) {
        hooked = proto as { onBeforeRender: Hook };
        original = hooked.onBeforeRender;
        hooked.onBeforeRender = function (this: Obj, _r, _s, camera) {
          const top = topOf(this);
          const key = top.name || top.type;
          const c = (counts[key] ??= { main: 0, shadow: 0, triangles: 0 });
          // What this draw submits: the index (or vertices) inside its draw range, times the instances.
          const geo = this.geometry;
          const tris = geo ? Math.round((Math.min(geo.drawRange.count, (geo.index?.count ?? geo.attributes.position?.count ?? 0) - geo.drawRange.start) / 3) * (this.count ?? 1)) : 0;
          // The sun's shadow camera is the only orthographic one in the world. Its triangles count in renderInfo's total
          // too (about a third of Low's), so they're kept apart: `triangles` stays the view pass's.
          if (camera.isOrthographicCamera) {
            c.shadow++;
            c.shadowTriangles = (c.shadowTriangles ?? 0) + tris;
          } else {
            c.main++;
            c.triangles += tris;
          }
        };
      }
    }
    try {
      let worst = g.renderInfo();
      let groups: Counts = {};
      let groupsDraws = -1;
      const end = performance.now() + ms;
      // At least one frame. The hook goes on between frames (this runs as its own task), so each wait below covers whole
      // frames, and the counts read after it are that frame's.
      do {
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        const i = g.renderInfo();
        if (i.drawCalls > worst.drawCalls) worst = { ...i, triangles: Math.max(i.triangles, worst.triangles) };
        else worst = { ...worst, triangles: Math.max(i.triangles, worst.triangles) };
        if (i.drawCalls > groupsDraws) {
          groupsDraws = i.drawCalls;
          groups = counts;
        }
        counts = {};
      } while (performance.now() < end);
      return { worst, groups };
    } finally {
      if (hooked && original) hooked.onBeforeRender = original;
    }
  }, { ms, withGroups });
}

async function frameTimes(page: Page, ms = 4000): Promise<{ p50: number; p95: number; fps: number }> {
  return page.evaluate(async (ms) => {
    const deltas: number[] = [];
    let last = performance.now();
    const end = last + ms;
    while (performance.now() < end) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      deltas.push(now - last);
      last = now;
    }
    deltas.sort((a, b) => a - b);
    const at = (p: number) => +deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * p))]!.toFixed(1);
    return { p50: at(0.5), p95: at(0.95), fps: +(1000 / (deltas.reduce((a, b) => a + b, 0) / deltas.length)).toFixed(1) };
  }, ms);
}

/**
 * The geometries and textures each top-level scene group holds, by name, so a soak that grows can say
 * where. Only what is in the scene: something uploaded and dropped without disposing won't show here.
 */
async function sceneResources(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    type Obj = { name: string; type: string; parent: Obj | null; geometry?: { uuid: string; name: string }; material?: unknown };
    const scene = (window as unknown as { __game: { scene: Obj & { traverse(f: (o: Obj) => void): void } } }).__game.scene;
    const seen = new Set<string>();
    const out: Record<string, string[]> = {};
    scene.traverse((o) => {
      let top = o;
      while (top.parent && top.parent !== scene) top = top.parent;
      const list = (out[top.name || top.type] ??= []);
      if (o.geometry && !seen.has(o.geometry.uuid)) {
        seen.add(o.geometry.uuid);
        list.push(`geo ${o.parent?.name ?? ''}/${o.name || o.geometry.name}`);
      }
      for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) as Record<string, { isTexture?: boolean; uuid: string; name: string } | undefined>[]) {
        for (const v of Object.values(m)) {
          if (v?.isTexture && !seen.has(v.uuid)) {
            seen.add(v.uuid);
            list.push(`tex ${v.name || o.name}`);
          }
        }
      }
    });
    return out;
  });
}

/** What each group gained between two {@link sceneResources} readings. */
function gained(before: Record<string, string[]>, after: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [group, list] of Object.entries(after)) {
    const had = new Map<string, number>();
    for (const k of before[group] ?? []) had.set(k, (had.get(k) ?? 0) + 1);
    const extra = list.filter((k) => {
      const n = had.get(k) ?? 0;
      had.set(k, n - 1);
      return n <= 0;
    });
    if (extra.length) out[group] = extra;
  }
  return out;
}

/**
 * The JS heap with no people in memory. Each walker, driver or boat crew member is a full skinned rig (about a
 * megabyte), and how many are near the camera at a given moment depends on where the server's crowd and traffic
 * happen to be, so readings taken with people in view swung by several megabytes on the same commit (1.4 to 6.5 MB
 * of "growth" across CI runs). Every person comes and goes many times during the laps, so a leak in creating or
 * freeing them still shows here; only the live crowd at the moment of reading is left out.
 */
async function heapWithoutPeople(page: Page, cdp: CDPSession): Promise<number> {
  await game(page, 'g.holdPeople = true');
  await expect.poll(() => game<number>(page, 'return g.peopleHeld'), { timeout: 60_000 }).toBe(0);
  const mb = await heapMb(cdp);
  await game(page, 'g.holdPeople = false');
  return mb;
}

/**
 * GPU resource counts with every loaded mesh drawn and every shader built, and no people in memory. Shaders met mid-game
 * build in the background and their meshes count only once drawn, so a mesh first seen in lap 1 whose build finished in
 * lap 2 read as growth (from #424). And a traffic driver's body is its own copy of a look, so whichever drivers happened
 * to be in view at a reading moved the counts by a body or two (3 geometries and 3 textures each); people come and go
 * all through the laps, so a body that isn't freed still shows.
 */
/** Geometries and textures on the GPU that are shared and loaded once (the models' and the accessories'): see `__game.sharedOnGpu`. */
type Shared = { geometries: number; textures: number };

async function gpuWithoutPeople(page: Page): Promise<RenderInfo & { scene: Record<string, string[]>; shared: Shared }> {
  await game(page, 'g.holdPeople = true');
  // And no home furniture: it loads only with the camera at a flat's door and goes when it leaves, so which door the walk
  // stood at when it counted moved the totals by a room's furniture (9 geometries and 27 textures, tower-c2 locally).
  await game(page, 'g.holdHomes = true');
  await expect.poll(() => game<number>(page, 'return g.peopleHeld'), { timeout: 60_000 }).toBe(0);
  await expect.poll(() => game<number>(page, 'return g.homeModels?.length ?? 0'), { timeout: 60_000 }).toBe(0);
  await game(page, 'return g.drawAll()');
  const info = await worstFrame(page, 300);
  const shared = await game<Shared>(page, 'return g.sharedOnGpu()');
  // What the scene holds at the same moment, without the people: read with them in view, the diff named whichever
  // bodies happened to be walking by, which pointed at the cast rather than at what had grown.
  const scene = await sceneResources(page);
  await game(page, 'g.holdPeople = false; g.holdHomes = false');
  return { ...info, scene, shared };
}

async function heapMb(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = (await cdp.send('Runtime.getHeapUsage')) as { usedSize: number };
  return +(usedSize / MB).toFixed(2);
}

test.describe.configure({ mode: 'serial' });

test.afterAll(() => {
  mkdirSync('perf-results', { recursive: true });
  writeFileSync('perf-results/client.json', JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
});

for (const tier of ['low', 'medium'] as const) {
  test(`${tier}: first download, draw calls, triangles and texture memory`, async ({ page }) => {
    // SwiftShader draws Medium at 720p at well under 1 fps, and every step below waits on frames: on CI the
    // test has taken 2.2 to over 3 minutes for the same commit, and ran into the 3-minute config timeout
    // inside the (reported, never gated) frame-time sample. The timeout only guards against a hang.
    // Low waits for its background loads first (settle), about a minute and a half under SwiftShader.
    test.setTimeout(tier === 'medium' ? 420_000 : 600_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Seconds into the test at each step, printed: where the time went when a run runs long (the soak prints the same).
    const t0 = Date.now();
    const mark = (step: string): void => console.log(`${tier} ${step}: ${Math.round((Date.now() - t0) / 1000)} s`);
    const { bytes, loadMs } = await open(page, tier);
    mark('loaded');
    // A mesh whose shader is still building in the background isn't drawn, so its draws, triangles and textures went
    // uncounted (main read 733k triangles on Low where the built view is 815k). Before each count, build every shader
    // in view at once: what's measured is the view as a player sees it once built.
    const buildView = () => game<void>(page, 'return g.buildView()');
    const budget = BUDGETS[tier];
    // Low (the draw-call gate) counts the world fully loaded, so the count doesn't depend on load timing. Medium still
    // counts what has landed by now: under SwiftShader its warm-ups take minutes, and its budgets aren't close on draws.
    const lowFirstDownload = tier === 'low' ? await settle(page, bytes) : null;
    if (tier === 'low') mark('settled');
    const frames: Record<string, RenderInfo> = {};
    const groups: Record<string, Groups> = {};
    // Noon (sun shadows) and night (street lights on) are the two expensive looks.
    for (const hour of [12, 21]) {
      await game(page, `g.setTime(${hour})`);
      await page.waitForTimeout(300);
      await buildView();
      ({ worst: frames[hour], groups: groups[hour] } = await worstFrameAndGroups(page));
      mark(`counted ${hour}:00`);
    }
    // Traffic moves, so what's on screen at the spawn changes from run to run (708k and 810k triangles on one
    // commit). Low caps its cars and people, so count the world without them and add the most they can add.
    let worldTriangles = 0;
    let trafficWorst = 0;
    // Draws without cars and people: the same every run, so a PR's report compares like with like (traffic moves ±10).
    let worldDraws = 0;
    // What the heaviest frame without traffic drew, by scene group: the world count moves ±10k run to run (what flies,
    // swims or loads past the spawn), so a failure says what it was (CI read 633k on main where a local run reads 613k).
    let worldGroups: Groups | undefined;
    if (tier === 'low') {
      trafficWorst = await game<number>(page, 'return g.trafficWorst()');
      await game(page, 'g.hideTraffic = true');
      for (const hour of [12, 21]) {
        await game(page, `g.setTime(${hour})`);
        await page.waitForTimeout(300);
        await buildView();
        const { worst: frame, groups: seen } = await worstFrameAndGroups(page);
        if (frame.triangles > worldTriangles) worldGroups = seen;
        worldTriangles = Math.max(worldTriangles, frame.triangles);
        worldDraws = Math.max(worldDraws, frame.drawCalls);
      }
      await game(page, 'g.hideTraffic = false');
      mark('counted without traffic');
    }
    const worst = Object.values(frames).reduce((a, b) => (b.drawCalls > a.drawCalls ? b : a));
    // Asked together: each page call waits for the frame in progress (seconds at Medium under SwiftShader), and the
    // frame-time sample starts once the other two have answered, as it did after them in turn.
    const [backend, textures, frameMs] = await Promise.all([
      game<string>(page, 'return g.backend'),
      game<{ bytes: number; width: number; height: number; label: string; kind: string }[]>(page, 'return g.textures()'),
      frameTimes(page),
    ]);
    mark('frame times');
    const result = {
      backend,
      firstDownloadMb: +((lowFirstDownload ?? bytes()) / MB).toFixed(2),
      loadMs,
      noon: frames[12],
      night: frames[21],
      groups: { noon: groups[12], night: groups[21] },
      ...(tier === 'low' ? { worldDraws, worldTriangles, trafficWorst, worldGroups } : {}),
      textureMb: +(Math.max(frames[12]!.texturesSize, frames[21]!.texturesSize) / MB).toFixed(1),
      // Where the texture memory goes when it's over: the largest textures on the GPU (client/src/texture-ledger.ts).
      largestTextures: textures.slice(0, 12).map((t) => `${(t.bytes / MB).toFixed(1)} MB ${t.width}x${t.height} ${t.kind} ${t.label}`),
      frameMs,
    };
    results[tier] = result;
    expect(errors).toEqual([]);
    expect(result.firstDownloadMb, 'first download (MB)').toBeLessThan(FIRST_DOWNLOAD_MB);
    expect(worst.drawCalls, 'draw calls').toBeLessThan(budget.drawCalls);
    expect(Math.max(frames[12]!.triangles, frames[21]!.triangles), 'triangles').toBeLessThan(budget.triangles);
    if (tier === 'low') {
      expect(trafficWorst, 'Low caps traffic').toBeLessThan(Infinity);
      expect(worldTriangles + trafficWorst, 'triangles: the world without traffic, plus the most capped traffic can add').toBeLessThan(budget.triangles);
      // The motor pool's vehicles sit ~250 m from the spawn, just outside BASE_MODEL_RANGE: they load only once a player
      // goes near. They used to load at random while the camera still sat at the origin before the spawn (+16k triangles).
      expect(worldGroups?.armor?.triangles ?? 0, 'military vehicles built at the spawn').toBeLessThan(1000);
    }
    expect(result.textureMb, 'texture memory (MB)').toBeLessThan(budget.textureMb);
  });
}

// The views from the water, the air and Lantern Point's streets, apart from the spawn's counts above: each view waits for
// what streams and builds round it, minutes of SwiftShader frames on CI. Together in one test they ran a slow runner past
// its 10-minute timeout (main at 0a93d2c), so they have a test and a CI job of their own. The timeout only guards a hang.
test("low views: triangles from the water, the air and Lantern Point's streets", async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { bytes } = await open(page, 'low');
  const buildView = () => game<void>(page, 'return g.buildView()');
  const budget = BUDGETS.low;
  // The world fully loaded, as the spawn's count above has it, without the cars and people: out on the water or up in
  // the air, Low draws cars only within `carRange` of the camera, so the world is the cost.
  await settle(page, bytes);
  await game(page, 'g.hideTraffic = true');
  const views: Record<string, { triangles: number; drawCalls: number }> = {};
  // The whole bay is in view from the water and the air: every bed of plants, cleat and palm in it would count.
  await game(page, 'g.setTime(12)');
  for (const [name, view] of Object.entries(VIEWS)) {
    await game(page, `g.view = ${JSON.stringify(view)}`);
    // Cells stream round the view, detail ranges and small-feature culling settle over a few frames.
    await page.evaluate(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(() => r(null))); });
    await page.waitForTimeout(2000);
    await buildView();
    // What builds as the camera comes near (a mansion's interior, seats, the boxwood) lands over a few more seconds:
    // count once the triangles stop changing, or a slow runner counts before them and under-reports.
    let frame = await worstFrame(page, 1000);
    for (let tries = 0; tries < 8; tries++) {
      await page.waitForTimeout(1500);
      const again = await worstFrame(page, 1000);
      const settled = Math.abs(again.triangles - frame.triangles) < frame.triangles * 0.02;
      frame = again;
      if (settled) break;
    }
    views[name] = { triangles: frame.triangles, drawCalls: frame.drawCalls };
  }
  await game(page, 'g.view = null');
  results.lowViews = views;
  expect(errors).toEqual([]);
  for (const [name, view] of Object.entries(views)) expect(view.triangles, `triangles from ${name}`).toBeLessThan(budget.triangles);
});

// Real Miami (MI3's blockout, later its facades): the camera at each perf position looking four ways, Miami built whole.
// Measured MI3 at Ocean Drive on Low: 148 draws and 282k triangles at worst (west), ~20 of the draws and 96k of the
// triangles the core city's merged meshes 5 km off, wholly past the far plane (small-cull.ts pastFar).
test('low views: draws and triangles in real Miami', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { bytes } = await open(page, 'low');
  await settle(page, bytes);
  await game(page, 'g.hideTraffic = true; g.setTime(21.5)');
  const views: Record<string, { triangles: number; drawCalls: number; groups: Groups }> = {};
  for (const id of MIAMI_VIEWS) {
    const place = PLACES.find((p) => p.id === id);
    if (!place || place.x === undefined || place.z === undefined) throw new Error(`no place ${id}`);
    const look = place.look ?? { x: place.x, z: place.z - 1 };
    const yaw = Math.atan2(look.x - place.x, look.z - place.z);
    for (const [k, turn] of ['ahead', 'left', 'behind', 'right'].entries()) {
      const a = yaw + (k * Math.PI) / 2;
      const view = [place.x, 3, place.z, place.x + Math.sin(a) * 25, 2, place.z + Math.cos(a) * 25];
      await game(page, `g.view = ${JSON.stringify(view)}`);
      // Miami's view comes in with the camera (its chunk and blockout data), then is built whole at once.
      await expect.poll(() => game<boolean>(page, 'return g.buildMiami()'), { timeout: 120_000 }).toBe(true);
      await page.evaluate(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(() => r(null))); });
      await page.waitForTimeout(2000);
      await game<void>(page, 'return g.buildView()');
      const { worst, groups } = await worstFrameAndGroups(page, 1500);
      views[`${id} ${turn}`] = { triangles: worst.triangles, drawCalls: worst.drawCalls, groups };
    }
  }
  await game(page, 'g.view = null');
  results.miamiViews = views;
  expect(errors).toEqual([]);
  for (const [name, view] of Object.entries(views)) {
    expect(view.drawCalls, `draws from ${name}`).toBeLessThan(MAIN_DRAWS);
    expect(view.triangles, `triangles from ${name}`).toBeLessThan(BUDGETS.low.triangles);
  }
});

test('low: unloading every streaming cell returns GPU resources to baseline, every cycle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Each step loads or unloads at once and draws one frame itself (below), so the check's length is a fixed number of
  // frames, not the runner's frame rate: waiting on the page's own frames at SwiftShader's 0.5 fps ran into the
  // 3-minute timeout. The timeout only guards against a hang.
  test.setTimeout(600_000);
  await open(page, 'low');
  // What isn't owned by a cell goes on the GPU once, on first use, and must be there before the baseline or a first use
  // mid-cycle reads as a leak: sea life (warmed when an animal first comes in range), the pedestrian and driver cast,
  // every car style (the police cruiser's used to arrive with the first patrol), and the street furniture.
  await game<void>(page, 'return g.warmSea()');
  await expect.poll(() => game<boolean>(page, 'return g.pedsWarm'), { timeout: 180_000 }).toBe(true);
  await game(page, 'g.loadCarStyles()');
  await expect.poll(() => game<boolean>(page, 'return g.carRoofs.every((f) => f.onGpu)'), { timeout: 120_000 }).toBe(true);
  await expect.poll(() => game<boolean>(page, 'return g.props.furnitureReady'), { timeout: 120_000 }).toBe(true);
  // And the indoor chairs and stools near the spawn (built as the camera nears them).
  await expect.poll(() => game<boolean>(page, 'return g.props.seatsReady'), { timeout: 120_000 }).toBe(true);
  // No live people while counting: the crowd and traffic wander in and out of view on the server's clock, and each person
  // in view brought a body's geometry and textures with them, so reloads differed by a body (3 geometries) or two. People
  // aren't owned by cells; the soak below covers them coming and going.
  await game(page, 'g.holdPeople = true');
  await expect.poll(() => game<number>(page, 'return g.peopleHeld'), { timeout: 60_000 }).toBe(0);
  const memory = () => game<RenderInfo>(page, 'return g.renderInfo()');
  const cells = () => game<string[]>(page, 'return g.cells');
  const settle = async (radius: number) => {
    await game(page, `g.setStreamRadius(${radius})`);
    // One frame with frustum culling off, so everything loaded is uploaded and counted whichever way the camera faces
    // (the renderer counts only what it has drawn: a mesh at the edge of the view made reloads differ by 2).
    await game(page, 'return g.drawAll()');
    expect(await game<number>(page, 'return g.shaderBuilds.pending'), 'shader builds left after drawAll').toBe(0);
    return (await cells()).length;
  };
  // Start from nothing: cells kept inside the unload slack would otherwise make the first count differ.
  expect(await settle(-1)).toBe(0);
  // Late loads (street furniture, lamps, a pedestrian body first drawn) land on their own clock, not the cells': count
  // only once the GPU's geometry count has stopped moving, or one that lands after the baseline reads as a leak.
  const stable = async () => {
    let last = -1;
    let since = Date.now();
    await expect.poll(async () => {
      const n = (await memory()).geometries;
      if (n !== last) { last = n; since = Date.now(); }
      return Date.now() - since;
    }, { timeout: 60_000, intervals: [500] }).toBeGreaterThan(3000);
  };
  const full = await settle(180);
  expect(full, 'cells loaded around the spawn').toBeGreaterThan(3);
  await stable();
  const loadedGeometries = (await memory()).geometries;
  expect(await settle(-1)).toBe(0);
  await stable();
  const baseline = await memory();
  expect(baseline.geometries, 'unloading the cells frees their geometry').toBeLessThan(loadedGeometries);
  const cycles: number[] = [];
  for (let i = 0; i < 3; i++) {
    expect(await settle(180)).toBe(full);
    // As for the first load: some of a cell's content lands on its own clock after the cell loads.
    await stable();
    cycles.push((await memory()).geometries);
    expect(await settle(-1)).toBe(0);
    const after = await memory();
    expect(after.geometries, `geometries after unload ${i + 1}`).toBe(baseline.geometries);
    expect(after.textures, `textures after unload ${i + 1}`).toBe(baseline.textures);
  }
  // Every reload builds the same set.
  expect(new Set(cycles).size).toBe(1);
  results.streaming = { cells: full, geometriesLoaded: cycles[0], geometriesUnloaded: baseline.geometries, textures: baseline.textures };
  expect(errors).toEqual([]);
});

test('medium: no growth in heap or GPU resources over repeated laps after a crash and collapse', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // SwiftShader renders Medium at about 1 fps at 720p; a small canvas keeps the soak to a few minutes
  // without changing what gets created or freed. The soak's length is set by its steps, and every
  // step waits on a frame, so its wall time follows the runner's CPU: the same commit has taken 3.4
  // and over 5 minutes on different runners. Frame time is reported, not gated (see the top of this
  // file), so the timeout only guards against a hang and leaves room for a slow runner.
  // Raised from 600 s on 2026-11-30: with the resort tower, raised bridges and car crumple in the Medium scene, CI runs hit
  // 600 s in the last lap (a slow frame, not a hang). The job's own 20-minute limit still bounds it.
  test.setTimeout(900_000);
  // Seconds into the test at each step, printed and kept in the report: where the time went when a run runs long.
  const t0 = Date.now();
  const phases: Record<string, number> = {};
  const mark = (step: string): void => { phases[step] = Math.round((Date.now() - t0) / 1000); console.log(`soak ${step}: ${phases[step]} s`); };
  await page.setViewportSize({ width: 480, height: 270 });
  const { cdp } = await open(page, 'medium');
  mark('loaded');
  // Car styles load on first sight, and the police cruiser's (10 geometries, 6 textures) arrives with the first patrol, which
  // the crash can bring in any lap. Load them all before counting so a late patrol isn't read as a leak. Started here, so
  // their downloads and out-of-sight warm-ups run alongside the sea life's and the cast's (as #1061 did for the sea life):
  // started after the cast, on a slow runner they still hadn't reached the GPU 120 s later (4 of the 5 full runs on main,
  // 2026-12-07/08, every one on a runner that took 66 s or more to load).
  await game(page, 'g.loadCarStyles()');
  // Sea life downloads and warms one species at a time, when the first of it swims within drawing range: a shark or
  // dolphin that first came close in lap 2 or 3 read as growth (one skinned body and its two textures, 536 -> 537
  // geometries on CI). Warm every species before counting, as the streaming check below does. The hook also draws each one
  // once under the world: compiling alone uploads no buffers, so a species first drawn mid-lap still grew the count.
  // Every warm-up below waits on whole frames (a load's callbacks, a compile, two frames drawn with the bodies far under the
  // world), and a Medium frame of the street is seconds under SwiftShader: on a slow runner these warm-ups took 390 s of
  // the 900. The camera looks straight up from where it stands while they run, so those frames draw the sky rather than
  // the street (96 s -> 51 s locally). It stays put, so the same cells stay loaded, and the views come back before
  // anything is counted: lap 1 draws them all before the reading the later laps are compared with.
  await game(page, 'const c = g.camera; g.view = [c.x, c.y, c.z, c.x + 0.01, c.y + 100, c.z]');
  const queued = await game<number>(page, 'return g.compileInFlight');
  await game<void>(page, 'return g.warmSea()');
  mark('sea life warm');
  // Where that went, when a slow runner spends minutes here: compiles already queued, then each warm-up's load and compile.
  console.log(`soak sea life: ${queued} compiles queued before it, warm-ups ${JSON.stringify(await game<unknown>(page, 'return g.seaWarmTimes'))}`);
  // The pedestrian and officer cast loads and compiles in the background, which takes a while under
  // SwiftShader. Counting before it lands made a late warm-up look like growth between laps.
  await expect.poll(() => game<boolean>(page, 'return g.pedsWarm'), { timeout: 180_000 }).toBe(true);
  mark('cast warm');
  // The cash truck's guards (and its driver) wear their own two bodies, loaded when the first truck sets out (three
  // minutes into the room, so during the laps): +2 geometries on CI when they weren't warmed before counting.
  await game<void>(page, 'return g.warmGuards()');
  mark('guards warm');
  // What people wear is shared too, cached per kind and per body (accessories.ts), and goes on the GPU when someone first
  // wears it in view: a watch first seen on a body in lap 3 read as +3 geometries (855 -> 858 on #1151's run), and main's
  // green runs only came out even by luck. Draw every accessory of every body in the cast once, before counting.
  await game<void>(page, 'return g.warmAccessories()');
  await game(page, 'g.view = null');
  mark('people warm');
  // Every car style (loading since the page joined, above) is on the GPU before counting.
  await expect.poll(() => game<boolean>(page, 'return g.carRoofs.every((f) => f.onGpu)'), { timeout: 120_000 }).toBe(true);
  mark('cars on GPU');
  // The street furniture loads once the first download is well over (eight seconds of play, which under SwiftShader
  // is many more on the clock); its geometry and textures land on the GPU with its first drawn frame. Count after that.
  await expect.poll(() => game<boolean>(page, 'return g.props.furnitureReady'), { timeout: 120_000 }).toBe(true);
  // The indoor seats (bar stools and the rest) load after the furniture and land on the GPU with their first drawn frame.
  // The sea-life warm-up above used to give them time to do that; now that it is quicker, wait for them before counting,
  // as the streaming check does, or a stool that lands in lap 1 reads as growth.
  await expect.poll(() => game<boolean>(page, 'return g.props.seatsReady'), { timeout: 120_000 }).toBe(true);
  mark('furniture');
  const heapStart = await heapWithoutPeople(page, cdp);
  mark('heap start');

  // A bot on its own socket drives the Cheetah into the café while this page watches and walks. It has two minutes: a
  // car shoved into the gap by the café (crossing traffic it rammed) takes it about 33 s of rams to wreck and get past
  // on an idle machine, and under SwiftShader on CI the 60 s it had ran out (#594's run, 2026-12-03). The test waits for
  // it only after lap 1 (about 40 s on CI), so a clean run costs no more time.
  const crash = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'perf/crash.ts', ORIGIN.replace('http', 'ws') + '/ws', '120'], { stdio: 'pipe' });
  let crashLog = '';
  crash.stdout.on('data', (d: Buffer) => { crashLog += d.toString(); });
  const crashed = new Promise<number>((resolve) => crash.on('exit', (code) => {
    if (code !== 0) console.log(`crash bot: ${crashLog.trim()}`);
    resolve(code ?? 1);
  }));
  let peakDebris = 0;
  /** Walks a fixed pattern of turns through noon and night. The first lap creates whatever GPU resources the views need; later laps must add none. */
  // Each step is one round trip into the page: under SwiftShader a frame takes seconds and every
  // evaluate waits for the frame in progress, so the debris count after each step is read in the
  // same call that starts the next one instead of a call of its own.
  // Out at noon, back at night, so every look is seen in both lights. Each change of hour re-bakes the sky's image
  // lighting, a stall of 20 to 30 s under SwiftShader: switching on every step (12 a lap) took most of the soak's time,
  // and slow runners ran past the timeout (main at 6709828).
  const lap = async (): Promise<void> => {
    for (let i = 0; i < 12; i++) {
      // Out and back: the same views and looks every lap.
      const debris = await game<number>(page, `const d = g.debris; ${i === 0 ? `g.press('KeyW', true); ` : ''}g.setYaw(${(i < 6 ? i : 11 - i) * (Math.PI / 3)}); g.setTime(${i < 6 ? 13 : 20.5}); return d`);
      peakDebris = Math.max(peakDebris, debris);
      await page.waitForTimeout(1500);
    }
    peakDebris = Math.max(peakDebris, await game<number>(page, `const d = g.debris; g.press('KeyW', false); g.setTime(12); return d`));
    await page.waitForTimeout(1000);
  };
  await lap();
  mark('lap 1');
  expect(await crashed, 'the crash bot hit the café').toBe(0);
  mark('crash bot done');
  const before = await gpuWithoutPeople(page);
  mark('gpu before');
  // Home furniture loads only round a camera at a building's door (held while counting, above): where the walk stood.
  const homesBefore = await game<string[] | null>(page, 'return g.homeModels');
  const heapBefore = await heapWithoutPeople(page, cdp);
  mark('heap before');
  await lap();
  mark('lap 2');
  await lap();
  mark('lap 3');
  const destroyed = await game<number>(page, 'return g.destroyed');
  const after = await gpuWithoutPeople(page);
  const homesAfter = await game<string[] | null>(page, 'return g.homeModels');
  const heapAfter = await heapWithoutPeople(page, cdp);
  mark('heap after');
  const sceneGained = gained(before.scene, after.scene);

  // GPU resources are created on first use, so compare the end of lap 1 with the end of lap 3.
  results.soak = {
    destroyed,
    peakDebris,
    phases,
    heapMb: { start: heapStart, before: heapBefore, after: heapAfter, growth: +(heapAfter - heapBefore).toFixed(2) },
    gpu: {
      before: { geometries: before.geometries, textures: before.textures, renderTargets: before.renderTargets, programs: before.programs, shared: before.shared },
      after: { geometries: after.geometries, textures: after.textures, renderTargets: after.renderTargets, programs: after.programs, shared: after.shared },
    },
    // Geometries and textures new in the scene since lap 1, by group: where to look when the counts grow.
    sceneGained,
    homes: { before: homesBefore, after: homesAfter },
  };
  expect(errors).toEqual([]);
  expect(destroyed, 'chunks destroyed seen by the client').toBeGreaterThan(0);
  expect(peakDebris, 'debris pieces').toBeGreaterThan(0);
  expect(heapAfter - heapBefore, 'JS heap growth (MB)').toBeLessThan(HEAP_GROWTH_MB);
  // The shared, load-once resources (each model file's geometry and textures, the accessories' cache) are bounded and go
  // on the GPU the first time something using them is drawn: which body, stool or fish the laps happened to meet first
  // moved the totals by a few with no leak (855 -> 858 on #1151's run, issue #1162). Count them apart. A leak is anything
  // made per person, car or piece of debris and never freed, which is all of the rest.
  expect(after.geometries - after.shared.geometries, 'geometries (other than shared models and accessories)').toBeLessThanOrEqual(before.geometries - before.shared.geometries);
  expect(after.textures - after.shared.textures, 'textures (other than shared models)').toBeLessThanOrEqual(before.textures - before.shared.textures);
  expect(after.renderTargets, 'render targets').toBeLessThanOrEqual(before.renderTargets);
});
