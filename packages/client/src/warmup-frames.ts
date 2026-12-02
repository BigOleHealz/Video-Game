/**
 * Keep off-screen warm-up meshes alive for n rendered frames after their own draws are ready.
 * A frame can skip an unbuilt mesh; counting frames alone can remove the clone before its buffers
 * and textures upload. Renderer counters also advance during compilation, so a counter jump counts
 * as one opportunity to draw, not many. The readiness predicate must not wait on unrelated scenery.
 */
export function warmupFrames(renderer: { info: { frame: number } }, n: number, ready: () => boolean): Promise<void> {
  let last = renderer.info.frame;
  let drawn = 0;
  return new Promise((resolve) => {
    const check = (): void => {
      const frame = renderer.info.frame;
      if (!ready()) drawn = 0;
      else if (frame !== last) drawn++;
      last = frame;
      if (drawn >= n) resolve();
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}
