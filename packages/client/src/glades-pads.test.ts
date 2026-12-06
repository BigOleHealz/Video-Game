import { describe, expect, it } from 'vitest';
import { GLADE_BOX, gladeZoneAt, GladeZone, gladesBedY, WATER_LEVEL } from '@game/shared';
import { padDensity, padGeometry, padsInCell } from './glades-pads';

describe('Sawgrass Island floating pads', () => {
  const cells: [number, number][] = [];
  for (let j = Math.floor(GLADE_BOX.north / 16); j < GLADE_BOX.south / 16; j += 5) for (let i = Math.floor(GLADE_BOX.west / 16); i < GLADE_BOX.east / 16; i += 5) cells.push([i, j]);

  it('floats pads in drifts on the still shallow water only, never on the open flats, dry marl or a deep channel', () => {
    let pads = 0;
    for (const [i, j] of cells) {
      for (const p of padsInCell(i, j)) {
        pads++;
        // Rafts spread a little past the point that passed the test.
        const zone = gladeZoneAt(p.x, p.z);
        expect(zone).not.toBe(GladeZone.Flat);
        expect(WATER_LEVEL - gladesBedY(p.x, p.z)).toBeGreaterThan(0.1);
        expect(p.scale).toBeGreaterThan(0.1);
        expect(p.scale).toBeLessThan(0.35);
      }
    }
    // Enough to break up the sky mirror in the holes and sloughs, not a lawn over the whole island.
    expect(pads).toBeGreaterThan(500);
    expect(pads / cells.length).toBeLessThan(400);
  });

  it('places the same pads every visit', () => {
    const [i, j] = cells[Math.floor(cells.length / 2)]!;
    expect(padsInCell(i, j)).toEqual(padsInCell(i, j));
  });

  it('grows nothing outside the island', () => {
    expect(padDensity(0, 0)).toBe(0);
    expect(padDensity(GLADE_BOX.east + 100, GLADE_BOX.south + 100)).toBe(0);
  });

  it('builds a small notched leaf, facing up', () => {
    const g = padGeometry();
    expect(g.getAttribute('position').count).toBeLessThan(24);
    expect(g.getAttribute('normal').getY(0)).toBe(1);
    g.dispose();
  });
});
