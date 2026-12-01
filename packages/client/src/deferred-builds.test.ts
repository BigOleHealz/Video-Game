import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three/webgpu';
import { deferShaderBuilds } from './deferred-builds';

/** A stand-in for the parts of three r187's WebGPURenderer the deferral touches. */
function fakeRenderer() {
  const cache = new Map<unknown, unknown>();
  const data = new Map<unknown, { nodeBuilderState?: unknown }>();
  const renderObjects = new Map<unknown, { initialCacheKey: unknown; material: { name: string; side: number }; object: { name: string; parent: object | null } }>();
  const state = { target: null as unknown, mrt: null as unknown, context: 'frame-context' as unknown };
  /** Each build's stages; the test steps them. */
  const seen: { target: unknown; mrt: unknown; context: unknown; side: number }[] = [];
  const r = {
    _currentRenderContext: state.context,
    _currentRenderBundle: null,
    info: {},
    backend: { get: () => ({}), draw: vi.fn() },
    _renderObjectDirect: () => {},
    _objects: {
      get: (object: { name: string; parent: object | null }, material: { name: string; side: number }) => {
        let ro = renderObjects.get(object);
        if (!ro) {
          ro = { initialCacheKey: material.name, material, object };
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
      getForRenderAsync: async (ro: { initialCacheKey: unknown; material: { side: number } }, yieldFn: () => Promise<void>) => {
        for (let stage = 0; stage < 3; stage++) {
          seen.push({ target: r.getRenderTarget(), mrt: r.getMRT(), context: r._currentRenderContext, side: ro.material.side });
          await yieldFn();
        }
        const built = { ok: true };
        cache.set(ro.initialCacheKey, built);
        r._nodes.get(ro).nodeBuilderState = built;
        return built;
      },
      needsRefresh: () => 0,
      updateBefore: () => {},
      updateForRender: () => {},
      updateAfter: () => {},
    },
    _geometries: { updateForRender: () => {} },
    _bindings: { updateForRender: () => {}, updateSharedForRender: () => {} },
    _pipelines: { updateForRender: () => {}, isReady: () => true },
    getRenderTarget: () => state.target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getMRT: () => state.mrt,
    setRenderTarget: (t: unknown) => { state.target = t; },
    setMRT: (m: unknown) => { state.mrt = m; },
  };
  return { r, state, seen, renderer: r as unknown as THREE.WebGPURenderer };
}

const SCENE = { isScene: true };
const mesh = (name: string) => ({ name, parent: {}, geometry: { drawRange: {} } });
const draw = (r: ReturnType<typeof fakeRenderer>['r'], object: ReturnType<typeof mesh>, material: { name: string; side: number }) =>
  (r._renderObjectDirect as unknown as (...a: unknown[]) => void)(object, material, SCENE, {}, {}, null, null, 'default');
/** Lets queued builds run: three frames per stage is plenty. */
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

  it('draws at once a mesh whose shader another mesh already built', async () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    const mat = { name: 'stucco', side: 0 };
    draw(r, mesh('a'), mat);
    await frames(20);
    draw(r, mesh('b'), mat);
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(0);
    builds.dispose();
  });

  it('builds with the render target, MRT, context and side of the pass that met the mesh, and puts the real ones back between slices', async () => {
    const { r, state, seen, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    state.target = 'scene-pass-target';
    state.mrt = 'scene-pass-mrt';
    r._currentRenderContext = 'scene-pass-context';
    const mat = { name: 'glass', side: 1 };
    draw(r, mesh('a'), mat);
    // The pass ends and the frame goes on with other state before the build gets its turn.
    state.target = null;
    state.mrt = null;
    r._currentRenderContext = 'frame-context';
    mat.side = 2;
    await frames(20);
    expect(seen).toHaveLength(3);
    for (const s of seen) expect(s).toEqual({ target: 'scene-pass-target', mrt: 'scene-pass-mrt', context: 'scene-pass-context', side: 1 });
    expect(state.target).toBeNull();
    expect(state.mrt).toBeNull();
    expect(r._currentRenderContext).toBe('frame-context');
    expect(mat.side).toBe(2);
    builds.dispose();
  });

  it('builds at once a mesh drawn in another scene (a light bake)', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    (r._renderObjectDirect as unknown as (...a: unknown[]) => void)(mesh('sky'), { name: 'sky', side: 0 }, { isScene: true }, {}, {}, null, null, 'default');
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    expect(builds.pending).toBe(0);
    builds.dispose();
  });

  it('never defers a full-screen pass', () => {
    const { r, renderer } = fakeRenderer();
    const builds = deferShaderBuilds(renderer);
    builds.enable(SCENE as never);
    draw(r, Object.assign(mesh('quad'), { isQuadMesh: true }), { name: 'output', side: 0 });
    expect(r.backend.draw).toHaveBeenCalledTimes(1);
    builds.dispose();
  });
});
