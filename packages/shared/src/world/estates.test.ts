import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { SIDEWALK } from './mainland';
import { CITY } from './city';
import { GROUNDS_STATICS } from './estates';

beforeAll(() => initPhysics());

/** Walks player 1 from (x, z) towards (tx, tz) for up to `seconds`, re-aiming each tick; returns where they stopped. */
function walk(sim: Simulation, x: number, z: number, tx: number, tz: number, seconds: number): { x: number; z: number } {
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.physics.placeCharacter(1, x, 0, z);
  let seq = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const p = sim.players.get(1)!;
    if (Math.hypot(tx - p.x, tz - p.z) < 0.5) break;
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(tx - p.x), -(tz - p.z)), buttons: 0 }, TICK_DT);
  }
  const p = sim.players.get(1)!;
  return { x: p.x, z: p.z };
}

describe('Lantern Point estate grounds', () => {
  it('keep every hedge, pier, pool and pot off the roads, the sidewalks and the buildings', () => {
    for (const b of GROUNDS_STATICS) {
      for (const r of CITY.roads) {
        const half = r.width / 2 + SIDEWALK;
        const across = r.axis === 'ns' ? Math.abs(b.x - r.at) - b.hx : Math.abs(b.z - r.at) - b.hz;
        const along = r.axis === 'ns' ? b.z + b.hz > r.from && b.z - b.hz < r.to : b.x + b.hx > r.from && b.x - b.hx < r.to;
        if (along) expect(across, `${JSON.stringify(b)} on the ${r.axis} road at ${r.at}`).toBeGreaterThanOrEqual(half - 1e-6);
      }
      for (const f of CITY.buildings) {
        const apart = Math.abs(b.x - f.x) >= b.hx + f.w / 2 || Math.abs(b.z - f.z) >= b.hz + f.d / 2;
        expect(apart, `${JSON.stringify(b)} inside ${f.id}`).toBe(true);
      }
    }
  });

  it('leave a straight walk from the gate to the estate door the heist uses', () => {
    const sim = new Simulation(CITY);
    // Casa Luma: from the middle street's sidewalk, through the north gate, round the motor court's fountain,
    // then west through the entrance door (x -25, z -411.2..-408.2) into the great room.
    const court = walk(sim, -17, -432, -21.8, -418, 12);
    expect(Math.hypot(court.x + 21.8, court.z + 418)).toBeLessThan(0.6);
    const door = walk(sim, court.x, court.z, -22.4, -409.7, 8);
    expect(Math.hypot(door.x + 22.4, door.z + 409.7)).toBeLessThan(0.6);
    const inside = walk(sim, door.x, door.z, -28, -409.7, 6);
    expect(Math.hypot(inside.x + 28, inside.z + 409.7)).toBeLessThan(0.6);
    sim.dispose();
  });

  it('stop a player at Casa Luma\'s street wall, clear of the gate', () => {
    const sim = new Simulation(CITY);
    // South from the middle street's sidewalk into the travertine wall along the lot's north edge (z -429).
    const stopped = walk(sim, -40, -432, -40, -424, 5);
    expect(stopped.z).toBeLessThan(-429);
    sim.dispose();
  });
});
