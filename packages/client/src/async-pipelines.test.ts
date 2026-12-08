import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { compilePipelinesInBackground, withSyncPipelines } from './async-pipelines';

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
