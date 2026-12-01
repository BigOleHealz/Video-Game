import { REVISION as THREE_REVISION } from 'three/webgpu';
import type * as THREE from 'three/webgpu';

/** Shader builds started in the background since the page loaded, and the ones still waiting or running. */
export interface DeferredBuilds {
  /** Builds queued or running. */
  readonly pending: number;
  /** Builds finished, with their material and the main-thread milliseconds each took (the last 200, for `__game`). */
  readonly log: readonly { material: string; object: string; ms: number; at: number }[];
  /**
   * Turns the deferral on for meshes drawn as part of `scene` (it starts off, so the world's first frames build as
   * before, under the loading screen). Renders of other scenes (sky and interior light bakes, the map) build at once:
   * they render once and must come out whole.
   */
  enable(scene: THREE.Object3D): void;
  /** Puts the renderer's synchronous builds back. */
  dispose(): void;
}

/** Main-thread milliseconds a frame may spend on background shader builds before the rest waits for the next frame. */
export const BUILD_BUDGET_MS = 4;

interface RenderObjectLike {
  initialCacheKey: unknown;
  material: { name?: string; type?: string; side: number };
  object: { name?: string; parent?: { name?: string } | null };
}

interface NodeManagerLike {
  get(renderObject: RenderObjectLike): { nodeBuilderState?: unknown };
  nodeBuilderCache: Map<unknown, unknown>;
  getForRenderAsync(renderObject: RenderObjectLike, yieldFn?: () => Promise<void>): Promise<unknown>;
}

interface PassState {
  target: THREE.RenderTarget | null;
  face: number;
  mip: number;
  mrt: THREE.MRTNode | null;
  context: unknown;
}

interface Queued {
  ro: RenderObjectLike;
  pass: PassState;
  side: number;
}

/** RenderObjectRefreshType in three r187. */
const REFRESH_NONE = 0;
const REFRESH_SHARED = 1;
const REFRESH_FULL = 2;

/** The renderer internals the copied draw body touches. */
interface Internals {
  _currentRenderContext: unknown;
  _currentRenderBundle: unknown;
  backend: { get(o: unknown): unknown; draw(ro: unknown, info: unknown): void };
  info: unknown;
  _nodes: { needsRefresh(ro: unknown): number; updateBefore(ro: unknown): void; updateForRender(ro: unknown): void; updateAfter(ro: unknown): void };
  _geometries: { updateForRender(ro: unknown): void };
  _bindings: { updateForRender(ro: unknown): void; updateSharedForRender(ro: unknown): void };
  _pipelines: { updateForRender(ro: unknown): void; isReady(ro: unknown): boolean };
}

type DrawFn = (object: THREE.Object3D & { isQuadMesh?: boolean }, material: THREE.Material, ...rest: unknown[]) => void;

/**
 * Builds the shaders of meshes seen for the first time in the background, a few milliseconds a frame, instead of all
 * in the frame that first draws them.
 *
 * three's WebGPU renderer turns a material's node graph into WGSL (NodeBuilder setup, analyze, generate) synchronously
 * the first time it draws a mesh whose material, geometry layout, lights and pass make a new combination. That is plain
 * JavaScript on the main thread, 20 to 150 ms per material, and walking over the causeway onto Harbor Key brought ~10 at
 * once into view: frames of 0.3 to 1 s on an M2 Pro. Here, a mesh whose build isn't cached yet skips drawing while its
 * build runs through the renderer's own async path (`getForRenderAsync`, the one `compileAsync` uses), which yields
 * between its stages; this queue runs one build at a time and stops for the next frame once {@link BUILD_BUDGET_MS} is
 * spent. The mesh appears a few frames later, out at the edge of the view where new things come in.
 *
 * Full-screen passes (QuadMesh) always build at once: skipping one would blank the frame.
 *
 * This replaces the renderer's private `_renderObjectDirect` with a copy of its three r187 body. On any other three
 * revision it logs once and does nothing, so drawing stays as it was: re-check the copy after an upgrade.
 */
