import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LANE_ARROW, inboundSide, laneArrow } from './block-view';
import { buildLanes, CITY, MAINLAND, STRIP_ROADS } from '@game/shared';

function faceNormals(g: THREE.BufferGeometry): number[] {
  const p = g.getAttribute('position');
  const idx = g.getIndex()!.array;
  const ys: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t]!, idx[t + 1]!, idx[t + 2]!].map((i) => new THREE.Vector3().fromBufferAttribute(p, i));
    ys.push(new THREE.Vector3().crossVectors(b!.clone().sub(a!), c!.clone().sub(a!)).normalize().y);
  }
  return ys;
}

describe('laneArrow', () => {
  for (const axis of ['ns', 'ew'] as const) {
    for (const dir of [1, -1] as const) {
      it(`faces up and points ${dir > 0 ? '+' : '-'}${axis}`, () => {
        const g = laneArrow(axis, 10, 50, dir, new THREE.Color(1, 1, 1));
        for (const y of faceNormals(g)) expect(y).toBeCloseTo(1, 5);
        const p = g.getAttribute('position');
        const along = (i: number) => (axis === 'ns' ? p.getZ(i) : p.getX(i));
        // Vertex 5 is the head's tip: the furthest point the way the arrow runs.
        expect(along(5)).toBe(50);
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < p.count; i++) { min = Math.min(min, along(i) * dir); max = Math.max(max, along(i) * dir); }
        expect(max).toBe(50 * dir);
        expect(max - min).toBeCloseTo(LANE_ARROW.length, 5);
      });
    }
  }
});

describe('inboundSide', () => {
  it('puts arrows and stop lines in the lane traffic really uses to approach each end', () => {
    // The mainland's grid, and the Strip's on Isla Larga's north end (drawn by the same buildStreets).
    for (const [lanes, roads] of [[buildLanes(MAINLAND), MAINLAND.roads], [buildLanes(CITY), STRIP_ROADS]] as const) for (const road of roads) {
      for (const dir of [1, -1] as const) {
        const side = inboundSide(road.axis, dir);
        const offset = road.laneOffset ?? road.width / 4;
        // Traffic approaching the end where dir applies heads -dir along the axis.
        const found = lanes.some((l) => {
          const [heading, across, centre] = road.axis === 'ns' ? [l.dz, l.ax, road.at] : [l.dx, l.az, road.at];
          return heading === -dir && Math.abs(across - (centre + side * offset)) < 0.01;
        });
        expect(found, `${road.axis} ${road.at} dir ${dir}`).toBe(true);
      }
    }
  });
});
