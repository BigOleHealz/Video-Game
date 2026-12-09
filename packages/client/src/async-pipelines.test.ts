import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { compilePipelinesInBackground, linkInParallel, LINK_BUDGET_MS, withSyncPipelines } from './async-pipelines';

/** A stand-in renderer whose pipeline lookup records whether it was asked to compile in the background. */
function fakeRenderer(): { renderer: THREE.WebGPURenderer; calls: (unknown[] | null)[] } {
  const calls: (unknown[] | null)[] = [];
  const renderer = {
    backend: { isWebGPUBackend: true },
    _pipelines: {
      getForRender(_renderObject: unknown, promises: Promise<unknown>[] | null = null) {
        calls.push(promises);
        promises?.push(Promise.resolve());
        return {};
      },
    },
  };
  return { renderer: renderer as unknown as THREE.WebGPURenderer, calls };
}

type Lookup = { _pipelines: { getForRender(renderObject: unknown, promises?: Promise<unknown>[] | null): unknown } };

describe('background pipeline compiles', () => {
  it('compile in the background when drawing a frame', () => {
    const { renderer, calls } = fakeRenderer();
    const background = compilePipelinesInBackground(renderer);
    (renderer as unknown as Lookup)._pipelines.getForRender({});
    expect(calls[0]).not.toBeNull();
    expect(background.started).toBe(1);
    background.dispose();
  });

  // Regression: the sky's image-light bake ran with background compiles, skipped the sky mesh and came out black, so
  // every shadow in the city was pitch black (the day held at 14:00 never baked it again).
  it('compile synchronously inside withSyncPipelines (one-off bakes such as the sky light)', () => {
    const { renderer, calls } = fakeRenderer();
    const background = compilePipelinesInBackground(renderer);
    const lookup = (renderer as unknown as Lookup)._pipelines;
    const result = withSyncPipelines(renderer, () => {
      lookup.getForRender({});
      return 7;
    });
    expect(result).toBe(7);
    expect(calls[0]).toBeNull();
    expect(background.started).toBe(0);
    // And back to the background afterwards, even if the bake throws.
    expect(() => withSyncPipelines(renderer, () => { throw new Error('bake failed'); })).toThrow();
    lookup.getForRender({});
    expect(calls.at(-1)).not.toBeNull();
    background.dispose();
  });

  it('withSyncPipelines just runs the draw on a renderer without background compiles', () => {
    const { renderer, calls } = fakeRenderer();
    withSyncPipelines(renderer, () => (renderer as unknown as Lookup)._pipelines.getForRender({}));
    expect(calls[0]).toBeNull();
  });
});

it('only waits for incomplete draws in this view and restores the renderer after an error', () => {
  const { renderer } = fakeRenderer();
  const pipelines = (renderer as unknown as { _pipelines: { isReady(object: { ready: boolean }): boolean } })._pipelines;
  const isReady = (o: { ready: boolean }) => o.ready;
  pipelines.isReady = isReady;
  const bg = compilePipelinesInBackground(renderer);
  (renderer as unknown as Lookup)._pipelines.getForRender({});
  expect(bg.pending).toBe(1);
  expect(bg.drawReady(() => pipelines.isReady({ ready: true }))).toBe(true);
  expect(bg.drawReady(() => {
    pipelines.isReady({ ready: false });
    pipelines.isReady({ ready: true });
  })).toBe(false);
  expect(() => bg.drawReady(() => { throw new Error('draw'); })).toThrow('draw');
  expect(pipelines.isReady).toBe(isReady);
  bg.dispose();
});

