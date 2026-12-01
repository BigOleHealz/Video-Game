/**
 * Keep off-screen warm-up meshes alive until they have had n rendered frames after shader work
 * settles. A frame can skip an unbuilt mesh; counting frames alone can remove the warm-up clone
 * before its geometry and textures are uploaded. One animation frame can also contain several
 * renderer passes, so a jump in renderer.info.frame counts as one opportunity to draw, not many.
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
