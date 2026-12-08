import { describe, expect, it } from 'vitest';
import { GLADES_LANDS } from '@game/shared';
import { canopyProxy, GLADE_ISLAND } from './glades-view';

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
