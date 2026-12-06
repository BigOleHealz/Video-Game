import type * as THREE from 'three/webgpu';

type CompileAsync = THREE.WebGPURenderer['compileAsync'];

export interface CompileQueue {
  /** Calls queued or compiling. */
  readonly inFlight: number;
  /**
   * Compiles ahead of every call still waiting (it waits only for the one compiling now): for what the player sees in
   * the world and that stays out of the scene until it is compiled, like the street furniture.
   */
  urgent(...args: Parameters<CompileAsync>): ReturnType<CompileAsync>;
  dispose(): void;
}

/**
 * Runs the renderer's `compileAsync` calls one at a time.
 *
 * three r187 keeps a single `_precompilationState` on the renderer, and `compileAsync` gives it up and takes it back
 * each time it yields to the scheduler. Two warm-ups in flight at once (street furniture, pedestrians, weapons, sea
 * life, dogs all start during the loading screen) put each other's state back, and the last to finish throws
 * "Cannot destructure property 'useFrameBufferTarget' of 'this._precompilationState' as it is null", so its meshes
 * compiled on first sight instead (#918). Patching the method once covers every caller, present and future. Each call
 * still resolves or rejects as it would have; one failing doesn't stall the ones queued behind it.
 *
 * Each call yields to a rendered frame every few milliseconds of work, so on a software renderer (about a frame a
 * second) one warm-up takes seconds and a queue of them a minute or more. Waiting behind all of them, the street
 * furniture stayed out of the world that long (the Low draw-calls job timed out on it): `urgent` jumps the queue.
 */
export function serializeCompileAsync(renderer: { compileAsync: CompileAsync }): CompileQueue {
  const original = renderer.compileAsync;
  const waiting: (() => void)[] = [];
  let busy = false;
  let inFlight = 0;
  const next = (): void => {
    const job = waiting.shift();
    if (job) job();
    else busy = false;
  };
  const enqueue = (self: unknown, args: Parameters<CompileAsync>, first: boolean): ReturnType<CompileAsync> => {
    inFlight++;
    return new Promise<void>((resolve, reject) => {
      const job = (): void => {
        busy = true;
        let run: Promise<void>;
        try {
          run = Promise.resolve(original.apply(self, args));
        } catch (e) {
          run = Promise.reject(e);
        }
        run.then(resolve, reject).finally(() => {
          inFlight--;
          next();
        });
      };
      if (!busy) job();
      else if (first) waiting.unshift(job);
      else waiting.push(job);
    });
  };
  const queued = function (this: unknown, ...args: Parameters<CompileAsync>): ReturnType<CompileAsync> {
    return enqueue(this, args, false);
  } as CompileAsync;
  renderer.compileAsync = queued;
  return {
    get inFlight() { return inFlight; },
    urgent: (...args) => enqueue(renderer, args, true),
    dispose: () => {
      if (renderer.compileAsync === queued) renderer.compileAsync = original;
    },
  };
}
