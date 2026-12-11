import { describe, expect, it } from 'vitest';
import { CITY } from '@game/shared';
import * as THREE from 'three/webgpu';
import { EAVE, hipRoof, HouseRoofs, PITCH } from './house-roofs';

describe('house hip roofs', () => {
  const houses = CITY.buildings.filter((b) => b.kind === 'house');
  it('covers every house', () => expect(houses.length).toBeGreaterThan(0));
  it('draws every roof in two meshes, and drops a damaged house\'s roof until it stands again', () => {
    const roofs = new HouseRoofs(houses, null, false);
    const meshes = roofs.group.children as THREE.Mesh[];
    expect(meshes.length).toBe(2);
    const drawn = () => meshes.map((m) => (m.visible ? m.geometry.drawRange.count : 0));
    const all = meshes.map((m) => m.geometry.getIndex()!.count);
    expect(drawn().map((n, i) => Math.min(n, all[i]!))).toEqual(all);
    const [first] = houses;
    const own = hipRoof(first!);
    roofs.setHeld(first!.id, false);
    expect(roofs.held(first!.id)).toBe(false);
    expect(drawn()).toEqual([all[0]! - own.tiles.length / 3, all[1]! - own.trim.length / 3]);
    roofs.setHeld(first!.id, true);
    expect(drawn()).toEqual(all);
    roofs.dispose();
  });
  for (const b of houses) {
    it(`${b.id}: tiles face up and out, from the eaves to the ridge at the pitch`, () => {
      const { tiles, trim } = hipRoof(b);
      expect(tiles.length % 9).toBe(0);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let t = 0; t < tiles.length; t += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = tiles.slice(t, t + 9) as number[];
        const u = [bx! - ax!, by! - ay!, bz! - az!];
        const v = [cx! - ax!, cy! - ay!, cz! - az!];
        const ny = u[2]! * v[0]! - u[0]! * v[2]!;
        expect(ny).toBeGreaterThan(0);
        for (let k = 0; k < 9; k += 3) {
          minX = Math.min(minX, tiles[t + k]!); maxX = Math.max(maxX, tiles[t + k]!);
          minY = Math.min(minY, tiles[t + k + 1]!); maxY = Math.max(maxY, tiles[t + k + 1]!);
        }
      }
      expect(minX).toBeCloseTo(b.x - b.w / 2 - EAVE, 5);
      expect(maxX).toBeCloseTo(b.x + b.w / 2 + EAVE, 5);
      expect(minY).toBeCloseTo(b.h, 5);
      expect(maxY).toBeCloseTo(b.h + Math.tan(PITCH) * (Math.min(b.w, b.d) / 2 + EAVE), 5);
      // Soffit faces down, fascia out: none of the trim faces up.
      for (let t = 0; t < trim.length; t += 9) {
        const [ax, , az, bx, , bz, cx, , cz] = trim.slice(t, t + 9) as number[];
        const ny = (bz! - az!) * (cx! - ax!) - (bx! - ax!) * (cz! - az!);
        expect(ny).toBeLessThanOrEqual(1e-9);
      }
    });
  }
});
