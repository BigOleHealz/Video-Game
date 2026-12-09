import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three/webgpu';
import { BUILD_BUDGET_MAX_MS, BUILD_BUDGET_MS, buildBudgetMs, deferShaderBuilds } from './deferred-builds';

type Lights = { list: unknown[]; getLights(): unknown[]; setLights(l: unknown[]): unknown };
type RO = { lightsNode?: Lights; initialCacheKey: unknown; material: { name: string; side: number }; object: { name: string; parent: object | null }; _nodeBuilderState?: unknown; attributes?: unknown };
type View = { _renderTarget: unknown; _mrt: unknown; _currentRenderContext: unknown; _bindings: { getSharedBindGroup(g: unknown): unknown } };

/** A stand-in for the parts of three r187's WebGPURenderer the deferral touches. */
function fakeRenderer() {
  const cache = new Map<unknown, unknown>();
  const data = new Map<unknown, { nodeBuilderState?: unknown }>();
  const renderObjects = new Map<unknown, RO>();
  /** What each node builder saw of the renderer, and of the material's side, at each stage. */
  const seen: { target: unknown; mrt: unknown; context: unknown; shared: unknown; side: number; lights: unknown }[] = [];
  const syncBuilds: RO[] = [];
  const bindingData = new Map<unknown, { initialized?: boolean }>();
  /** Bind groups each render object destroyed on dispose (the shared ones lose a use each time). */
  const destroyed: RO[] = [];
  const bindings = {
    deleteForRender: vi.fn(function (this: typeof bindings, ro: RO) { r._nodes.getForRender(ro); destroyed.push(ro); this.delete(ro); }),
    delete: vi.fn((ro: RO) => { bindingData.delete(ro); }),
    get: (ro: RO) => {
      let d = bindingData.get(ro);
      if (!d) bindingData.set(ro, (d = {}));
      return d;
    },
    getSharedBindGroup: (_g: unknown, ctx: unknown = null) => ctx ?? r._currentRenderContext,
    /** A draw creates the render object's bindings and works out its attributes. */
    updateForRender: (ro: RO) => { bindings.get(ro).initialized = true; ro.attributes = []; },
    updateSharedForRender: (ro: RO) => { bindings.get(ro).initialized = true; ro.attributes = []; },
  };
  const r = {
    _currentRenderContext: 'frame-context' as unknown,
    _currentRenderBundle: null,
    _renderTarget: null as unknown,
    _mrt: null as unknown,
    _activeCubeFace: 0,
    _activeMipmapLevel: 0,
    info: {},
    backend: { get: () => ({}), draw: vi.fn() },
    _renderObjectDirect: () => {},
    _objects: {
      get: (object: { name: string; parent: object | null }, material: { name: string; side: number }, _scene?: unknown, _camera?: unknown, lightsNode?: unknown) => {
        let ro = renderObjects.get(object);
        if (!ro) {
          ro = { initialCacheKey: material.name, material, object };
          if (lightsNode && typeof (lightsNode as Lights).getLights === 'function') ro.lightsNode = lightsNode as Lights;
          renderObjects.set(object, ro);
        }
        return ro;
      },
    },
    _nodes: {
      nodeBuilderCache: cache,
      get: (ro: unknown) => {
        let d = data.get(ro);
        if (!d) data.set(ro, (d = {}));
        return d;
      },
      _createNodeBuilder: (...args: [RO, unknown]) => { void args; return { renderer: r as unknown }; },
      /** Mirrors the renderer's synchronous build and renderer-keyed cache access. */
      getForRender: (ro: RO) => {
        const d = r._nodes.get(ro);
        if (d.nodeBuilderState) return d.nodeBuilderState;
        const cached = cache.get(ro.initialCacheKey);
        if (cached) return (d.nodeBuilderState = cached);
        syncBuilds.push(ro);
        const builder = r._nodes._createNodeBuilder(ro, ro.material);
        const view = builder.renderer as View;
        // Backend helpers and resource caches must agree with the node builder's renderer.
        expect(view).toBe(r);
        seen.push({ target: view._renderTarget, mrt: view._mrt, context: view._currentRenderContext, shared: view._bindings.getSharedBindGroup({}), side: ro.material.side, lights: ro.lightsNode?.getLights().slice() });
        const state = { ok: true };
        cache.set(ro.initialCacheKey, state);
        d.nodeBuilderState = state;
        return state;
      },
      /** Full on a render object's first draw, as in three. */
      needsRefresh: (ro: RO) => (bindings.get(ro).initialized ? 0 : 2),
      updateBefore: () => {},
      updateForRender: () => {},
      updateAfter: () => {},
    },
    _geometries: { updateForRender: () => {}, deleteNodeAttributes: vi.fn() },
    _bindings: bindings,
    _pipelines: { updateForRender: () => {}, isReady: () => true },
  };
  /** Drops an object's render object, as three does when its material's shader key changes. */
  const rekey = (object: object) => renderObjects.delete(object);
  return { r, seen, syncBuilds, destroyed, rekey, renderer: r as unknown as THREE.WebGPURenderer };
}

