import { REVISION as THREE_REVISION } from 'three/webgpu';
import type * as THREE from 'three/webgpu';

/** Shader builds started in the background since the page loaded, and the ones still waiting or running. */
export interface DeferredBuilds {
  /** Builds queued or running. */
  readonly pending: number;
  /** Shaders rebuilt at once for meshes already on screen whose material changed (see REDRAW_BUDGET_MS). */
  readonly redraws: number;
  /** Builds finished, with their material and the main-thread milliseconds each took (the last 200, for `__game`). */
  readonly log: readonly { material: string; object: string; ms: number; at: number }[];
  /**
   * Turns the deferral on for meshes drawn as part of `scene` (it starts off, so the world's first frames build as
   * before, under the loading screen). Renders of other scenes (sky and interior light bakes, the map) build at once:
   * they render once and must come out whole.
   */
  enable(scene: THREE.Object3D): void;
  /**
   * Runs `draw` with every build at once, as before the deferral, then finishes whatever is still queued without a frame
   * budget. For tests and perf checks that count what is on the GPU: a deferred mesh isn't drawn (or counted) until its
   * build is done, so a count taken while builds wait read a late first draw as growth (the memory checks after #424).
   */
  hurry: Hurry;
  /**
   * Marks `root` so that meshes under it build at once the first time they are met, never waiting in the queue: bodies
   * the player watches (their own, other players') would otherwise vanish for seconds behind whatever else came into view.
   */
  urgent(root: THREE.Object3D): void;
  /**
   * Whether `mesh`'s geometry has really been drawn with each of its materials (by it or a clone sharing them): its shader
   * built and its GPU pipeline ready (async-pipelines.ts), not skipped. Something that stands in for a mesh being on
   * screen (the water's cut-out under a boat) waits for this, or it shows with nothing over it. True for everything when
   * the deferral is off (renderer internals changed), as drawing is then synchronous.
   */
  drawn(mesh: { geometry: object; material: object | readonly object[] }): boolean;
  /** Puts the renderer's synchronous builds back. */
  dispose(): void;
}

/** {@link DeferredBuilds.hurry}, for code that draws something once and needs it really drawn. */
export type Hurry = <T>(draw: () => Promise<T>) => Promise<T>;

/** Main-thread milliseconds a frame may spend on background shader builds before the rest waits for the next frame. */
export const BUILD_BUDGET_MS = 4;
/**
 * The share of a slow frame (its time apart from these builds) that the builds may add, past BUILD_BUDGET_MS. At 25 fps
 * and faster a tenth of the frame is under BUILD_BUDGET_MS, so a playable frame rate builds as before. A fixed 4 ms is
 * one build a frame wherever a build takes longer than that (most do on a slow device): under SwiftShader at 0.4 fps,
 * one build every 2.5 s, so a car style's twenty-odd shaders took most of a minute and the Low views perf check timed
 * out waiting for its roofs (#1129).
 */
export const BUILD_FRAME_SHARE = 0.1;
/** The most a frame spends on background builds however slow it is, so a single frame is never stretched by seconds. */
export const BUILD_BUDGET_MAX_MS = 250;
/**
 * Milliseconds of background builds a frame may run, given the milliseconds recent frames took apart from these builds:
 * BUILD_BUDGET_MS at 25 fps and faster, a tenth of the frame on a slower device, capped at BUILD_BUDGET_MAX_MS. Uses the quickest of the recent frames, so one long frame (a hitch, a tab coming back) doesn't
 * open the budget for the next.
 */
export function buildBudgetMs(recentFrameMs: readonly number[]): number {
  let quickest = Infinity;
  for (const ms of recentFrameMs) if (ms < quickest) quickest = ms;
  if (!Number.isFinite(quickest)) return BUILD_BUDGET_MS;
  return Math.min(BUILD_BUDGET_MAX_MS, Math.max(BUILD_BUDGET_MS, quickest * BUILD_FRAME_SHARE));
}
/** Frames {@link buildBudgetMs} looks back over. */
const BUDGET_FRAMES = 3;
/**
 * Main-thread milliseconds a frame may spend rebuilding, at once, the shaders of meshes already on screen whose material
 * changed (late textures, a swapped lights node). Past it, the rest wait in the queue like new meshes.
 */
