import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';
import { footClearance, GROUNDED_SETS, groundClips } from './ground-clips';

const rocketbox = join(import.meta.dirname, '../../../assets/animations/rocketbox');

describe('grounded crouch clips', () => {
  // Regression: the bank hostages' cower clips came from a take that was already crouched at the start of the span, so
  // they were stood at full pelvis height with the legs bent under them and the people hung half a metre off the floor.
  for (const gender of ['female', 'male']) {
    it(`${gender} cower clips plant the lowest foot on the floor`, async () => {
      const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
      const doc = await io.read(join(rocketbox, `${gender}-hostage.glb`));
      const before = footClearance(doc, 'cowerHold');
      // rocketbox.py now takes the standing height from the take's first frame, which leaves ~15 cm (the toes of a
      // standing clip sit 4-8 cm up); this pass removes the rest.
      expect(Math.min(...before), 'the source clip floats').toBeGreaterThan(0.1);
      groundClips(doc, GROUNDED_SETS[`rocketbox/${gender}-hostage`]!);
      for (const name of ['cowerHold', 'cowerOut']) {
        for (const h of footClearance(doc, name)) expect(Math.abs(h), `${gender} ${name}`).toBeLessThan(0.02);
      }
      // The way in starts standing (no dip at its first frame) and ends planted like the hold.
      const down = footClearance(doc, 'cowerIn');
      expect(Math.abs(down[down.length - 1]!)).toBeLessThan(0.02);
      // Standing clips are left alone.
      const standing = footClearance(doc, 'handsUpHold');
      expect(Math.min(...standing)).toBeGreaterThan(-0.05);
    });
  }
});
