import type * as THREE from 'three/webgpu';

type CompileAsync = THREE.WebGPURenderer['compileAsync'];

/**
 * Runs the renderer's `compileAsync` calls one at a time.
 *
 * three r187 keeps a single `_precompilationState` on the renderer, and `compileAsync` gives it up and takes it back
 * each time it yields to the scheduler. Two warm-ups in flight at once (street furniture, pedestrians, weapons, sea
 * life, dogs all start during the loading screen) put each other's state back, and the last to finish throws
 * "Cannot destructure property 'useFrameBufferTarget' of 'this._precompilationState' as it is null", so its meshes
 * compiled on first sight instead (#918). Patching the method once covers every caller, present and future. Each call
 * still resolves or rejects as it would have; one failing doesn't stall the ones queued behind it.
 */
export function serializeCompileAsync(renderer: { compileAsync: CompileAsync }): { readonly inFlight: number; dispose(): void } {
  const original = renderer.compileAsync;
  let tail: Promise<unknown> = Promise.resolve();
  const state = { inFlight: 0 };
  const queued = function (this: unknown, ...args: Parameters<CompileAsync>): ReturnType<CompileAsync> {
    state.inFlight++;
    const run = tail.then(() => original.apply(this, args));
    tail = run.catch(() => undefined).finally(() => { state.inFlight--; });
    return run;
  } as CompileAsync;
  renderer.compileAsync = queued;
  return {
    get inFlight() { return state.inFlight; },
    dispose: () => {
      if (renderer.compileAsync === queued) renderer.compileAsync = original;
    },
  };
}
