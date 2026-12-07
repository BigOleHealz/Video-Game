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

  /**
   * Black trim is plastic. import-model once matched "Sedan_Trim" with its rim rule (/rim/i), so every car's grille,
   * window surrounds and side vents drew as polished metal, mirroring the sky as pale grey panels.
   */
  for (const file of cars) {
    it(`${file}: trim is not metal`, async () => {
      const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(MODELS, file));
      for (const m of doc.getRoot().listMaterials()) if (/trim/i.test(m.getName())) expect(m.getMetallicFactor(), m.getName()).toBeLessThan(0.5);
    });
  }

  /**
   * A car's hood and front fenders must be there. Simplifying a joined body mesh once tore the sedan's hood open and took its
   * front fenders, so the engine bay and the road showed through. Rays dropped from above over the front of the car,
   * inside the track, must all land on a surface that faces up (a flipped or missing face is culled) at hood height.
   */
  for (const file of cars) {
    it(`${file}: the hood is closed`, async () => {
      const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(MODELS, file));
      const tris: number[][] = [];
      let nose = Infinity;
      let alongX = false;
      const hubs = new Map<string, number[]>();
      for (const node of doc.getRoot().listNodes()) {
        const m = /^Wheel_(FL|FR|RL|RR)$/.exec(node.getName());
        if (m) hubs.set(m[1]!, node.getWorldTranslation());
      }
      alongX = Math.abs(hubs.get('FL')![0]! - hubs.get('RL')![0]!) > Math.abs(hubs.get('FL')![2]! - hubs.get('RL')![2]!);
      for (const node of doc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const w = node.getWorldMatrix();
        for (const prim of mesh.listPrimitives()) {
          if (prim.getMaterial()?.getAlphaMode() === 'BLEND') continue; // glass does not hide an engine bay
          const pos = prim.getAttribute('POSITION')!;
          const idx = prim.getIndices()!;
          const at = (i: number): number[] => {
            const v = pos.getElement(idx.getScalar(i), [0, 0, 0]);
            const x = w[0]! * v[0]! + w[4]! * v[1]! + w[8]! * v[2]! + w[12]!;
            const y = w[1]! * v[0]! + w[5]! * v[1]! + w[9]! * v[2]! + w[13]!;
            const z = w[2]! * v[0]! + w[6]! * v[1]! + w[10]! * v[2]! + w[14]!;
            return alongX ? [z, y, -x] : [x, y, z]; // the car frame: width, height, length with the nose toward -Z (file +X is -Z)
          };
          for (let i = 0; i + 2 < idx.getCount(); i += 3) {
            const t = [...at(i), ...at(i + 1), ...at(i + 2)];
            tris.push(t);
            nose = Math.min(nose, t[2]!, t[5]!, t[8]!);
          }
        }
      }
      // Highest surface straight above (x, z), or -Infinity.
      const top = (x: number, z: number): number => {
        let best = -Infinity;
        for (const t of tris) {
          const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [number, number, number, number, number, number, number, number, number];
          const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
          if (Math.abs(d) < 1e-12) continue;
          // Only the side the player sees: a face whose winding points down is culled from above.
          if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) <= 0) continue;
          const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
          const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
          const l3 = 1 - l1 - l2;
          if (l1 < 0 || l2 < 0 || l3 < 0) continue;
          best = Math.max(best, l1 * ay + l2 * by + l3 * cy);
        }
        return best;
      };
      // A reduce, not Math.min(...): a 40k-triangle model overflows the call stack as spread arguments.
      const ground = tris.reduce((low, t) => Math.min(low, t[1]!, t[4]!, t[7]!), Infinity);
      const sample: number[] = [];
      for (let x = -0.6; x <= 0.601; x += 0.1) for (let dz = 0.2; dz <= 1.401; dz += 0.1) sample.push(top(x, nose + dz) - ground);
      const lowest = Math.min(...sample);
      expect(lowest, `${file}: the lowest upward-facing surface over the nose is ${lowest.toFixed(2)} m above the road`).toBeGreaterThan(0.4);
    });
  }

  /** The sedan's original has no parcel shelf: through the rear glass the boot's spare wheel showed (patch-sedan-shelf.ts). */
  it('traffic-sedan.glb has the parcel shelf under its rear glass', async () => {
    const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(MODELS, 'traffic-sedan.glb'));
    expect(doc.getRoot().listNodes().some((n) => n.getName() === 'Body_shelf')).toBe(true);
  });
});