describe('WebGL links side by side under the loading screen', () => {
  /** A stand-in WebGL2 backend without KHR_parallel_shader_compile, whose status query records what it was asked. */
  function fakeWebGL() {
    const queries: number[] = [];
    const gl = { getProgramParameter: (_p: object, pname: number) => { queries.push(pname); return true; } } as unknown as WebGL2RenderingContext;
    const backend: { gl: WebGL2RenderingContext; parallel: { COMPLETION_STATUS_KHR: number } | null } = { gl, parallel: null };
    /** Each lookup's compile list, and the backend's parallel path when it was made. */
    const calls: { sink: unknown[] | null; parallel: unknown }[] = [];
    const renderer = {
      backend,
      _pipelines: {
        getForRender(_renderObject: unknown, promises: Promise<unknown>[] | null = null) {
          calls.push({ sink: promises, parallel: backend.parallel });
          promises?.push(new Promise(() => {}));
          return {};
        },
      },
    } as unknown as THREE.WebGPURenderer;
    const lookup = () => (renderer as unknown as Lookup)._pipelines.getForRender({});
    return { gl, backend, renderer, calls, queries, lookup };
  }

  it('reports a link pending in the task that issued it, then complete (within a budget) from the next one', async () => {
    const { gl, backend } = fakeWebGL();
    const ext = linkInParallel(backend);
    expect(ext?.COMPLETION_STATUS_KHR).toBe(0x91b1);
    // Handed back for the spawn draw, not left on the backend.
    expect(backend.parallel).toBeNull();
    const a = {} as WebGLProgram;
    const b = {} as WebGLProgram;
    // The poll straight after each link: pending, so every link of the frame goes out before any wait.
    expect(gl.getProgramParameter(a, 0x91b1)).toBe(false);
    expect(gl.getProgramParameter(b, 0x91b1)).toBe(false);
    // Other queries go to the real context.
    expect(gl.getProgramParameter(a, 0x8b82)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(gl.getProgramParameter(a, 0x91b1)).toBe(true);
    // A task that has already spent its budget waiting leaves the rest for the next one.
    const start = performance.now();
    while (performance.now() - start <= LINK_BUDGET_MS + 2) { /* a long wait in the same task */ }
    expect(gl.getProgramParameter(b, 0x91b1)).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(gl.getProgramParameter(b, 0x91b1)).toBe(true);
  });

  it('links side by side only in the spawn draw while loading, and holds frames while links are running', () => {
    const { renderer, backend, calls, lookup } = fakeWebGL();
    const bg = compilePipelinesInBackground(renderer, { webglWhileLoading: true });
    expect(bg.linking).toBe(false);
    // Outside the spawn draw (compileAsync's warm-ups, a one-off render): synchronous, as before.
    lookup();
    expect(calls.at(-1)).toEqual({ sink: null, parallel: null });
    // In it: in the background, with the stand-in extension, which is gone again after the draw.
    // Not complete: the link it issued is still pending.
    expect(bg.drawReady(lookup)).toBe(false);
    expect(calls.at(-1)!.sink).not.toBeNull();
    expect(calls.at(-1)!.parallel).toEqual({ COMPLETION_STATUS_KHR: 0x91b1 });
    expect(backend.parallel).toBeNull();
    expect(bg.linking).toBe(true);
    // The loading screen is gone: every build is synchronous again.
    bg.loaded();
    expect(bg.linking).toBe(false);
    bg.drawReady(lookup);
    expect(calls.at(-1)).toEqual({ sink: null, parallel: null });
    bg.dispose();
  });

  // A real KHR_parallel_shader_compile is used for the spawn draw and stays on the backend throughout.
  it("uses a context's own parallel compile, and leaves it in place", () => {
    const { renderer, backend, queries, calls, lookup } = fakeWebGL();
    const ext = { COMPLETION_STATUS_KHR: 0x91b1 };
    backend.parallel = ext;
    const bg = compilePipelinesInBackground(renderer, { webglWhileLoading: true });
    bg.drawReady(lookup);
    expect(calls.at(-1)!.parallel).toBe(ext);
    expect(calls.at(-1)!.sink).not.toBeNull();
    expect(backend.parallel).toBe(ext);
    // No stand-in status: the context's own answers.
    expect(backend.gl.getProgramParameter({} as WebGLProgram, 0x91b1)).toBe(true);
    expect(queries).toEqual([0x91b1]);
    bg.loaded();
    bg.dispose();
    expect(backend.parallel).toBe(ext);
  });

  // Regression: the perf check's hour change rebuilt materials while their links were pending, and three then finished
  // a released pipeline ("parameter 1 is not of type 'WebGLProgram'").
  it('skips finishing a pipeline released while its link was pending', () => {
    const gl = { getProgramParameter: () => true } as unknown as WebGL2RenderingContext;
    const data = new Map<object, { programGPU?: object }>();
    const finished: object[] = [];
    const backend = {
      gl,
      parallel: null,
      get: (o: object) => data.get(o) ?? {},
      _completeCompile: (_ro: object, pipeline: object) => { finished.push(pipeline); },
    };
    linkInParallel(backend);
    const live = {};
    const released = {};
    data.set(live, { programGPU: {} });
    backend._completeCompile({}, released);
    backend._completeCompile({}, live);
    expect(finished).toEqual([live]);
  });

  it('leaves WebGL alone without the option', () => {
    const { renderer, calls, lookup } = fakeWebGL();
    const bg = compilePipelinesInBackground(renderer);
    bg.drawReady(lookup);
    expect(calls[0]!.sink).toBeNull();
    expect(bg.linking).toBe(false);
  });
});
