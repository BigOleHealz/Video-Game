import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';
import { listClipSets } from './animations';

describe('clip sets', () => {
  it('ship the player locomotion clips with ground speeds in gait order', () => {
    const set = listClipSets(join(import.meta.dirname, '../../../assets/animations')).find((s) => s.id === 'rocketbox/female');
    expect(set).toBeDefined();
    const { idle, walk, jog, sprint } = set!.clips;
    expect(idle?.groundSpeed).toBe(0);
    // The client blends between neighbouring gaits, so speeds must rise walk → jog → sprint.
    expect(walk!.groundSpeed).toBeGreaterThan(0.8);
    expect(jog!.groundSpeed).toBeGreaterThan(walk!.groundSpeed);
    expect(sprint!.groundSpeed).toBeGreaterThan(jog!.groundSpeed);
  });
});

/** Rotation (degrees) between two unit quaternions [x, y, z, w]. */
function angleBetween(a: number[], b: number[]): number {
  const dot = Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!);
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
}

describe('retargeted clips', () => {
  it('keep the head near its rest pose (no head staring at the sky)', async () => {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    // Regression: the Quaternius clips (swim, tread, punches, flinches, the jump) were retargeted with the head
    // and hands turned about 90 degrees off, so a swimmer or jumper stared straight up. A head may nod or tilt,
    // and a swimmer lifts hers to see ahead, but never by anything like a right angle.
    for (const file of ['female.glb', 'female-jump.glb', 'female-dive.glb', 'male.glb']) {
      const doc = await io.read(join(import.meta.dirname, '../../../assets/animations/rocketbox', file));
      for (const anim of doc.getRoot().listAnimations()) {
        for (const ch of anim.listChannels()) {
          const node = ch.getTargetNode();
          if (ch.getTargetPath() !== 'rotation' || !node || node.getName() !== 'Bip01 Head') continue;
          const keys = ch.getSampler()!.getOutput()!.getArray()!;
          const rest = node.getRotation();
          let worst = 0;
          for (let k = 0; k < keys.length; k += 4) worst = Math.max(worst, angleBetween(rest, [keys[k]!, keys[k + 1]!, keys[k + 2]!, keys[k + 3]!]));
          expect(worst, `${file} ${anim.getName()} ${node.getName()}`).toBeLessThan(60);
        }
      }
    }
  });
});
