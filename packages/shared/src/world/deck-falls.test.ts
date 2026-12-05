import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { createVehicle } from '../vehicle';
import { viaductPose } from '../viaduct';
import { WATER_LEVEL } from '../water';
import { CITY } from './city';
import { PIER_XS, PYLONS } from './isla-highway';

beforeAll(() => initPhysics());

/**
 * Regression (2026-12-05): driven off the side of the Isla Larga highway, a car hung level in the air beside the piers.
 * Off a viaduct's edge it never left the road: over the sea it drifted down at the sinking rate from the deck's height
 * (over land it dropped to the ground in one tick). Now it goes over the edge under gravity, noses down, and hits the
 * water hard (a slam, as hard as the drop) before sinking.
 */
describe('a car off the edge of an elevated deck', () => {
  /** Spots just past every viaduct's edge, a car's length out, with a long drop under them and no other road near. */
  function edges(s: Simulation): { x: number; z: number; h: number; yaw: number; drop: number; sea: boolean }[] {
    const out: { x: number; z: number; h: number; yaw: number; drop: number; sea: boolean }[] = [];
    for (const v of CITY.viaducts ?? []) {
      const length = v.s[v.s.length - 1]!;
      for (let along = 60; along < length - 60; along += 240) {
        for (const side of [-1, 1] as const) {
          const p = viaductPose(v, along, side * (v.width / 2 + 1.2));
          // Clear of the piers and pylons (a falling car can meet those) and of any other deck at this height.
          if (PIER_XS.some((x) => Math.abs(x - p.x) < 12) || PYLONS.some((x) => Math.abs(x - p.x) < 25)) continue;
          const under = s.physics.carGround(p.x, p.z, p.h + 0.5).y;
          if (under > p.h - 6) continue;
          // Facing out over the edge: forward is (-sin yaw, -cos yaw), and right of travel along the points is (-dz, dx).
          const [nx, nz] = [-p.dz * side, p.dx * side];
          // Nor a slip road alongside, just below, that it would land on (an airport exit leaving the carriageway).
          if ([3, 6, 10, 15].some((d) => s.physics.carGround(p.x + nx * d, p.z + nz * d, p.h + 0.5).y > p.h - 6)) continue;
          out.push({ x: p.x, z: p.z, h: p.h, yaw: Math.atan2(-nx, -nz), drop: p.h - Math.max(under, WATER_LEVEL), sea: under < WATER_LEVEL - 1 });
        }
      }
    }
    return out;
  }

  it('falls under gravity from every deck, noses down, and splashes in hard or lands', () => {
    const s = new Simulation(CITY);
    const slams = new Map<number, number>();
    s.onSlam = (v, speed) => slams.set(v.id, Math.max(slams.get(v.id) ?? 0, speed));
    const spots = edges(s);
    // Both carriageways of the crossing and the airport ramps, over the sea and over Isla Larga.
    expect(spots.length).toBeGreaterThan(20);
    expect(spots.filter((p) => p.sea).length).toBeGreaterThan(10);
    let id = 900;
    for (const p of spots) {
      for (const speed of [4, 25]) {
        id++;
        s.setVehicle({ ...createVehicle(id, p.x, p.z, p.yaw), y: p.h });
        // Past the barrier at the deck's height (setVehicle puts a new car on the ground under it).
        const v = s.vehicles.get(id)!;
        v.y = Math.fround(p.h);
        v.speed = speed;
        s.physics.setBoxLevel(id, s.physics.carGround(p.x, p.z, p.h).y);
        const where = `${p.x.toFixed(0)},${p.z.toFixed(0)} +${p.h.toFixed(1)} at ${speed} m/s`;
        let nose = 0;
        let tilt = 0;
        for (let i = 0; i < 30; i++) stepOne(s, id);
        // A second on it has fallen as far as gravity takes it, not the sinking rate's few centimetres, even off a glancing
        // knock on a pier (unless it has already come down on a road under it: a ramp of the airport loop).
        if (Math.abs(v.y - s.physics.carGround(v.x, v.z, v.y).y) > 0.3) expect(v.y, where).toBeLessThan(p.h - 3);
        const floor = (): number => Math.max(WATER_LEVEL, s.physics.carGround(v.x, v.z, v.y).y);
        for (let i = 0; i < 30 * 8 && (v.vy !== undefined || v.y > floor() + 0.5); i++) {
          stepOne(s, id);
          nose = Math.max(nose, v.pitch);
          if (v.y > WATER_LEVEL) tilt = Math.max(tilt, Math.abs(v.pitch));
        }
        // Down in the water or on whatever is under it (the ground, a ramp below), well under the deck: within a car's
        // length of it (one that went in nose first can end up stood on its nose against the deck's side).
        expect(v.y, where).toBeLessThan(floor() + 2.5);
        expect(v.y, where).toBeLessThan(p.h - 4);
        // Crawling over the edge, its front wheels went first while the rear ones still held it up: it tipped forward
        // and went in nose first. Fast, it leaves flatter and turns slowly,
        // never end over end.
        if (speed < 10) expect(nose, where).toBeGreaterThan(0.5);
        else expect(tilt, where).toBeLessThan(1.5);
        // Into the sea from a height: a hard hit, as hard as the drop was long.
        if (p.sea && p.drop > 8) expect(slams.get(id) ?? 0, where).toBeGreaterThan(Math.sqrt(p.drop) * 2);
        s.removeVehicle(id);
      }
    }
    s.dispose();
  });
});

function stepOne(s: Simulation, id: number): void {
  s.driveAI(s.vehicles.get(id)!, { throttle: 0, steer: 0 }, TICK_DT);
}
