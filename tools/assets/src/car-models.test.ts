import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';

const MODELS = join(import.meta.dirname, '../../../assets/models');

/**
 * Every car model is stored with its four `Wheel_XX` hub pivots, and the client (car-fleet.ts) stands it up nose to -Z:
 * a model lying along X is turned a quarter turn about Y, which takes file +X to -Z. So the front wheels must be the ones
 * at the model's -Z end, or at its +X end when it lies along X. A cruiser that drove backwards had this wrong.
 */
describe('car models', () => {
  const cars = readdirSync(MODELS).filter((f) => /^(traffic-.*|cheetah-supercar)\.glb$/.test(f));

  it('finds the cars', () => {
    expect(cars.length).toBeGreaterThanOrEqual(7);
  });

  for (const file of cars) {
    it(`${file}: the front wheels are at the front`, async () => {
      const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(MODELS, file));
      const hub = new Map<string, number[]>();
      for (const node of doc.getRoot().listNodes()) {
        const m = /^Wheel_(FL|FR|RL|RR)$/.exec(node.getName());
        if (m) hub.set(m[1]!, node.getWorldTranslation());
      }
      expect([...hub.keys()].sort()).toEqual(['FL', 'FR', 'RL', 'RR']);
      const mean = (corners: string[], axis: number): number => corners.reduce((n, c) => n + hub.get(c)![axis]!, 0) / corners.length;
      const front = ['FL', 'FR'];
      const rear = ['RL', 'RR'];
      const alongX = Math.abs(mean(front, 0) - mean(rear, 0)) > Math.abs(mean(front, 2) - mean(rear, 2));
      // In the fitted frame (nose -Z): file +X becomes -Z for a model lying along X.
      const fittedZ = (corners: string[]): number => (alongX ? -mean(corners, 0) : mean(corners, 2));
      expect(fittedZ(front), file).toBeLessThan(fittedZ(rear));
    });
  }
});
