import { describe, expect, it } from 'vitest';
import { GLADE_BOX, GLADE_STEP, gladeField, GladeZone, WATER_LEVEL } from '@game/shared';
import { gladeTint, heaveShare, tintAt } from './water';
import { CALM_HEAVE, calmHeave, maxSwellHeight } from './waves';
import { MAT_LIFT, MAT_RELIEF } from '../glades-view';

describe('calm water under the marsh (#1074)', () => {
  const tint = gladeTint();

  it('reads a tint map as the GPU filters it: each texel at its centre, clamped to open sea past the edge', () => {
    const tx = Math.floor(tint.width / 2);
    const ty = Math.floor(tint.height / 2);
    const x = tint.west + (tx + 0.5) * tint.texel;
    const z = tint.north + (ty + 0.5) * tint.texel;
    expect(tintAt(tint, x, z, 2)).toBeCloseTo(tint.data[(ty * tint.width + tx) * 4 + 2]! / 255, 6);
    expect(tintAt(tint, tint.west - 500, tint.north - 500, 2)).toBe(0);
  });

  it("keeps the swell's full heave on the open bay and little of it on calm water", () => {
    expect(calmHeave(0)).toBe(1);
    expect(calmHeave(1)).toBeCloseTo(CALM_HEAVE);
    expect(calmHeave(2)).toBeCloseTo(CALM_HEAVE);
    // Out in the bay, off the island's box, boats ride the whole swell.
    expect(heaveShare([tint], GLADE_BOX.west - 300, GLADE_BOX.north + 500)).toBe(1);
    expect(heaveShare([], 0, 0)).toBe(1);
  });

  it("never lifts the water through the sawgrass's matted litter, where open water broke through round the airboat", () => {
    // Every sawgrass point the canopy shell grows on (glades-view.ts canopyTile): the mat lies MAT_LIFT over the water,
    // MAT_RELIEF lower in its hollows, and the water's highest crest there must stay under it.
    const f = gladeField();
    const floor = MAT_LIFT - MAT_RELIEF;
    let checked = 0;
    let worst = 0;
    for (let j = 0; j < f.nz; j += 3) {
      for (let i = 0; i < f.nx; i += 3) {
        const k = j * f.nx + i;
        if (f.zones[k] !== GladeZone.Sawgrass || WATER_LEVEL - f.heights[k]! / 100 >= 0.6) continue;
        const x = GLADE_BOX.west + i * GLADE_STEP;
        const z = GLADE_BOX.north + j * GLADE_STEP;
        worst = Math.max(worst, maxSwellHeight() * heaveShare([tint], x, z));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(worst).toBeLessThan(floor);
    // The bay's own swell would have broken through it.
    expect(maxSwellHeight()).toBeGreaterThan(floor);
  });
});
