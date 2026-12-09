import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, GLADE_BOX, GLADE_DOCK, GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND, GLADE_STEP, GLADES_LANDS, gladeCoveEdge, isleField, isleFieldAt, WATER_LEVEL } from '@game/shared';
import { canopyProxy, canopyTile, GLADE_ISLAND, gladeTextureReach } from './glades-view';

describe('Sawgrass Island far proxy', () => {
  it("carries each point's cover so its coast is a contour, not a staircase of whole cells (#912)", () => {
    const g = canopyProxy(GLADE_ISLAND, GLADES_LANDS)!;
    const cover = g.getAttribute('cover');
    expect(cover).toBeDefined();
    const index = g.index!.array;
    let edge = 0;
    for (let t = 0; t < index.length; t += 6) {
      // A cell is two triangles.
      const c = Array.from(index.slice(t, t + 6), (v) => cover.getX(v));
      // Every cell drawn has some island in it, and the coast's cells mix island and flats: the mask cuts them across.
      expect(Math.max(...c)).toBeGreaterThan(0.5);
      if (Math.min(...c) <= 0.5) edge++;
    }
    expect(edge).toBeGreaterThan(100);
    g.dispose();
  });
});

describe('Sawgrass Island canopy shell round the ranger station', () => {
  it("leaves the dock's cove and the shell mound bare: no tree mass where no tree stands", () => {
    // The tile holding the dock (and the mound behind it).
    const cells = 256 / GLADE_STEP;
    const tileOf = (x: number, z: number) => [Math.floor((x - GLADE_BOX.west) / GLADE_STEP / cells) * cells, Math.floor((z - GLADE_BOX.north) / GLADE_STEP / cells) * cells] as const;
    const reach = { grass: 50, mangrove: 211, cypress: 294, hammock: 220, mangroveCards: 30, cypressCards: 55, hammockCards: 45 };
    const [i0, j0] = tileOf(GLADE_DOCK.east, GLADE_DOCK.south);
    const g = canopyTile(i0, j0, cells, 2, reach, GLADE_HAMMOCK_LANDS)!;
    const pos = g.getAttribute('position');
    const mound = isleField(GLADE_MOUND_LAND);
    let trees = 0;
    for (let v = 0; v < pos.count; v++) {
      const [x, y, z] = [pos.getX(v), pos.getY(v), pos.getZ(v)];
      // Tree mass stands a metre and more over the water; bare corners sit under it.
      if (y < WATER_LEVEL + 1) continue;
      trees++;
      // Corners wander up to 1.7 m off the grid each way (before, the mass stood right across the cove, 12 m in).
      expect(gladeCoveEdge(x, z)).toBeGreaterThan(-3.5 - 2.5);
      expect(isleFieldAt(mound, x, z) ?? -9).toBeLessThan(WATER_LEVEL + 1.2);
    }
    // The mangrove belt round the cove is still there.
    expect(trees).toBeGreaterThan(100);
    g.dispose();
  });
});

describe('Sawgrass Island textures', () => {
  it('are fetched only once the marsh is near: not with the first download at the spawn on Low or Medium', () => {
    // The bed tiles are 256 m squares over the box; the nearest is 733 m from the spawn, inside Medium's tile range.
    const { x, z } = CITY_WITH_BASE.spawn;
    let nearest = Infinity;
    for (let west = GLADE_BOX.west; west < GLADE_BOX.east; west += 256) {
      for (let north = GLADE_BOX.north; north < GLADE_BOX.south; north += 256) {
        const dx = Math.max(west - x, 0, x - (west + 256));
        const dz = Math.max(north - z, 0, z - (north + 256));
        nearest = Math.min(nearest, Math.hypot(dx, dz));
      }
    }
    for (const tier of ['low', 'medium'] as const) expect(gladeTextureReach(tier), tier).toBeLessThan(nearest - 20);
    // Close enough that a tile is textured well before its finer steps draw.
    for (const tier of ['low', 'medium', 'high'] as const) expect(gladeTextureReach(tier)).toBeGreaterThanOrEqual(300);
  });
});
