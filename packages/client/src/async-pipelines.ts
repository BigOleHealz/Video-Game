import type * as THREE from 'three/webgpu';

/** Render pipelines being compiled in the background (see {@link compilePipelinesInBackground}). */
export interface BackgroundPipelines {
  /** Still compiling. */
  readonly pending: number;
  /** Started since the last {@link reset}. */
  readonly started: number;
  /** Starts counting `started` afresh. */
  reset(): void;
  /** Draw the spawn and report whether the renderer submitted every pipeline this draw needed. */
  drawReady(draw: () => void): boolean;
  /**
   * WebGL only, under the loading screen: links are still running, so a frame drawn now would draw only part of the
   * view, and under SwiftShader a draw of the spawn takes seconds. Skip drawing until it is false.
   */
  readonly linking: boolean;
  /** The loading screen is gone: on WebGL, new pipelines compile synchronously again (deferred-builds.ts). */
  loaded(): void;
  /** Puts the renderer's synchronous compiles back. */
  dispose(): void;
}

/**
 * Makes every render pipeline the renderer creates while drawing compile in the background.
 *
 * Out of the box, the first time a frame draws a mesh with a new shader (a car model that just loaded, a light that came
 * on, a room you walked into), the WebGPU backend creates its pipeline synchronously. Chrome's GPU process then compiles
 * the Metal/D3D shader before it can present another frame: on a Mac that measured 1 to 20 s with the page otherwise
 * idle (no requestAnimationFrame at all while snapshots kept arriving). With a compilation list passed in, the same call
 * uses `createRenderPipelineAsync` instead, and the renderer already skips drawing a mesh whose pipeline isn't ready
 * (Renderer._renderObjectDirect checks Pipelines.isReady), so a new mesh appears a few frames later instead of the whole
 * game freezing. `Renderer.compileAsync` passes its own list and is unaffected.
 *
 * On WebGL2 only with `webglWhileLoading`, only inside {@link BackgroundPipelines.drawReady} and only until
 * {@link BackgroundPipelines.loaded}: the loading screen's first frame issues every link of the spawn at once and draws
 * nothing, the links run side by side ({@link linkInParallel}), and frames aren't drawn while they are `linking`. Other
 * WebGL builds (compileAsync's warm-ups, mid-game builds, which deferred-builds.ts budgets) stay as they were.
 *
 * This reaches into the renderer's private `_pipelines` (three r187). If a three.js upgrade renames it, it does nothing
 * and logs once, and drawing stays as it was (with nothing pending, so the loading screen doesn't wait on it).
 */
export function compilePipelinesInBackground(renderer: THREE.WebGPURenderer, options: { webglWhileLoading?: boolean } = {}): BackgroundPipelines {
  const state = { pending: 0, started: 0, sync: 0, off: false, drawing: false };
  const none: BackgroundPipelines = { get pending() { return 0; }, get started() { return 0; }, linking: false, reset: () => {}, drawReady: (draw) => { draw(); return true; }, loaded: () => {}, dispose: () => {} };
  const backend = renderer.backend as WebGLBackendLike & { isWebGPUBackend?: boolean };
  const webgl = !backend.isWebGPUBackend;
  // The context's own KHR_parallel_shader_compile (null under SwiftShader), which the backend keeps outside the spawn draw.
  const nativeParallel = backend.parallel ?? null;
  const parallel = webgl && options.webglWhileLoading ? linkInParallel(backend) : null;
  if (webgl && !parallel) return none;
  const pipelines = (renderer as unknown as { _pipelines?: { isReady?: (renderObject: unknown) => boolean; getForRender?: (renderObject: unknown, promises?: Promise<unknown>[] | null) => unknown } })._pipelines;
  const original = pipelines?.getForRender;
  if (!pipelines || typeof original !== 'function') {
    console.warn('async pipelines: renderer internals changed, pipelines compile synchronously');
    return none;
  }
  /** The backend pushes its compile into this list; each one is counted until it settles, then the list is dropped. */
  pipelines.getForRender = function (this: unknown, renderObject: unknown, promises: Promise<unknown>[] | null = null) {
    if (promises !== null || state.sync > 0 || state.off || (webgl && !state.drawing)) return original.call(this, renderObject, promises);
    const sink: Promise<unknown>[] = [];
    const result = original.call(this, renderObject, sink);
    for (const p of sink) {
      state.pending++;
      state.started++;
      void p.finally(() => { state.pending--; });
    }
    return result;
  };
  syncState.set(renderer, state);
  /** Draws, and reports whether every pipeline the draw needed was ready. */
  const drawAndCheck = (draw: () => void): boolean => {
    const isReady = pipelines.isReady;
    if (!isReady) { draw(); return state.pending === 0; }
    let complete = true;
    // isReady also sees cached pipelines still compiling, including ones shared with another object.
    pipelines.isReady = function (object) {
      const ready = isReady.call(this, object);
      if (!ready) complete = false;
      return ready;
    };
    try { draw(); } finally { pipelines.isReady = isReady; }
    return complete;
  };
  return {
    get pending() { return state.pending; },
    get started() { return state.started; },
    get linking() { return webgl && !state.off && state.pending > 0; },
    reset: () => { state.started = state.pending; },
    drawReady: (draw) => {
      if (!webgl) return drawAndCheck(draw);
      // WebGL: the backend links side by side for this draw only.
      state.drawing = !state.off;
      if (state.drawing) backend.parallel = parallel;
      try { return drawAndCheck(draw); } finally {
        state.drawing = false;
        backend.parallel = nativeParallel;
      }
    },
    loaded: () => {
      if (!webgl) return;
      // Mid-game the WebGL renderer builds as before (deferred-builds.ts takes over): only the links already issued
      // finish in the background.
      state.off = true;
    },
    dispose: () => {
      pipelines.getForRender = original;
      syncState.delete(renderer);
    },
  };
}

