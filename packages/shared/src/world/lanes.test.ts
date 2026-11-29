import { describe, expect, it } from 'vitest';
import { buildLanes, signalLight, SIGNAL_CYCLE, turnPose } from './lanes';
import { MAINLAND } from './mainland';

const lanes = buildLanes(MAINLAND);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe('lane graph', () => {
  it('splits every road into two right-hand lanes inside the map', () => {
    const { west, east, north, south } = MAINLAND.bounds;
    // 3 avenues cross 4 streets: each avenue lane has 5 runs, each street lane 4; two directions each.
    expect(lanes.length).toBe(3 * 2 * 5 + 4 * 2 * 4);
    for (const l of lanes) {
      for (const [x, z] of [[l.ax, l.az], [l.bx, l.bz]] as const) {
        expect(x).toBeGreaterThanOrEqual(west);
        expect(x).toBeLessThanOrEqual(east);
        expect(z).toBeGreaterThanOrEqual(north);
        expect(z).toBeLessThanOrEqual(south);
      }
      // The driver's right is (-dz, dx): the lane sits that side of its road's centre line.
      const road = MAINLAND.roads.find((r) => (r.axis === 'ns' ? Math.abs(l.ax - r.at) === 2.5 && l.dx === 0 : Math.abs(l.az - r.at) === 2.5 && l.dz === 0))!;
      const off = road.axis === 'ns' ? l.ax - road.at : l.az - road.at;
      expect(Math.sign(off)).toBe(road.axis === 'ns' ? Math.sign(-l.dz) : Math.sign(l.dx));
    }
  });

  it('gives each stop line a straight, left and right turn that join up smoothly', () => {
    for (const l of lanes) {
      if (!l.turns.length) continue;
      expect(l.turns.map((t) => t.kind).sort()).toEqual(['left', 'right', 'straight']);
      for (const t of l.turns) {
        const to = lanes[t.to]!;
        const start = turnPose(t, 0);
        const end = turnPose(t, t.length);
        expect(Math.hypot(start.x - l.bx, start.z - l.bz)).toBeLessThan(1e-6);
        expect(Math.hypot(end.x - to.ax, end.z - to.az)).toBeLessThan(1e-6);
        expect(Math.abs(wrap(start.yaw - l.yaw))).toBeLessThan(1e-6);
        expect(Math.abs(wrap(end.yaw - to.yaw))).toBeLessThan(1e-6);
      }
      const len = (k: string) => l.turns.find((t) => t.kind === k)!.length;
      // Right turns hug the near corner; left turns swing across the box.
      expect(len('right')).toBeLessThan(len('straight'));
      expect(len('left')).toBeGreaterThan(len('right'));
      // Turning right from heading (dx, dz) leaves along (-dz, dx).
      const right = lanes[l.turns.find((t) => t.kind === 'right')!.to]!;
      expect([right.dx, right.dz]).toEqual([-l.dz + 0, l.dx + 0]);
    }
  });

  it('marks lanes that start at the map edge as entries and ends map-edge lanes with no turns', () => {
    expect(lanes.filter((l) => l.entry).length).toBe(7 * 2);
    expect(lanes.filter((l) => !l.turns.length).length).toBe(7 * 2);
  });
});

describe('signals', () => {
  it('cycles green, amber, red, and never shows both groups green or amber at once', () => {
    expect(signalLight(0, 0)).toBe('green');
    expect(signalLight(0, 12.5)).toBe('amber');
    expect(signalLight(0, 16)).toBe('red');
    for (let t = 0; t < SIGNAL_CYCLE * 2; t += 0.25) {
      const a = signalLight(0, t);
      const b = signalLight(1, t);
      expect(a !== 'red' && b !== 'red').toBe(false);
    }
  });
});
