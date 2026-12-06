import { describe, expect, it } from 'vitest';
import { CAY_BANK_BOUNDS, CAY_ISLES, CITY, isleField, seabedY } from '@game/shared';
import { bankGeometry } from '../cays-view';
import { bankY, inSpurGround, SPUR_GROUND_DIVS, spurGroundGeometry, spurGroundKey, spurGroundRect } from './spur-ground';

const fields = CAY_ISLES.map(isleField);

describe("Turtle Rocks' reef ground", () => {
  it('meets the bank exactly round its edge, and stands on the true seabed inside it', () => {
    const step = 10;
    const g = spurGroundGeometry(CITY.lands, fields, step, SPUR_GROUND_DIVS.medium);
    const r = spurGroundRect(step);
    const pos = g.getAttribute('position');
    let edge = 0;
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const onEdge = Math.abs(x - r.west) < 1e-3 || Math.abs(x - r.east) < 1e-3 || Math.abs(z - r.north) < 1e-3 || Math.abs(z - r.south) < 1e-3;
      // On the bank's own grid points along the edge, its height is the bank's.
      const gridX = Math.abs(((x - CAY_BANK_BOUNDS.west) / step) % 1) < 1e-4;
      const gridZ = Math.abs(((z - CAY_BANK_BOUNDS.north) / step) % 1) < 1e-4;
      if (onEdge && gridX && gridZ) {
        expect(y).toBeCloseTo(bankY(CITY.lands, fields, x, z), 3);
        edge++;
      }
      const inside = Math.min(x - r.west, r.east - x, z - r.north, r.south - z);
      if (inside > 7 && i % 37 === 0) expect(y).toBeCloseTo(seabedY(CITY.lands, x, z) + 0.03, 3);
    }
    expect(edge).toBeGreaterThan(20);
    // At most 8 vertex buffers on WebGPU: position, normal, reef.
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(3);
    const reef = g.getAttribute('reef');
    let rock = 0;
    for (let i = 0; i < reef.count; i++) if (reef.getX(i) > 0.5) rock++;
    expect(rock).toBeGreaterThan(reef.count * 0.08);
    g.dispose();
  });

  it('costs little on Low', () => {
    const g = spurGroundGeometry(CITY.lands, fields, 16, SPUR_GROUND_DIVS.low);
    expect(g.index!.count / 3).toBeLessThan(10_000);
    g.dispose();
  });

  it("leaves the bank's cells under it out of the bank drawn beside the key's near ground", () => {
    const step = 10;
    const bank = bankGeometry(CITY.lands, fields, step);
    const key = spurGroundKey(fields);
    expect(key).toBeGreaterThanOrEqual(0);
    const open = bank.open;
    const pos = open.getAttribute('position');
    const idx = open.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const xs = [0, 1, 2].map((k) => pos.getX(idx.getX(t + k)));
      const zs = [0, 1, 2].map((k) => pos.getZ(idx.getX(t + k)));
      expect(inSpurGround(step, Math.min(...xs), Math.min(...zs))).toBe(false);
    }
    open.dispose();
    for (const u of bank.under) u.dispose();
  });
});