/** The bits of three r187's WebGL2 backend that {@link linkInParallel} touches. */
interface WebGLBackendLike {
  gl?: WebGL2RenderingContext;
  parallel?: { COMPLETION_STATUS_KHR: number } | null;
  get?(object: object): { programGPU?: WebGLProgram };
  _completeCompile?(renderObject: object, pipeline: object): void;
}

/** Milliseconds a task may spend finishing WebGL links (see {@link linkInParallel}). */
export const LINK_BUDGET_MS = 20;

/** KHR_parallel_shader_compile's enum. */
const COMPLETION_STATUS_KHR = 0x91b1;

/**
 * Lets the WebGL2 backend issue every program link of a draw before it waits on any of them.
 *
 * three r187 waits on each program's link status straight after linking it (WebGLBackend._completeCompile), unless the
 * context offers KHR_parallel_shader_compile. Chrome links on worker threads (ANGLE's pipeline warm-up), but a wait
 * after every link runs them one at a time: under SwiftShader (CI, and devices without a GPU) the first frame at the
 * Medium spawn spent ~17 s in ~130 such warm-ups back to back while the socket waited. Without the extension, this
 * reports a link as not yet complete in the task that issued it and complete from the next frame on, so three takes its
 * async path (the mesh waits a frame, Pipelines.isReady) and the links run side by side on the GPU process's workers.
 * The status query that then follows still waits for the real link, so nothing draws with an unlinked program.
 * Returns what to set as the backend's `parallel` for such a draw: the context's own extension if it has one, else the
 * stand-in. Null if the backend's internals changed (then nothing is patched).
 */
export function linkInParallel(backend: WebGLBackendLike): { COMPLETION_STATUS_KHR: number } | null {
  const gl = backend.gl;
  if (!gl || !('parallel' in backend)) return null;
  if (backend.parallel) return backend.parallel;
  if (!linkShims.has(gl)) {
    const query = gl.getProgramParameter.bind(gl);
    const polled = new WeakSet<WebGLProgram>();
    let budgetFrom: number | null = null;
    gl.getProgramParameter = function (program: WebGLProgram, pname: number) {
      if (pname !== COMPLETION_STATUS_KHR) return query(program, pname);
      // The first poll comes in the same task as the link: report it pending so the other links go out first.
      if (!polled.has(program)) {
        polled.add(program);
        return false;
      }
      // Later polls (one a frame each) finish the link, which waits for it: at most LINK_BUDGET_MS of them a task, so
      // the page still handles the socket and input between them while the rest link on the GPU process's workers.
      const now = performance.now();
      if (budgetFrom === null) {
        budgetFrom = now;
        setTimeout(() => { budgetFrom = null; }, 0);
      }
      return now - budgetFrom <= LINK_BUDGET_MS;
    } as WebGL2RenderingContext['getProgramParameter'];
    linkShims.add(gl);
    // A pipeline can be released while its link is still pending (a material rebuilt for a new hour or light set
    // first): three then finishes a pipeline it has already forgotten and throws on its missing program. Skip it.
    const complete = backend._completeCompile;
    const lookup = backend.get;
    if (typeof complete === 'function' && typeof lookup === 'function') {
      backend._completeCompile = function (this: WebGLBackendLike, renderObject: object, pipeline: object) {
        if (!lookup.call(this, pipeline).programGPU) return;
        complete.call(this, renderObject, pipeline);
      };
    }
  }
  return STAND_IN;
}

/** The stand-in extension three reads the status enum from. */
const STAND_IN = Object.freeze({ COMPLETION_STATUS_KHR });

/** Contexts whose link status query {@link linkInParallel} has wrapped (a lookup, not world state). */
const linkShims = new WeakSet<object>();

/** Each renderer's background-compile state, so {@link withSyncPipelines} can find it (a lookup, not world state). */
const syncState = new WeakMap<object, { sync: number }>();

/**
 * Runs `draw` with the renderer's normal synchronous pipeline compiles. Use it for one-off renders whose result is kept
 * rather than redrawn next frame: a PMREM bake of the sky or an HDR. With background compiles, a mesh whose pipeline
 * isn't ready is skipped, so the first sky bake came out black (no image light: every shadow pitch black) and, with the
 * day held at 14:00, was never baked again. A sync compile there costs once; the pipelines are cached after it.
 */
export function withSyncPipelines<T>(renderer: object, draw: () => T): T {
  const state = syncState.get(renderer);
  if (!state) return draw();
  state.sync++;
  try {
    return draw();
  } finally {
    state.sync--;
  }
}