const SCENE = { isScene: true };
const mesh = (name: string) => ({ name, parent: {}, geometry: { drawRange: {} } });
const draw = (r: ReturnType<typeof fakeRenderer>['r'], object: object, material: { name: string; side: number }, scene: object = SCENE, lightsNode: object = {}) =>
  (r._renderObjectDirect as unknown as (...a: unknown[]) => void)(object, material, scene, {}, lightsNode, null, null, 'default');
/** A scene's lights node: three fills it only during a render of the scene and puts the old list back after. */
const lightsNode = (): Lights => ({ list: [], getLights() { return this.list; }, setLights(l) { this.list = l; return this; } });
/** Lets queued builds run, a frame at a time. */
const frames = async (n: number) => { for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(16); };

describe('deferShaderBuilds', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draws as before until enabled', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    draw(r, mesh('a'), { name: 'stucco', side: 0 });
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(0);
    builds.dispose();
  });

  it('skips a mesh whose shader is not built, builds it in the background, then draws it', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const m = mesh('a');
    const mat = { name: 'stucco', side: 0 };
    draw(r, m, mat);
    draw(r, m, mat);
    expect(r.backend.draw).not.toHaveBeenCalled();
    expect(builds.pending).toBe(1);
    await frames(20);
    expect(builds.pending).toBe(0);
    expect(builds.log.map((l) => l.material)).toEqual(['stucco']);
    draw(r, m, mat);
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    builds.dispose();
  });

  it('tells whether a mesh has really been drawn, by its geometry and material, clones included', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const mat = { name: 'hull', side: 0 };
    const m = mesh('boat');
    const clone = { ...mesh('boat clone'), geometry: m.geometry };
    expect(builds.drawn({ geometry: m.geometry, material: mat })).toBe(false);
    draw(r, m, mat);
    // Skipped while its shader waits in the queue.
    expect(builds.drawn({ geometry: m.geometry, material: mat })).toBe(false);
    await frames(20);
    draw(r, m, mat);
    expect(builds.drawn({ geometry: m.geometry, material: mat })).toBe(true);
    expect(builds.drawn({ geometry: clone.geometry, material: mat })).toBe(true);
    expect(builds.drawn({ geometry: m.geometry, material: [mat, { name: 'glass', side: 0 }] })).toBe(false);
    // Nor while its GPU pipeline compiles.
    const late = mesh('late');
    r._pipelines.isReady = () => false;
    draw(r, late, mat);
    expect(builds.drawn({ geometry: late.geometry, material: mat })).toBe(false);
    builds.dispose();
  });

  it('builds and draws at once a mesh under an urgent root (a player\'s body), however deep, while others still wait', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const avatar = { name: 'player', parent: SCENE };
    builds.urgent(avatar as never);
    const body = { name: 'body', parent: { name: 'model', parent: avatar }, geometry: { drawRange: {} } };
    draw(r, mesh('street'), { name: 'stucco', side: 0 });
    draw(r, body, { name: 'skin', side: 0 });
    // The body drew this frame (its shader built in the draw, as three does); the street waits in the queue.
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(r.backend.draw.mock.calls[0]![0]).toMatchObject({ object: body });
    expect(builds.pending).toBe(1);
    builds.dispose();
  });

  it('draws at once a mesh whose shader another mesh already built', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const mat = { name: 'stucco', side: 0 };
    draw(r, mesh('a'), mat);
    await frames(20);
    draw(r, mesh('b'), mat);
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    builds.dispose();
  });

  it("builds with the real renderer's originating pass and restores live state before yielding", async () => {
    const { r, seen, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    r._renderTarget = 'scene-pass-target';
    r._mrt = 'scene-pass-mrt';
    r._currentRenderContext = 'scene-pass-context';
    const mat = { name: 'glass', side: 1 };
    draw(r, mesh('a'), mat);
    // The pass ends and the frame goes on with other state before the build gets its turn.
    r._renderTarget = null;
    r._mrt = null;
    r._currentRenderContext = 'frame-context';
    mat.side = 2;
    await frames(20);
    expect(seen).toHaveLength(1);
    for (const s of seen) expect(s).toEqual({ target: 'scene-pass-target', mrt: 'scene-pass-mrt', context: 'scene-pass-context', shared: 'scene-pass-context', side: 1 });
    expect(r._renderTarget).toBeNull();
    expect(r._mrt).toBeNull();
    expect(r._currentRenderContext).toBe('frame-context');
    expect(mat.side).toBe(2);
    builds.dispose();
  });

  it('disposing a render object that never built frees it without building it, and drops its queued build', async () => {
    const { r, syncBuilds, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const m = mesh('a');
    draw(r, m, { name: 'stucco', side: 0 });
    const ro = r._objects.get(m, { name: 'stucco', side: 0 });
    r._bindings.deleteForRender(ro);
    r._geometries.deleteNodeAttributes(ro);
    expect(syncBuilds).toHaveLength(0);
    expect(r._bindings.delete).toHaveBeenCalledWith(ro);
    await frames(20);
    expect(builds.pending).toBe(0);
    expect(builds.log).toHaveLength(0);
    builds.dispose();
  });

  it('disposing a render object built in the background but never drawn leaves the shared bind groups alone', async () => {
    const { r, destroyed, syncBuilds, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const m = mesh('a');
    const mat = { name: 'stucco', side: 0 };
    draw(r, m, mat);
    await frames(20);
    expect(builds.log).toHaveLength(1);
    // The lights change before its first draw, so three replaces the render object and disposes the old one.
    const ro = r._objects.get(m, mat);
    r._bindings.deleteForRender(ro);
    r._geometries.deleteNodeAttributes(ro);
    expect(destroyed).toHaveLength(0);
    expect(syncBuilds).toHaveLength(1);
    expect(r._bindings.delete).toHaveBeenCalledWith(ro);
    builds.dispose();
  });

  it('disposing a render object that has drawn destroys its bindings as three does', async () => {
    const { r, destroyed, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const m = mesh('a');
    const mat = { name: 'stucco', side: 0 };
    draw(r, m, mat);
    await frames(20);
    draw(r, m, mat);
    const ro = r._objects.get(m, mat);
    r._bindings.deleteForRender(ro);
    expect(destroyed).toEqual([ro]);
    builds.dispose();
  });

  it('builds at once a mesh drawn in another scene (a light bake)', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    draw(r, mesh('sky'), { name: 'sky', side: 0 }, { isScene: true });
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(0);
    builds.dispose();
  });


  it('restores the real renderer and material even when a queued shader fails', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    r._nodes.getForRender = () => { throw new Error('bad shader'); };
    r._renderTarget = 'scene-target';
    r._currentRenderContext = 'scene-context';
    const mat = { name: 'bad', side: 1 };
    draw(r, mesh('a'), mat);
    r._renderTarget = 'live-target';
    r._currentRenderContext = 'live-context';
    mat.side = 2;
    await frames(20);
    expect(r._renderTarget).toBe('live-target');
    expect(r._currentRenderContext).toBe('live-context');
    expect(mat.side).toBe(2);
    expect(builds.pending).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    builds.dispose();
  });

  it('builds a mesh with the lights its pass drew with, not the empty list three leaves on the lights node between renders', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    // three's lights node holds the scene's lights only during a render (Lighting.beginRender / finishRender).
    let lights: unknown[] = [];
    const lightsNode = { getLights: () => lights, setLights: (l: unknown[]) => { lights = l; return lightsNode; } };
    const get = r._objects.get;
    r._objects.get = (object, material) => Object.assign(get(object, material), { lightsNode });
    let saw: unknown[] | null = null;
    const build = r._nodes.getForRender;
    r._nodes.getForRender = (ro: RO) => {
      saw ??= [...lights];
      return build(ro);
    };
    const inRender = ['sun', 'sky'];
    lights = inRender;
    draw(r, mesh('ground'), { name: 'ironshore', side: 0 });
    lights = [];
    await frames(20);
    expect(saw).toEqual(['sun', 'sky']);
    expect(lights).toEqual([]);
    builds.dispose();
  });

  it("builds a mesh met in an override pass (the sun's shadows) with that mesh's own override values (#911)", async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    // The shadow pass: one override material on the scene, its colour node (the caster's alpha cut-out) and alpha test
    // set for each mesh in turn before it draws.
    const shadow = { name: 'shadow', side: 0, colorNode: null as unknown, _alphaTest: 0 };
    const scene = { isScene: true, overrideMaterial: shadow };
    builds.enable(scene as never);
    const get = r._objects.get;
    r._objects.get = (object, material) => {
      const ro = get(object, material);
      ro.initialCacheKey = `${material.name}:${object.name}`;
      return ro;
    };
    const saw: Record<string, unknown[]> = {};
    const build = r._nodes.getForRender;
    r._nodes.getForRender = (ro: RO) => {
      const m = ro.material as unknown as typeof shadow;
      saw[ro.object.name] ??= [m.colorNode, m._alphaTest];
      return build(ro);
    };
    shadow.colorNode = 'scrub-leaves';
    shadow._alphaTest = 0.5;
    draw(r, mesh('scrub'), shadow, scene);
    shadow.colorNode = null;
    shadow._alphaTest = 0;
    draw(r, mesh('wall'), shadow, scene);
    expect(builds.pending).toBe(2);
    await frames(20);
    expect(saw).toEqual({ scrub: ['scrub-leaves', 0.5], wall: [null, 0] });
    // The override's live values are put back after each build.
    expect(shadow.colorNode).toBe(null);
    expect(shadow._alphaTest).toBe(0);
    builds.dispose();
  });

  it('does not finish queued work after the renderer has been disposed', async () => {
    const { r, syncBuilds, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    draw(r, mesh('a'), { name: 'pending', side: 0 });
    builds.dispose();
    await frames(20);
    expect(syncBuilds).toHaveLength(0);
    expect(builds.pending).toBe(0);
  });

  it('never defers a full-screen pass', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    draw(r, Object.assign(mesh('quad'), { isQuadMesh: true }), { name: 'output', side: 0 });
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    builds.dispose();
  });

  it('hurry draws every mesh at once and finishes the queue, then deferral resumes', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    draw(r, mesh('queued'), { name: 'stucco', side: 0 });
    expect(builds.pending).toBe(1);
    const done = builds.hurry(async () => { draw(r, mesh('b'), { name: 'marble', side: 0 }); });
    // Less than a frame: nothing waits for one.
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(0);
    draw(r, mesh('c'), { name: 'glass', side: 0 });
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(1);
    builds.dispose();
  });

  it("rebuilds a mesh already on screen at once when its material changes, so it never blinks out", async () => {
    const { r, rekey, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const plinth = mesh('plinth');
    const granite = { name: 'granite-plain', side: 0 };
    draw(r, plinth, granite);
    await frames(3);
    draw(r, plinth, granite);
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    // Its maps land: same material, new shader key.
    granite.name = 'granite-textured';
    rekey(plinth);
    draw(r, plinth, granite);
    expect(r.backend.draw).toHaveBeenCalledTimes(2);
    expect(builds.pending).toBe(0);
    expect(builds.redraws).toBe(1);
    // A mesh never drawn still waits its turn.
    draw(r, mesh('new'), { name: 'fresh', side: 0 });
    expect(r.backend.draw).toHaveBeenCalledTimes(2);
    expect(builds.pending).toBe(1);
    builds.dispose();
  });
  it('builds a deferred shader with the lights of the pass that met it, not the empty list between renders', async () => {
    const { r, seen, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const node = lightsNode();
    const sun = { id: 1 };
    const torch = { id: 2 };
    // beginRender: the render sets the scene's lights; finishRender puts back what was there (nothing).
    node.setLights([sun, torch]);
    draw(r, mesh('stalactite'), { name: 'formation', side: 0 }, SCENE, node);
    node.setLights([]);
    expect(builds.pending).toBe(1);
    await frames(2);
    expect(builds.pending).toBe(0);
    expect(seen.at(-1)?.lights).toEqual([sun, torch]);
    // And the node is left as the renderer had it.
    expect(node.getLights()).toEqual([]);
    builds.dispose();
  });

  it('builds as large a share of a slow frame as of a fast one, not one shader a frame (#1129)', async () => {
    // A frame's own time (apart from these builds) sets the budget: 4 ms at a playable frame rate, a tenth of the frame on
    // a slower device. Under SwiftShader at 0.4 fps, a fixed 4 ms built one shader every 2.5 s.
    const builtPerFrame = async (frameMs: number): Promise<number[]> => {
      // Frames come every 16 ms of fake time; each one stands for `frameMs` of the device's clock, plus the builds' own time.
      let built = 0;
      const start = Date.now();
      const now = (): number => Math.round((Date.now() - start) / 16) * frameMs + built;
      vi.spyOn(performance, 'now').mockImplementation(now);
      const { r, renderer } = fakeRenderer();
      const build = r._nodes.getForRender;
      // Each build takes 30 ms of the main thread, as a car part's did under SwiftShader.
      r._nodes.getForRender = (ro: Parameters<typeof build>[0]) => { built += 30; return build(ro); };
      const builds = deferShaderBuilds(renderer);
      builds.enable(SCENE as never);
      // A few frames first, so the budget has frames to go on.
      await frames(4);
      for (let i = 0; i < 80; i++) draw(r, mesh(`m${i}`), { name: `mat${i}`, side: 0 });
      await frames(1);
      const counts: number[] = [];
      for (let i = 0; i < 3; i++) {
        const before = builds.log.length;
        await frames(1);
        counts.push(builds.log.length - before);
      }
      builds.dispose();
      vi.restoreAllMocks();
      return counts;
    };
    // 60 fps: one 30 ms build a frame, as before.
    expect(await builtPerFrame(1000 / 60)).toEqual([1, 1, 1]);
    // 30 fps (a phone): still one.
    expect(await builtPerFrame(1000 / 30)).toEqual([1, 1, 1]);
    // 0.4 fps: a tenth of the frame's own 2.5 s, capped, is several builds a frame.
    const slow = await builtPerFrame(2500);
    expect(Math.min(...slow)).toBeGreaterThanOrEqual(Math.floor(BUILD_BUDGET_MAX_MS / 30));
    expect(Math.max(...slow)).toBeLessThanOrEqual(Math.ceil(BUILD_BUDGET_MAX_MS / 30) + 1);
  });
});

describe('buildBudgetMs', () => {
  it('is BUILD_BUDGET_MS at 25 fps and faster, and before any frame', () => {
    expect(buildBudgetMs([])).toBe(BUILD_BUDGET_MS);
    expect(buildBudgetMs([16.7, 16.6, 16.7])).toBe(BUILD_BUDGET_MS);
    expect(buildBudgetMs([33.3, 33.4, 33.3])).toBe(BUILD_BUDGET_MS);
    expect(buildBudgetMs([40, 40, 40])).toBe(BUILD_BUDGET_MS);
  });

  it("is a tenth of a slower frame's own time, capped", () => {
    expect(buildBudgetMs([100, 100, 100])).toBe(10);
    expect(buildBudgetMs([1500, 1600, 1400])).toBe(140);
    expect(buildBudgetMs([3000, 3100, 2900])).toBe(BUILD_BUDGET_MAX_MS);
  });

  it('goes by the quickest recent frame, so one long frame does not open the budget', () => {
    expect(buildBudgetMs([16, 3000, 17])).toBe(BUILD_BUDGET_MS);
    expect(buildBudgetMs([500, 3000, 600])).toBe(50);
  });
});
