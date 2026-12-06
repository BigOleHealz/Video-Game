import { describe, expect, it } from 'vitest';
import { gladeZoneAt, GladeZone, WATER_LEVEL } from '@game/shared';
import { GladesFlora, GLADE_REACH, shellReach } from './glades-flora';
import { canopyTile } from './glades-view';

describe('Sawgrass Island plants', () => {
  it('plants every kind round the island, the same each time', () => {
    const a = new GladesFlora(null, 'low');
    a.plantNow(1600, -1800);
    const counts = a.planted();
    // The prairie round Gumbo Limbo: sawgrass by the thousand, cypress domes and hammock trees within reach.
    expect(counts.sawgrass).toBeGreaterThan(20000);
    for (const k of ['cypress', 'oak', 'palm']) expect(counts[k], k).toBeGreaterThan(10);
    const b = new GladesFlora(null, 'low');
    b.plantNow(1600, -1800);
    expect(b.planted()).toEqual(counts);
    a.dispose();
    b.dispose();
  });

  it('plants nothing out at sea or in the city', () => {
    const f = new GladesFlora(null, 'low');
    f.plantNow(0, 0);
    expect(Object.values(f.planted()).every((n) => n === 0)).toBe(true);
    f.dispose();
  });

  it('hands the canopy shell over a little inside each kind\'s last ring', () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      const r = shellReach(tier);
      expect(r.grass).toBeLessThan(GLADE_REACH[tier].grass[1]);
      expect(r.mangrove).toBeLessThan(GLADE_REACH[tier].mangrove[2]);
      expect(r.cypress).toBeLessThan(GLADE_REACH[tier].cypress[1]);
    }
  });

  it('raises the shell over the sawgrass and leaves the open water bare', () => {
    // The tile holding the prairie by Gumbo Limbo, on the 2 m field.
    const i0 = Math.floor((1600 - 480) / 2 / 128) * 128;
    const j0 = Math.floor((-1800 + 3340) / 2 / 128) * 128;
    const g = canopyTile(i0, j0, 128, 4, shellReach('low'), [])!;
    expect(g).not.toBeNull();
    const pos = g.getAttribute('position');
    const reach = g.getAttribute('reach');
    let grass = 0;
    for (let v = 0; v < pos.count; v++) {
      if (gladeZoneAt(pos.getX(v), pos.getZ(v)) !== GladeZone.Sawgrass || pos.getY(v) < WATER_LEVEL) continue;
      grass++;
      expect(pos.getY(v)).toBeGreaterThan(WATER_LEVEL + 0.8);
      expect(reach.getX(v)).toBeCloseTo(shellReach('low').grass, 3);
    }
    expect(grass).toBeGreaterThan(100);
    // No corner the shell reaches is drawn right at the camera: a bare corner touching the plants only across a
    // diagonal used to keep reach 0, and its quad showed as a grey slab over open water beside the viewer.
    for (let v = 0; v < reach.count; v++) expect(reach.getX(v)).toBeGreaterThan(0);
    // Within WebGPU's eight vertex buffers.
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
  });
});