export function deferShaderBuilds(renderer: THREE.WebGPURenderer): DeferredBuilds {
  const r = renderer as unknown as {
    _renderObjectDirect?: DrawFn;
    _objects?: { get: (...args: unknown[]) => RenderObjectLike };
    _nodes?: NodeManagerLike;
  };
  const log: { material: string; object: string; ms: number; at: number }[] = [];
  const state = { pending: 0, scene: null as unknown };
  const original = r._renderObjectDirect;
  const objects = r._objects;
  const nodes = r._nodes;
  const none: DeferredBuilds = { get pending() { return 0; }, log, enable: () => {}, dispose: () => {} };
  if (THREE_REVISION !== '187' || typeof original !== 'function' || !objects || typeof objects.get !== 'function' || !nodes || typeof nodes.getForRenderAsync !== 'function' || !(nodes.nodeBuilderCache instanceof Map)) {
    console.warn('deferred shader builds: renderer internals changed, shaders build synchronously');
    return none;
  }

  const rr = renderer as unknown as Internals;
  const rs = renderer;
  /** When this frame's build work started; reset by the first build step after a frame boundary. */
  let sliceStart = 0;
  let frame = -1;
  let frameNo = 0;
  let raf = 0;
  const tickFrames = (): void => {
    frameNo++;
    raf = requestAnimationFrame(tickFrames);
  };
  raf = requestAnimationFrame(tickFrames);
  const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  /** Between a build's stages: carry on while the frame's budget lasts, else wait for the next frame. */
  const yieldFn = async (): Promise<void> => {
    if (frame !== frameNo) {
      frame = frameNo;
      sliceStart = performance.now();
      return;
    }
    if (performance.now() - sliceStart < BUILD_BUDGET_MS) return;
    await nextFrame();
    frame = frameNo;
    sliceStart = performance.now();
  };

  /** Render objects with a build queued or running. */
  const queued = new WeakSet<RenderObjectLike>();
  /** Render objects already checked and built: the common case skips the cache lookups. */
  const built = new WeakSet<RenderObjectLike>();
  const queue: Queued[] = [];
  /**
   * The renderer state a node build reads (render target and its MRT outputs, the render context's shared bind groups
   * and depth texture, the side of a double-sided pass), as it was when the mesh was met. A build that runs later, between
   * frames, applies it for each of its slices and puts the real state back after, as three's compileAsync does.
   */
  const capture = (): PassState => ({
    target: rs.getRenderTarget(),
    face: rs.getActiveCubeFace(),
    mip: rs.getActiveMipmapLevel(),
    mrt: rs.getMRT(),
    context: rr._currentRenderContext,
  });
  const apply = (pass: PassState, side: number, ro: RenderObjectLike): PassState & { side: number } => {
    const was = { ...capture(), side: ro.material.side };
    rs.setRenderTarget(pass.target, pass.face, pass.mip);
    rs.setMRT(pass.mrt);
    rr._currentRenderContext = pass.context;
    ro.material.side = side;
    return was;
  };
  let running = false;
  const pump = async (): Promise<void> => {
    if (running) return;
    running = true;
    while (queue.length) {
      const { ro, pass, side } = queue.shift()!;
      if (!ro.object.parent) {
        // Removed from the scene before its turn (a cell unloaded): nothing to build.
        queued.delete(ro);
        state.pending--;
        continue;
      }
      let spent = 0;
      let t = 0;
      let real: (PassState & { side: number }) | null = null;
      const begin = (): void => {
        real = apply(pass, side, ro);
        t = performance.now();
      };
      const end = (): void => {
        spent += performance.now() - t;
        if (real) apply(real, real.side, ro);
        real = null;
      };
      // Between slices the real frame runs with the real state; only the main-thread time of the slices is logged.
      const between = async (): Promise<void> => {
        end();
        await yieldFn();
        begin();
      };
      await yieldFn();
      begin();
      try {
        await nodes.getForRenderAsync(ro, between);
      } catch (e) {
        console.warn('deferred shader build failed', e);
      }
      end();
      queued.delete(ro);
      state.pending--;
      log.push({ material: ro.material.name || ro.material.type || '?', object: ro.object.name || ro.object.parent?.name || '', ms: Math.round(spent * 10) / 10, at: Math.round(performance.now()) });
      if (log.length > 200) log.shift();
    }
    running = false;
  };

  /**
   * The body of three r187's `Renderer._renderObjectDirect`, with the check between getting the render object and
   * refreshing it (which is where the synchronous build happens). Calling the original instead would look the render
   * object up twice for every draw.
   */
  const wrapped: DrawFn = function (object, material, scene, camera, lightsNode, group, clippingContext, passId) {
    const renderObject = objects.get(object, material, scene, camera, lightsNode, rr._currentRenderContext, clippingContext, passId) as RenderObjectLike & Record<string, unknown>;
    if (scene === state.scene && !object.isQuadMesh && !built.has(renderObject)) {
      if (nodes.get(renderObject).nodeBuilderState === undefined && !nodes.nodeBuilderCache.has(renderObject.initialCacheKey)) {
        if (!queued.has(renderObject)) {
          queued.add(renderObject);
          queue.push({ ro: renderObject, pass: capture(), side: material.side });
          state.pending++;
          void pump();
        }
        return;
      }
      built.add(renderObject);
    }
    renderObject.drawRange = (object as unknown as THREE.Mesh).geometry.drawRange;
    renderObject.group = group;
    if (rr._currentRenderBundle !== null) {
      const renderBundleData = rr.backend.get(rr._currentRenderBundle) as { renderObjects: unknown[] };
      renderBundleData.renderObjects.push(renderObject);
      renderObject.bundle = (rr._currentRenderBundle as { bundleGroup: unknown }).bundleGroup;
    }
    const refreshType = rr._nodes.needsRefresh(renderObject);
    if (refreshType === REFRESH_FULL) {
      rr._nodes.updateBefore(renderObject);
      rr._geometries.updateForRender(renderObject);
      rr._nodes.updateForRender(renderObject);
      rr._bindings.updateForRender(renderObject);
    } else if (refreshType === REFRESH_SHARED) {
      rr._nodes.updateBefore(renderObject);
      rr._nodes.updateForRender(renderObject);
      rr._bindings.updateSharedForRender(renderObject);
    }
    rr._pipelines.updateForRender(renderObject);
    if (rr._pipelines.isReady(renderObject)) {
      rr.backend.draw(renderObject, rr.info);
      if (refreshType !== REFRESH_NONE) rr._nodes.updateAfter(renderObject);
    } else if (rr._currentRenderBundle !== null) {
      (rr.backend.get(rr._currentRenderBundle) as { version: number }).version = -1;
    }
  };
  r._renderObjectDirect = wrapped;

  return {
    get pending() { return state.pending; },
    log,
    enable: (scene) => { state.scene = scene; },
    dispose: () => {
      r._renderObjectDirect = original;
      cancelAnimationFrame(raf);
      queue.length = 0;
    },
  };
}
