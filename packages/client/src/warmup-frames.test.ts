import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { warmupFrames } from './warmup-frames';

describe('GPU warm-up frames', () => {
  let callbacks: FrameRequestCallback[];
  beforeEach(() => {
    callbacks = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.push(callback); return callbacks.length; });
  });
  afterEach(() => vi.unstubAllGlobals());
  const step = async (): Promise<void> => {
    const current = callbacks.splice(0);
    for (const callback of current) callback(0);
    await Promise.resolve();
  };

  it('does not discard warm-up meshes while deferred shaders or pipelines are pending', async () => {
    const renderer = { info: { frame: 0 } };
    let pending = true;
    let finished = false;
    void warmupFrames(renderer, 2, () => !pending).then(() => { finished = true; });
    for (let i = 0; i < 4; i++) { renderer.info.frame++; await step(); }
    expect(finished).toBe(false);
    pending = false;
    renderer.info.frame++;
    await step();
    expect(finished).toBe(false);
    renderer.info.frame++;
    await step();
    expect(finished).toBe(true);
  });

  it('counts actual rendered opportunities, not renderer-counter jumps or idle animation frames', async () => {
    const renderer = { info: { frame: 0 } };
    let finished = false;
    void warmupFrames(renderer, 2, () => true).then(() => { finished = true; });
    renderer.info.frame = 20;
    await step();
    await step();
    expect(finished).toBe(false);
    renderer.info.frame = 40;
    await step();
    expect(finished).toBe(true);
  });

  it('starts counting again if a new shader is queued during warm-up', async () => {
    const renderer = { info: { frame: 0 } };
    let ready = true;
    let finished = false;
    void warmupFrames(renderer, 2, () => ready).then(() => { finished = true; });
    renderer.info.frame++;
    await step();
    ready = false;
    renderer.info.frame++;
    await step();
    ready = true;
    renderer.info.frame++;
    await step();
    expect(finished).toBe(false);
    renderer.info.frame++;
    await step();
    expect(finished).toBe(true);
  });
});
