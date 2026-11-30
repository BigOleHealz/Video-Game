import { beforeAll, describe, expect, it } from 'vitest';
import { createBoat, initPhysics, LEAF_OPEN, LeafPhase, MIN_CLOSED_TICKS, PHASE_TICKS, VehicleModel } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('the room\'s drawbridges', () => {
  it('open on their staggered schedule, the leaves up in the simulation, and the second some time after the first', () => {
    const room = new Room();
    const [first, second] = room.sim.bridgeStates.map((s) => s.since + PHASE_TICKS[LeafPhase.Closed]);
    expect(second! - first!).toBeGreaterThan(30 * 60);
    // Skip to just before the first opens.
    for (const s of room.sim.bridgeStates) s.since -= first! - room.tick - 2;
    for (let i = 0; i < 4; i++) room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Warning);
    expect(room.sim.bridgeStates[1]!.phase).toBe(LeafPhase.Closed);
    for (let i = 0; i < PHASE_TICKS[LeafPhase.Warning] + PHASE_TICKS[LeafPhase.Raising] + 2; i++) room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Open);
    expect(room.sim.physics.bridgeAngles[0]).toBe(LEAF_OPEN);
    expect(room.sim.physics.bridgeAngles[1]).toBe(0);
    room.dispose();
  }, 20_000);

  it('opens early for the cruiser waiting at the opening', () => {
    const room = new Room();
    const b = room.sim.physics.bridges[0]!;
    room.sim.bridgeStates[0] = { phase: LeafPhase.Closed, since: room.tick - MIN_CLOSED_TICKS };
    room.sim.setVehicle(createBoat(60_000, b.x + 30, (b.openSouth + b.openNorth) / 2, Math.PI / 2, VehicleModel.Paloma));
    room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Warning);
    room.dispose();
  });

  it('stay down in a room that holds them (BRIDGES=0, for tests that walk the causeway)', () => {
    const room = new Room(undefined, { drawbridges: false });
    for (const s of room.sim.bridgeStates) s.since -= PHASE_TICKS[LeafPhase.Closed];
    for (let i = 0; i < 30; i++) room.step();
    expect(room.sim.bridgeStates.every((s) => s.phase === LeafPhase.Closed)).toBe(true);
    expect(room.sim.physics.bridgeAngles.every((a) => a === 0)).toBe(true);
    room.dispose();
  }, 20_000);
});
