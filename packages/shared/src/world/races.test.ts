import { describe, expect, it } from 'vitest';
import { crossedGate } from '../gate';
import { onLand } from './block';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { gatesToTake, RACE_ROUTES, routeGates, routesIn, startGate, type RaceRoute } from './races';

/** Is (x, z) on a road of the layout (a road is its centre line ±5 m)? */
const onRoad = (x: number, z: number): boolean => CITY_WITH_BASE.roads.some((r) => (r.axis === 'ns' ? Math.abs(x - r.at) <= r.width / 2 && z >= r.from && z <= r.to : Math.abs(z - r.at) <= r.width / 2 && x >= r.from && x <= r.to));

describe('race routes', () => {
  it('each room has the routes whose land it has', () => {
    expect(routesIn(CITY.lands).map((r) => r.id)).toEqual(['harbor-loop', 'bay-dash']);
    expect(routesIn(CITY_WITH_BASE.lands)).toHaveLength(RACE_ROUTES.length);
    expect(new Set(RACE_ROUTES.map((r) => r.id)).size).toBe(RACE_ROUTES.length);
  });

  it('every route is a ring of gates, each facing the next, ending at the start line', () => {
    for (const r of RACE_ROUTES) {
      const gates = routeGates(r);
      expect(gates, r.id).toHaveLength(r.waypoints.length);
      expect(gates[gates.length - 1]).toMatchObject({ x: r.waypoints[0]!.x, z: r.waypoints[0]!.z });
      for (const g of gates) expect(Math.hypot(g.nx, g.ny, g.nz)).toBeCloseTo(1, 6);
      expect(gatesToTake(r)).toBe(gates.length * r.laps);
      // The start line faces on towards the first gate.
      const s = startGate(r);
      expect(s).toEqual(gates[gates.length - 1]);
      expect(s.nx * (gates[0]!.x - s.x) + s.nz * (gates[0]!.z - s.z) + s.ny * (gates[0]!.y - s.y)).toBeGreaterThan(0);
    }
  });

  it('a body going round the ring in order takes every gate, and one going round backwards takes none', () => {
    for (const r of RACE_ROUTES) {
      const gates = routeGates(r);
      const pts = [r.waypoints[0]!, ...r.waypoints.slice(1), r.waypoints[0]!];
      let next = 0;
      for (let i = 1; i < pts.length; i++) if (next < gates.length && crossedGate({ x: pts[i - 1]!.x, y: pts[i - 1]!.y, z: pts[i - 1]!.z }, { x: pts[i]!.x + (pts[i]!.x - pts[i - 1]!.x) * 0.01, y: pts[i]!.y, z: pts[i]!.z + (pts[i]!.z - pts[i - 1]!.z) * 0.01 }, gates[next]!)) next++;
      expect(next, r.id).toBe(gates.length);
      const back = [...pts].reverse();
      let wrong = 0;
      for (let i = 1; i < back.length; i++) if (crossedGate({ x: back[i - 1]!.x, y: back[i - 1]!.y, z: back[i - 1]!.z }, { x: back[i]!.x, y: back[i]!.y, z: back[i]!.z }, gates[wrong % gates.length]!)) wrong++;
      expect(wrong, `${r.id} backwards`).toBe(0);
    }
  });

  const kind = (c: RaceRoute['class']) => RACE_ROUTES.filter((r) => r.class === c);

  it('car routes run on roads, and consecutive gates share a road', () => {
    for (const r of kind('car')) {
      for (const p of r.waypoints) expect(onRoad(p.x, p.z), `${r.id} ${p.x},${p.z}`).toBe(true);
      for (let i = 0; i < r.waypoints.length; i++) {
        const a = r.waypoints[i]!;
        const b = r.waypoints[(i + 1) % r.waypoints.length]!;
        expect(a.x === b.x || a.z === b.z, `${r.id} leg ${i} runs along one road`).toBe(true);
      }
    }
  });

  it('boat routes are on the water, clear of the shore and the causeway', () => {
    for (const r of kind('boat')) {
      for (const p of r.waypoints) {
        expect(onLand(CITY, p.x, p.z, 0), `${r.id} ${p.x},${p.z} is water`).toBe(false);
        // 12 m of water round each ring.
        for (const [dx, dz] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) expect(onLand(CITY, p.x + dx!, p.z + dz!, 0), `${r.id} ${p.x},${p.z} clear`).toBe(false);
      }
    }
  });

  it('air routes clear every building by 20 m, and its start is on the ground', () => {
    for (const r of kind('air')) {
      for (const p of r.waypoints.slice(1)) {
        for (const b of CITY_WITH_BASE.buildings) {
          const inside = Math.abs(p.x - b.x) <= b.w / 2 + p.radius && Math.abs(p.z - b.z) <= b.d / 2 + p.radius;
          if (inside) expect(p.y - p.radius, `${r.id} over ${b.id}`).toBeGreaterThan(b.h + 20);
        }
      }
      expect(r.waypoints[0]!.y).toBeLessThan(10);
      expect(onLand(CITY_WITH_BASE, r.waypoints[0]!.x, r.waypoints[0]!.z)).toBe(true);
    }
  });
});
