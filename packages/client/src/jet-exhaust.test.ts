import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { exhaustLook, exhaustNoiseData, JetExhaust } from './jet-exhaust';
import { isScreenOnly } from './screen-only';
import { reflects } from './water/water';

describe('jet exhaust look', () => {
  it('is out with the engine off', () => {
    expect(exhaustLook(1, 0, false)).toEqual({ heat: 0, dry: 0, burner: 0, length: 0, haze: 0 });
  });

  it('only shimmers at idle', () => {
    const idle = exhaustLook(0, 0, true);
    expect(idle.heat).toBeGreaterThan(0.3);
    expect(idle.dry).toBe(0);
    expect(idle.burner).toBe(0);
  });

  it('lights the burner over the last fifth of the throttle, wing-borne only', () => {
    expect(exhaustLook(0.75, 0, true).burner).toBe(0);
    expect(exhaustLook(1, 0, true).burner).toBe(1);
    // In the hover the F-35B has no reheat: a dry plume pointing down and a long column of hot air.
    const hover = exhaustLook(1, 1, true);
    expect(hover.burner).toBe(0);
    expect(hover.dry).toBe(1);
    expect(hover.haze).toBeGreaterThan(exhaustLook(1, 0, true).haze);
  });

  it('grows with the throttle', () => {
    let last = exhaustLook(0, 0, true);
    for (let t = 0.1; t <= 1.001; t += 0.1) {
      const l = exhaustLook(t, 0, true);
      expect(l.length).toBeGreaterThan(last.length);
      expect(l.heat).toBeGreaterThanOrEqual(last.heat);
      last = l;
    }
    expect(last.length).toBeLessThan(10);
  });

  it('turbulence comes from a small tiling texture, not shader noise (which froze the game building its shader)', () => {
    const d = exhaustNoiseData();
    const size = Math.sqrt(d.length / 4);
    expect(size).toBe(64);
    let lo = 255;
    let hi = 0;
    let seam = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        for (let c = 0; c < 2; c++) {
          const v = d[(y * size + x) * 4 + c]!;
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
      // Tiles: the last column runs smoothly into the first.
      seam = Math.max(seam, Math.abs(d[(y * size + size - 1) * 4]! - d[(y * size) * 4]!));
    }
    expect(hi - lo).toBeGreaterThan(150);
    expect(seam).toBeLessThan(40);
  });

  it("keeps the heat shimmer out of the water's reflection and every camera but the main one", () => {
    const exhaust = new JetExhaust(0.55, true);
    const e = exhaust.create(1);
    exhaust.set(e, 1, 1, true, Math.PI / 2);
    // Hovering 12 m up: tall enough that anything else there is drawn in the reflection.
    e.group.position.y = 12;
    e.group.updateMatrixWorld(true);
    expect(e.haze).not.toBeNull();
    expect(isScreenOnly(e.haze!)).toBe(true);
    expect(reflects(e.haze!)).toBe(false);
    expect(new THREE.PerspectiveCamera().layers.test(e.haze!.layers)).toBe(false);
    // The flame itself reads nothing behind it, so it still shows in the water.
    expect(reflects(e.plume)).toBe(true);
    exhaust.dispose();
  });
});
