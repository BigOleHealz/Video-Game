import type * as THREE from 'three/webgpu';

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
 * and logs once, and drawing stays as it was.
 */
export function compilePipelinesInBackground(renderer: THREE.WebGPURenderer): () => void {
  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  if (!backend.isWebGPUBackend) return () => {};
  const pipelines = (renderer as unknown as { _pipelines?: { getForRender?: (renderObject: unknown, promises?: unknown[] | null) => unknown } })._pipelines;
  const original = pipelines?.getForRender;
  if (!pipelines || typeof original !== 'function') {
    console.warn('async pipelines: renderer internals changed, pipelines compile synchronously');
    return () => {};
  }
  /** The promises are only collected so the backend takes its async path; nothing waits on them. Emptied as it grows. */
  let sink: unknown[] = [];
  pipelines.getForRender = function (this: unknown, renderObject: unknown, promises: unknown[] | null = null) {
    if (promises !== null) return original.call(this, renderObject, promises);
    if (sink.length > 64) sink = [];
    return original.call(this, renderObject, sink);
  };
  return () => {
    pipelines.getForRender = original;
  };
}
