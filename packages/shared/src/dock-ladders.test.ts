import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { MoveMode } from './movement';
import type { InputCommand } from './input';
import { LADDER_CLIMB_TICKS, LADDER_STAND_OUT, SWIM_REST_Y } from './swim';
import { CITY } from './world/city';
import { dockLadders, type DockLadder } from './world/dock-ladders';
import { onLand } from './world/block';

beforeAll(() => initPhysics());

/** Camera-relative stick for a world direction with the camera at yaw 0 (forward is -z). */
const toward = (dx: number, dz: number): Omit<InputCommand, 'seq'> => ({ moveX: dx, moveZ: dz, yaw: 0, buttons: 0 });

function swimmerOff(l: DockLadder, out: number, across = 0) {
  const sim = new Simulation(CITY);
  const x = l.x + l.nx * out + l.nz * across;
  const z = l.z + l.nz * out - l.nx * across;
  sim.setPlayer(1, { x, y: SWIM_REST_Y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run };
}

describe('dock boarding ladders', () => {
  const ladders = dockLadders(CITY.lands);

  it('stand at the ends and tips of the docks, over water', () => {
    expect(ladders.length).toBeGreaterThanOrEqual(4);
    for (const l of ladders) {
      expect(onLand(CITY, l.x - l.nx * 0.3, l.z - l.nz * 0.3)).toBe(true);
      expect(onLand(CITY, l.x + l.nx * 0.6, l.z + l.nz * 0.6)).toBe(false);
    }
  });

  it('a swimmer who swims into one climbs straight up it, no push or button, and steps onto the deck', () => {
    for (const l of ladders) {
      const { sim, run } = swimmerOff(l, 2.2, 0.2);
      let p = sim.players.get(1)!;
      let mountedAt = -1;
      for (let i = 0; i < 60 && mountedAt < 0; i++) {
        p = run(toward(-l.nx, -l.nz));
        if (p.mode === MoveMode.Climb) mountedAt = i;
      }
      expect(mountedAt, `ladder at ${l.x},${l.z}`).toBeGreaterThanOrEqual(0);
      // Lined up on the ladder, then up it with no jumps.
      let prev = { x: p.x, y: p.y, z: p.z };
      for (let i = 0; i < LADDER_CLIMB_TICKS && p.mode === MoveMode.Climb; i++) {
        p = run(toward(0, 0));
        expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.15);
        expect(p.y - prev.y).toBeLessThan(0.12);
        prev = { x: p.x, y: p.y, z: p.z };
      }
      expect(p.mode ?? 0).toBe(0);
      expect(p.y).toBe(0);
      expect(onLand(CITY, p.x, p.z)).toBe(true);
      expect(Math.abs((p.x - l.x) * l.nz - (p.z - l.z) * l.nx)).toBeLessThan(0.05);
      sim.dispose();
    }
  });

  it("isn't grabbed by a swimmer going along the dock past it", () => {
    const l = ladders[0]!;
    const { sim, run } = swimmerOff(l, LADDER_STAND_OUT + 0.4, -2);
    let climbed = false;
    // Along the edge (the ladder's across direction), a touch toward the deck.
    for (let i = 0; i < 60; i++) climbed ||= run(toward(l.nz - l.nx * 0.3, -l.nx - l.nz * 0.3)).mode === MoveMode.Climb;
    expect(climbed).toBe(false);
    sim.dispose();
  });
});
