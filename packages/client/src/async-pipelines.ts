import type * as THREE from 'three/webgpu';

/** Render pipelines being compiled in the background (see {@link compilePipelinesInBackground}). */
export interface BackgroundPipelines {
  /** Still compiling. */
  readonly pending: number;
  /** Started since the last {@link reset}. */
  readonly started: number;
  /** Starts counting `started` afresh. */
  reset(): void;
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
 * WebGPU only: the WebGL2 fallback's async path needs KHR_parallel_shader_compile and polls per frame, and its sync
 * compile happens on the main thread where it would at least show up in a profile.
 *
 * This reaches into the renderer's private `_pipelines` (three r187). If a three.js upgrade renames it, it does nothing
 * and logs once, and drawing stays as it was (with nothing pending, so the loading screen doesn't wait on it).
 */
export function compilePipelinesInBackground(renderer: THREE.WebGPURenderer): BackgroundPipelines {
  const state = { pending: 0, started: 0 };
  const none: BackgroundPipelines = { get pending() { return 0; }, get started() { return 0; }, reset: () => {}, dispose: () => {} };
  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  if (!backend.isWebGPUBackend) return none;
  const pipelines = (renderer as unknown as { _pipelines?: { getForRender?: (renderObject: unknown, promises?: Promise<unknown>[] | null) => unknown } })._pipelines;
  const original = pipelines?.getForRender;
  if (!pipelines || typeof original !== 'function') {
    console.warn('async pipelines: renderer internals changed, pipelines compile synchronously');
    return none;
  }
  /** The backend pushes its compile into this list; each one is counted until it settles, then the list is dropped. */
  pipelines.getForRender = function (this: unknown, renderObject: unknown, promises: Promise<unknown>[] | null = null) {
    if (promises !== null) return original.call(this, renderObject, promises);
    const sink: Promise<unknown>[] = [];
    const result = original.call(this, renderObject, sink);
    for (const p of sink) {
      state.pending++;
      state.started++;
      void p.finally(() => { state.pending--; });
    }
    return result;
  };
  return {
    get pending() { return state.pending; },
    get started() { return state.started; },
    reset: () => { state.started = state.pending; },
    dispose: () => { pipelines.getForRender = original; },
  };
}
