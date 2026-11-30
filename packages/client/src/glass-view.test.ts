import { describe, expect, it } from 'vitest';
import { CITY, GlassMap } from '@game/shared';
import { collapse, GLASS_FX, glassSpots, paneMiddle, paneVertices } from './glass-view';

const map = new GlassMap(CITY);

/** A pane's glass as the kit draws it: a quad 0.1 m in from the facade, set inside its cell. */
function quad(id: number): number[] {
  const r = map.rect(id)!;
  const at = (a: number, h: number) => [r.x + r.dx * a * r.width - r.nx * 0.1, r.y + h * r.height, r.z + r.dz * a * r.width - r.nz * 0.1];
  return [...at(0.2, 0.2), ...at(0.8, 0.2), ...at(0.8, 0.7), ...at(0.2, 0.7)];
}

describe('glass view', () => {
  const [a, b] = map.ids();

  it('finds each pane’s vertices in an indexed mesh and in a triangle soup', () => {
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const indexed = paneVertices(map, positions, 3, 0, index);
    expect([...indexed.get(a!)!].sort()).toEqual([0, 1, 2, 3]);
    expect([...indexed.get(b!)!].sort()).toEqual([4, 5, 6, 7]);
    // The same quads unrolled into an interleaved soup (stride 11, position first).
    const soup = new Float32Array(index.length * 11);
    index.forEach((v, i) => soup.set(positions.subarray(v * 3, v * 3 + 3), i * 11));
    const unrolled = paneVertices(map, soup, 11, 0, null);
    expect(unrolled.get(a!)!.length).toBe(6);
    expect(unrolled.get(b!)!.length).toBe(6);
  });

  it('collapsing a pane leaves its triangles with no area and its neighbour untouched', () => {
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const panes = paneVertices(map, positions, 3, 0, index);
    const before = positions.slice(12);
    collapse(positions, 3, 0, panes.get(a!)!);
    for (let i = 1; i < 4; i++) expect([...positions.subarray(i * 3, i * 3 + 3)]).toEqual([...positions.subarray(0, 3)]);
    expect([...positions.slice(12)]).toEqual([...before]);
  });

  it('ignores glass that is off every facade', () => {
    const far = new Float32Array([5000, 1, 5000, 5001, 1, 5000, 5001, 2, 5000]);
    expect(paneVertices(map, far, 3, 0, null).size).toBe(0);
  });

  it('groups a blast’s panes into a few sound spots, and a lone pane into one', () => {
    const m = paneMiddle(map.rect(a!)!);
    const near = map.panesNear(m.x, m.y, m.z, 9);
    expect(near.length).toBeGreaterThan(3);
    const spots = glassSpots(map, near);
    expect(spots.length).toBeLessThan(near.length);
    expect(spots.reduce((n, s) => n + s.panes, 0)).toBe(near.length);
    expect(glassSpots(map, [a!])).toEqual([{ ...m, panes: 1 }]);
  });

  it('throws fewer shards on cheaper tiers', () => {
    expect(GLASS_FX.low.maxShards).toBeLessThan(GLASS_FX.medium.maxShards);
    expect(GLASS_FX.medium.maxShards).toBeLessThan(GLASS_FX.high.maxShards);
    expect(GLASS_FX.low.shards).toBeLessThan(GLASS_FX.high.shards);
  });
});