export const REDRAW_BUDGET_MS = 8;

interface RenderObjectLike {
  initialCacheKey: unknown;
  material: { name?: string; type?: string; side: number };
  object: { name?: string; parent?: { name?: string } | null };
  _nodeBuilderState?: unknown;
  /** Set once the render object's vertex attributes are worked out (its first draw). */
  attributes?: unknown;
  /** The scene's lights node; its lights are only set while a render of that scene runs. */
  lightsNode?: { getLights(): unknown[]; setLights(lights: unknown[]): unknown } | null;
}

interface NodeManagerLike {
  get(renderObject: RenderObjectLike): { nodeBuilderState?: unknown };
  nodeBuilderCache: Map<unknown, unknown>;
  getForRender(renderObject: RenderObjectLike): unknown;
}

interface BindingsLike {
  deleteForRender(renderObject: RenderObjectLike): void;
  delete(renderObject: RenderObjectLike): void;
  get(renderObject: RenderObjectLike): { initialized?: boolean };
  getSharedBindGroup(bindGroup: unknown, renderContext?: unknown): unknown;
}

interface GeometriesLike {
  deleteNodeAttributes(renderObject: RenderObjectLike): void;
}

/** The renderer state a node build reads, as it was in the pass that met the mesh. */
interface PassState {
  target: unknown;
  face: number;
  mip: number;
  mrt: unknown;
  context: unknown;
  /**
   * The lights the pass drew with. three sets them on the scene's lights node only for the length of a render and puts
   * back the ones from before it after (Lighting.finishRender), which outside any render is the empty list it started
   * with: a build run between frames saw no lights and made an unlit shader, cached under the lit key, so every mesh
   * sharing it drew lit only by the sky (Turtle Rocks' ground and paths as blue-grey slate).
   */
  lights?: unknown[] | undefined;
  /** The scene's override material's per-mesh values as they were for this mesh (see OVERRIDE_KEYS), if it drew with one. */
  override?: Record<string, unknown> | undefined;
}

/**
 * What three r187's `_renderObjectDirect` caller sets on the scene's one override material (the shadow pass's) for each
 * mesh before drawing it: the mesh's own shadow colour (alpha cut-out), depth and position nodes, alpha test and so on.
 * A build run later, after other meshes have set theirs, must see this mesh's: built with another caster's values, an
 * alpha-tested card (the keys' scrub, #911) cast its whole square.
 */
const OVERRIDE_KEYS = ['colorNode', 'depthNode', 'positionNode', '_alphaTest', 'alphaMap', 'transparent', 'displacementMap', 'displacementScale', 'displacementBias'] as const;

/** RenderObjectRefreshType in three r187. */
const REFRESH_NONE = 0;
const REFRESH_SHARED = 1;
const REFRESH_FULL = 2;

