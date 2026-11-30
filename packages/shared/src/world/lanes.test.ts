import { describe, expect, it } from 'vitest';
import { buildLanes, routableLanes, signalLight, SIGNAL_CYCLE, turnPose } from './lanes';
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

describe('road network', () => {
  const routable = routableLanes(lanes);

  it('leaves out every lane that runs off the map into the bay, and keeps every junction lane', () => {
    for (const l of lanes) {
      const deadEnd = !l.turns.length;
      if (deadEnd) expect(routable[l.id]).toBe(false);
      // Lanes between two junctions are all part of the network.
      if (!deadEnd && !l.entry) expect(routable[l.id]).toBe(true);
      // Every routable lane has a way on that stays routable: no driving into a dead end.
      if (routable[l.id]) expect(l.turns.some((t) => routable[t.to])).toBe(true);
    }
  });

  it('is one closed loop network: from any lane a driver can reach every other', () => {
    const inner = lanes.filter((l) => routable[l.id] && !l.entry);
    const reach = (from: number): Set<number> => {
      const seen = new Set([from]);
      const queue = [from];
      while (queue.length) for (const t of lanes[queue.pop()!]!.turns) if (routable[t.to] && !seen.has(t.to)) { seen.add(t.to); queue.push(t.to); }
      return seen;
    };
    for (const l of inner) expect([...reach(l.id)].filter((id) => !lanes[id]!.entry).length).toBe(inner.length);
  });

  it('measures each turn: right turns are tighter than left turns', () => {
    for (const l of lanes) {
      for (const t of l.turns) {
        if (t.kind === 'straight') expect(t.radius).toBe(Infinity);
        else expect(t.radius).toBeGreaterThan(2);
      }
      const right = l.turns.find((t) => t.kind === 'right');
      const left = l.turns.find((t) => t.kind === 'left');
      if (right && left) expect(right.radius).toBeLessThan(left.radius);
    }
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
