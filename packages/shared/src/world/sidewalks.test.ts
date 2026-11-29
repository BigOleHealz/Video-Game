import { describe, expect, it } from 'vitest';
import { buildSidewalks } from './sidewalks';
import { MAINLAND } from './mainland';

const nodes = buildSidewalks(MAINLAND);

describe('sidewalk graph', () => {
  it('puts a node on each corner of the mainland intersections, on the sidewalk centre line', () => {
    // 12 intersections × 4 corners, minus any a building covers; plus the map-edge dead ends.
    const corners = nodes.filter((n) => n.edges.some((e) => e.cross !== undefined));
    expect(corners.length).toBe(48);
    for (const n of corners) {
      const nearNs = MAINLAND.roads.some((r) => r.axis === 'ns' && Math.abs(Math.abs(n.x - r.at) - 6.5) < 1e-6);
      const nearEw = MAINLAND.roads.some((r) => r.axis === 'ew' && Math.abs(Math.abs(n.z - r.at) - 6.5) < 1e-6);
      expect(nearNs && nearEw).toBe(true);
    }
  });

  it('is one connected network with symmetric edges and crosswalks tagged with the traffic they cross', () => {
    for (const n of nodes) {
      for (const e of n.edges) {
        const back = nodes[e.to]!.edges.find((b) => b.to === n.id);
        expect(back?.cross).toBe(e.cross);
        if (e.cross !== undefined) {
          const o = nodes[e.to]!;
          // Crossing an east-west road (z changes) waits on group 1; a north-south road on group 0.
          expect(e.cross).toBe(Math.abs(o.z - n.z) > Math.abs(o.x - n.x) ? 1 : 0);
        }
      }
    }
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
      for (const e of nodes[queue.pop()!]!.edges) {
        if (seen.has(e.to)) continue;
        seen.add(e.to);
        queue.push(e.to);
      }
    }
    expect(seen.size).toBe(nodes.length);
  });

  it('keeps every node out of the buildings and inside the map', () => {
    const { west, east, north, south } = MAINLAND.bounds;
    for (const n of nodes) {
      expect(n.x > west && n.x < east && n.z > north && n.z < south).toBe(true);
      for (const b of MAINLAND.buildings) expect(Math.abs(n.x - b.x) < b.w / 2 && Math.abs(n.z - b.z) < b.d / 2).toBe(false);
    }
  });
});
