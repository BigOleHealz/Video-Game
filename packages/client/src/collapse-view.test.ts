import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, Destruction } from '@game/shared';
import { CollapseView, moundGeometry, SMOULDER_SECONDS, smoulderStrength, smoulderVents } from './collapse-view';

describe('collapsed heaps smoulder', () => {
  it('smoke at full, thinning, then out after a couple of minutes', () => {
    expect(smoulderStrength(0)).toBe(1);
    expect(smoulderStrength(60)).toBe(1);
    expect(smoulderStrength(SMOULDER_SECONDS - 30)).toBeCloseTo(0.5);
    expect(smoulderStrength(SMOULDER_SECONDS)).toBe(0);
  });

  it('a live collapse smokes from vents on its heap until it is out or rebuilt; a joiner catching up sees none', () => {
    const destruction = new Destruction(CITY_WITH_BASE);
    const b = destruction.buildings.find((x) => x.id === 'deco-w1')!;
    const calls: { key: number; y: number; strength: number }[] = [];
    const view = new CollapseView(destruction, new THREE.MeshBasicMaterial(), {
      dust: () => {},
      smoulder: (key, _x, y, _z, strength) => calls.push({ key, y, strength }),
    });
    const ids = Array.from({ length: b.count }, (_, i) => b.first + i);
    destruction.apply(ids);
    view.fell(ids, false);
    expect(view.smouldering).toBe(0);
    view.fell(ids, true);
    expect(view.smouldering).toBe(1);
    view.update(1 / 60);
    const m = destruction.mound(b)!;
    expect(calls.length).toBe(smoulderVents(m, b.index).length);
    expect(calls.every((c) => c.y === m.y + m.h && c.strength === 1)).toBe(true);
    // Out after SMOULDER_SECONDS: each vent told to stop.
    calls.length = 0;
    for (let t = 0; t < SMOULDER_SECONDS + 1; t += 1) view.update(1);
    expect(view.smouldering).toBe(0);
    expect(calls.at(-1)!.strength).toBe(0);
    // A rebuild stops it at once.
    view.fell(ids, true);
    destruction.restore(b.index);
    view.restore(b.index);
    expect(view.smouldering).toBe(0);
    view.dispose();
  });
});

describe('the drawn heap', () => {
  it("follows the collision hull, lumpy on its sides as well as its top, its foot on the ground; walls in the building's paint", () => {
    const m = { x: 10, y: 0, z: -5, hx: 6, hz: 4, h: 2, spread: 3 };
    const g = moundGeometry(m, 3, 0x2040ff);
    const pos = g.getAttribute('position');
    const col = g.getAttribute('color');
    const bx = m.hx + m.spread;
    const bz = m.hz + m.spread;
    const hull = (x: number, z: number) => m.h * Math.max(0, Math.min(1, (bx - Math.abs(x - m.x)) / m.spread, (bz - Math.abs(z - m.z)) / m.spread));
    let sideOff = 0;
    let blue = 0;
    // The heap's own grid comes first (the strewn pieces after it): 6 vertices a cell.
    const cells = 6 * Math.max(4, Math.min(28, Math.round(bx * 1.3))) * Math.max(4, Math.min(28, Math.round(bz * 1.3)));
    for (let i = 0; i < cells; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      expect(Math.abs(x - m.x)).toBeLessThan(bx + 0.31);
      expect(Math.abs(z - m.z)).toBeLessThan(bz + 0.31);
      expect(Math.abs(y - hull(x, z))).toBeLessThan(0.9);
      const onSide = Math.abs(x - m.x) > m.hx + 0.5 || Math.abs(z - m.z) > m.hz + 0.5;
      if (onSide && y > 0.05) sideOff = Math.max(sideOff, Math.abs(y - hull(x, z)));
      if (col.getZ(i) > col.getX(i) * 1.5) blue++;
    }
    // Not four smooth ramps: the sides wander off the plane.
    expect(sideOff).toBeGreaterThan(0.1);
    // Some faces show the building's (here blue) paint, most the concrete.
    expect(blue).toBeGreaterThan(cells * 0.1);
    expect(blue).toBeLessThan(cells * 0.6);
    g.dispose();
  });
});