/** The renderer internals the copied draw body touches. */
interface Internals {
  _currentRenderContext: unknown;
  _currentRenderBundle: unknown;
  _renderTarget: unknown;
  _activeCubeFace: number;
  _activeMipmapLevel: number;
  _mrt: unknown;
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
 * JavaScript on the main thread, 5 to 15 ms per material on an M2 Pro, and walking over the causeway onto Harbor Key
 * brought dozens at once into view: frames of 0.4 to 1.2 s. Here, a mesh in the world scene whose build isn't cached
 * yet skips drawing while it waits in a budgeted queue. Each shader builds atomically with the originating pass's
 * state installed on the real renderer. The queue yields BETWEEN shaders once the frame's budget is spent (BUILD_BUDGET_MS,
 * or a share of a slow device's frame: buildBudgetMs); an individual build can exceed that budget. GPU pipeline compilation remains asynchronous (async-pipelines.ts).
 *
 * Never give a builder a renderer clone or yield halfway through a build. Backend utilities still read their real
 * renderer, and nodes cache resources by renderer identity. The old partial view could disagree about the pass's
 * depth-texture samples and output state: crossing Lantern Bridge then left the world black or missing objects.
 * Restore all pass state in finally before yielding, including on a failed build.
 *
 * Disposing a render object normally asks for its bindings and attributes so it can free them, and asking builds the
 * shader if it never was: a mesh that unloads before its turn (or one replaced when the lights change) would build in
 * full just to be torn down. Those frees are skipped for a render object that was never built, as nothing was made.
 *
 * Full-screen passes (QuadMesh) always build at once: skipping one would blank the frame.
 *
 * A mesh already drawn whose material then changes (its maps arrived late, a lazy surface woke) gets a new shader key,
 * and skipping it would make something on screen vanish until its turn: the Harbor Key bank's plinth, the docks' decks,
 * whole estates blinked out as their textures landed. Those rebuild at once, up to REDRAW_BUDGET_MS a frame; any past
 * that (a mass change, which shouldn't happen: see light-pool.ts) queue like new meshes.
 *
 * This replaces the renderer's private `_renderObjectDirect` with a copy of its three r187 body and wraps
 * `_bindings.deleteForRender` and `_geometries.deleteNodeAttributes`. On any other three
 * revision it logs once and does nothing, so drawing stays as it was: re-check the copy after an upgrade.
 */
export function deferShaderBuilds(renderer: THREE.WebGPURenderer): DeferredBuilds {
  const r = renderer as unknown as {
    _renderObjectDirect?: DrawFn;
    _objects?: { get: (...args: unknown[]) => RenderObjectLike };
    _nodes?: NodeManagerLike;
    _bindings?: BindingsLike;
    _geometries?: GeometriesLike;
  };
  const log: { material: string; object: string; ms: number; at: number }[] = [];
  const state = { pending: 0, redraws: 0, scene: null as unknown };
  const original = r._renderObjectDirect;
  const { _objects: objects, _nodes: nodes, _bindings: bindings, _geometries: geometries } = r;
  const none: DeferredBuilds = { get pending() { return 0; }, redraws: 0, log, enable: () => {}, hurry: (draw) => draw(), urgent: () => {}, drawn: () => true, dispose: () => {} };
  if (
    THREE_REVISION !== '187' || typeof original !== 'function' || !objects || typeof objects.get !== 'function' || !nodes || typeof nodes.getForRender !== 'function' || !(nodes.nodeBuilderCache instanceof Map) || !bindings || typeof bindings.deleteForRender !== 'function' ||
    !geometries || typeof geometries.deleteNodeAttributes !== 'function'
  ) {
    console.warn('deferred shader builds: renderer internals changed, shaders build synchronously');
    return none;
  }
  const rr = renderer as unknown as Internals;
  const unbuilt = (ro: RenderObjectLike): boolean => !ro._nodeBuilderState && nodes.get(ro).nodeBuilderState === undefined;

  /** When this frame's build work started, and how long it may run; reset by the first build step after a frame boundary. */
  let sliceStart = 0;
  let sliceBudget = BUILD_BUDGET_MS;
  let frame = -1;
  let frameNo = 0;
  let raf = 0;
  /** Inside {@link DeferredBuilds.hurry}: nothing is deferred and queued builds don't wait for frames. */
  let hurried = 0;
  /** The last frames' main-thread milliseconds apart from the builds here ({@link buildBudgetMs}), and the builds' share of the frame running now. */
  const frameWork: number[] = [];
  let lastTick = -1;
  let builtThisFrame = 0;
  const tickFrames = (now: number): void => {
    frameNo++;
    if (lastTick >= 0) {
      frameWork.push(Math.max(0, now - lastTick - builtThisFrame));
      if (frameWork.length > BUDGET_FRAMES) frameWork.shift();
    }
    lastTick = now;
    builtThisFrame = 0;
    raf = requestAnimationFrame(tickFrames);
  };
  raf = requestAnimationFrame(tickFrames);
  const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const startSlice = (): void => {
    frame = frameNo;
    sliceStart = performance.now();
    sliceBudget = buildBudgetMs(frameWork);
  };
  /** Between complete shaders: carry on while the frame's budget lasts, else wait for the next frame. */
  const yieldFn = async (): Promise<void> => {
    if (hurried > 0) return;
    if (frame !== frameNo) {
      startSlice();
      return;
    }
    if (performance.now() - sliceStart < sliceBudget) return;
    await nextFrame();
    startSlice();
  };

  /** The pass each queued render object was met in; restored only during its atomic build. */
  const passes = new WeakMap<RenderObjectLike, PassState>();
  /** Render objects disposed before their build: nothing to build any more. */
  const dropped = new WeakSet<RenderObjectLike>();
  /** Render objects already checked and built: the common case skips the cache lookups. */
  const built = new WeakSet<RenderObjectLike>();
  /**
   * The materials each object has been drawn in, and in which passes (render contexts): a new shader for a triple seen
   * before is a change on screen. A mesh's first draw in another pass (the water's reflection) still queues.
   */
  const drawnIn = new WeakMap<object, WeakMap<object, WeakSet<object>>>();
  const passKey = (): object => {
    const c = rr._currentRenderContext;
    return typeof c === 'object' && c !== null ? c : drawnIn;
  };
  /** Milliseconds spent this frame rebuilding shaders of meshes already on screen, and the frame it counts for. */
  let redrawSpent = 0;
  let redrawFrame = -1;
  /** Builds a changed on-screen mesh's shader now if the frame's redraw budget allows; false to defer it. */
  const redrawNow = (object: object, material: object, ro: RenderObjectLike): boolean => {
    if (!drawnIn.get(object)?.get(material)?.has(passKey())) return false;
    if (redrawFrame !== frameNo) {
      redrawFrame = frameNo;
      redrawSpent = 0;
    }
    if (redrawSpent >= REDRAW_BUDGET_MS) return false;
    const start = performance.now();
    nodes.getForRender(ro);
    const spent = performance.now() - start;
    redrawSpent += spent;
    builtThisFrame += spent;
    state.redraws++;
    log.push({ material: ro.material.name || ro.material.type || '?', object: ro.object.name || ro.object.parent?.name || '', ms: Math.round(spent * 10) / 10, at: Math.round(performance.now()) });
    if (log.length > 200) log.shift();
    return true;
  };
  /** The materials each geometry has really been drawn with ({@link DeferredBuilds.drawn}). */
  const drew = new WeakMap<object, WeakSet<object>>();
  const queue: { ro: RenderObjectLike; side: number }[] = [];
  /** Roots whose meshes build at once ({@link DeferredBuilds.urgent}). */
  const urgentRoots = new WeakSet<object>();
  /** Only walked for an unbuilt render object, so once per new mesh and pass, not every draw. */
  const isUrgent = (o: THREE.Object3D | null): boolean => {
    for (; o; o = o.parent) if (urgentRoots.has(o)) return true;
    return false;
  };

  const deleteForRender = bindings.deleteForRender;
  // A deferred render object can be disposed before it was ever drawn: never built, or built in the background but
  // replaced before its first draw. three's dispose asks it for its bindings, which builds an unbuilt one at once and,
  // for a built one, makes fresh bind groups and destroys them, taking a use off shared groups (the camera, the sun)
  // that it never added one to, so their buffers are destroyed while other meshes still draw with them. Only a render
  // object whose bindings were created (on its first draw) has anything to destroy.
  bindings.deleteForRender = function (this: BindingsLike, ro) {
    if (this.get(ro).initialized === true) return deleteForRender.call(this, ro);
    dropped.add(ro);
    this.delete(ro);
  };
  const deleteNodeAttributes = geometries.deleteNodeAttributes;
  geometries.deleteNodeAttributes = function (this: GeometriesLike, ro) {
    if (ro.attributes != null) deleteNodeAttributes.call(this, ro);
  };

  let disposed = false;
  let running = false;
  const pump = async (): Promise<void> => {
    if (running) return;
    running = true;
    while (queue.length) {
      const { ro, side } = queue.shift()!;
      await yieldFn();
      if (disposed) break;
      if (dropped.has(ro) || !unbuilt(ro)) {
        passes.delete(ro);
        state.pending--;
        continue;
      }
      const pass = passes.get(ro)!;
      // Build one complete shader with the REAL renderer and its originating pass. No await is
      // allowed while this state is installed: backend utilities and renderer-keyed node caches
      // must see the same renderer as the builder, and no other frame may inherit this pass.
      const saved = { target: rr._renderTarget, face: rr._activeCubeFace, mip: rr._activeMipmapLevel, mrt: rr._mrt, context: rr._currentRenderContext };
      const realSide = ro.material.side;
      rr._renderTarget = pass.target;
      rr._activeCubeFace = pass.face;
      rr._activeMipmapLevel = pass.mip;
      rr._mrt = pass.mrt;
      rr._currentRenderContext = pass.context;
      ro.material.side = side;
      const mat = ro.material as unknown as Record<string, unknown>;
      const realOverride = pass.override ? Object.fromEntries(OVERRIDE_KEYS.map((k) => [k, mat[k]])) : null;
      if (pass.override) Object.assign(mat, pass.override);
      const lightsNode = ro.lightsNode;
      const realLights = lightsNode && pass.lights ? lightsNode.getLights() : null;
      if (realLights && pass.lights) lightsNode!.setLights(pass.lights);
      const start = performance.now();
      try {
        nodes.getForRender(ro);
      } catch (e) {
        console.warn('deferred shader build failed', e);
      } finally {
        rr._renderTarget = saved.target;
        rr._activeCubeFace = saved.face;
        rr._activeMipmapLevel = saved.mip;
        rr._mrt = saved.mrt;
        rr._currentRenderContext = saved.context;
        ro.material.side = realSide;
        if (realOverride) Object.assign(mat, realOverride);
        if (realLights) lightsNode!.setLights(realLights);
      }
      const spent = performance.now() - start;
      builtThisFrame += spent;
      passes.delete(ro);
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
    if (scene === state.scene && hurried === 0 && !object.isQuadMesh && !built.has(renderObject)) {
      if (unbuilt(renderObject) && !nodes.nodeBuilderCache.has(renderObject.initialCacheKey) && !isUrgent(object) && !redrawNow(object, material, renderObject)) {
        if (!passes.has(renderObject)) {
          const m = material as unknown as Record<string, unknown>;
          const override = (scene as { overrideMaterial?: unknown } | null)?.overrideMaterial === material ? Object.fromEntries(OVERRIDE_KEYS.map((k) => [k, m[k]])) : undefined;
          passes.set(renderObject, { target: rr._renderTarget, face: rr._activeCubeFace, mip: rr._activeMipmapLevel, mrt: rr._mrt, context: rr._currentRenderContext, override, lights: renderObject.lightsNode?.getLights().slice() });
          queue.push({ ro: renderObject, side: material.side });
          state.pending++;
          void pump();
        }
        return;
      }
      built.add(renderObject);
      let byMaterial = drawnIn.get(object);
      if (!byMaterial) drawnIn.set(object, (byMaterial = new WeakMap()));
      let contexts = byMaterial.get(material);
      if (!contexts) byMaterial.set(material, (contexts = new WeakSet()));
      contexts.add(passKey());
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
      const geometry = (object as unknown as THREE.Mesh).geometry as object | undefined;
      if (geometry) {
        let materials = drew.get(geometry);
        if (!materials) drew.set(geometry, (materials = new WeakSet()));
        materials.add(material);
      }
      if (refreshType !== REFRESH_NONE) rr._nodes.updateAfter(renderObject);
    } else if (rr._currentRenderBundle !== null) {
      (rr.backend.get(rr._currentRenderBundle) as { version: number }).version = -1;
    }
  };
  r._renderObjectDirect = wrapped;

  return {
    get pending() { return state.pending; },
    get redraws() { return state.redraws; },
    log,
    enable: (scene) => { state.scene = scene; },
    hurry: async (draw) => {
      hurried++;
      try {
        const out = await draw();
        // A build already waiting for its next frame finishes that wait, then runs the rest of the queue straight through.
        while (running || queue.length) await new Promise((resolve) => setTimeout(resolve, 0));
        return out;
      } finally {
        hurried--;
      }
    },
    urgent: (root) => { urgentRoots.add(root); },
    drawn: (mesh) => {
      const materials = drew.get(mesh.geometry);
      if (!materials) return false;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      return list.every((m: object) => materials.has(m));
    },
    dispose: () => {
      r._renderObjectDirect = original;
      bindings.deleteForRender = deleteForRender;
      geometries.deleteNodeAttributes = deleteNodeAttributes;
      cancelAnimationFrame(raf);
      disposed = true;
      queue.length = 0;
      state.pending = 0;
    },
  };
}
