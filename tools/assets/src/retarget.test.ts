import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';
import { facingAlignment, groundSpeed, retargetFrame, sourcePose, targetWorldPositions, type RetargetedFrame } from './retarget';

const ROOT = join(import.meta.dirname, '../../../assets/animations/quaternius');

async function bake(file: string): Promise<RetargetedFrame[]> {
  const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(ROOT, file));
  const animation = src.getRoot().listAnimations()[0]!;
  const duration = Math.max(...animation.listChannels().map((c) => c.getSampler()!.getInput()!.getMax([0])[0]!));
  const bind = sourcePose(src, null, 0);
  const align = facingAlignment(bind);
  const frames: RetargetedFrame[] = [];
  for (let t = 0; t <= duration; t += 1 / 30) frames.push(retargetFrame(sourcePose(src, animation, t), bind, align));
  return frames;
}

describe('retarget walk onto the 14-bone rig', () => {
  it('keeps the feet above the floor and moves forward at a walking pace', async () => {
    const frames = await bake('walk.glb');
    const minAnkle = Math.min(...frames.flatMap((f) => {
      const p = targetWorldPositions(f);
      return [p.get('Leftankle')!.y, p.get('Rightankle')!.y];
    }));
    // Rest ankle height on the rig is 0.975 - 0.405 - 0.395 = 0.175 m.
    expect(minAnkle).toBeGreaterThan(0.15);
    const speed = groundSpeed(frames, 1 / 30);
    expect(speed).toBeGreaterThan(0.6);
    expect(speed).toBeLessThan(1.4);
  });

  it('swings the legs in the facing direction (-Z)', async () => {
    const frames = await bake('walk.glb');
    // Over a cycle the stance foot travels backwards (+Z) under a character facing -Z.
    let backwards = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = targetWorldPositions(frames[i - 1]!);
      const b = targetWorldPositions(frames[i]!);
      const stance = a.get('Leftankle')!.y < a.get('Rightankle')!.y ? 'Leftankle' : 'Rightankle';
      backwards += b.get(stance)!.z - a.get(stance)!.z;
    }
    expect(backwards).toBeGreaterThan(0);
  });
});
