import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, MAX_HEALTH, PARK_RAILS, RIDE_SPOTS, SkateCall, TRICKS, Trick, type SkateRunMessage } from '@game/shared';
import { Room } from './room';
import { JAM_TICKS, RIDE_RETURN_TICKS, SKATE_PRIZE_CAP } from './skate-park';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const id = room.addPlayer().id;
  let seq = 0;
  const input = (moveZ: number, buttons = 0, moveX = 0) => {
    room.receiveInputs(id, [{ seq: ++seq, moveX, moveZ, yaw: 0, buttons }]);
    room.step();
  };
  const me = () => room.sim.players.get(id)!;
  /** Stands beside a racked ride and gets on. */
  const board = (index = 0, x?: number, z?: number) => {
    const spot = RIDE_SPOTS[index]!;
    const ride = room.sim.rides.get(index + 1)!;
    if (x !== undefined && z !== undefined) Object.assign(ride, { x, z });
    Object.assign(me(), { x: ride.x + 0.3, y: 0, z: ride.z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, ride.x + 0.3, 0, ride.z);
    input(0, Buttons.Use);
    return { spot, ride };
  };
  const runs: SkateRunMessage[] = [];
  const flush = () => room.skatePark!.flush((to, m) => to === id && runs.push(m));
  return { room, id, input, me, board, runs, flush };
}

describe('Harbor Key Skate Park', () => {
  it('racks the boards and bikes; taking one tells everyone, and the rider rides', () => {
    const { room, board, me, input, id } = setup();
    expect(room.skatePark!.takeRides(true)).toHaveLength(RIDE_SPOTS.length);
    room.skatePark!.takeRides();
    const { ride } = board(0, 49, -158);
    expect(ride.rider).toBe(id);
    expect(room.skatePark!.takeRides()?.find((r) => r.id === ride.id)?.rider).toBe(id);
    expect(room.skatePark!.takeRides()).toBeNull();
    for (let i = 0; i < 30; i++) input(-1);
    expect(me().speed).toBeGreaterThan(3);
    const snap = room.snapshotPlayers().find((p) => p.id === id)!;
    expect(snap).toMatchObject({ ride: ride.id });
    expect(snap.speed).toBe(me().speed);
  });

  it('a kickflip landed clean starts a run and banks its points; Fire never shoots on a board', () => {
    const { room, board, input, me, id, runs, flush } = setup();
    board(0, 49, -158);
    for (let i = 0; i < 20; i++) input(-1);
    input(-1, Buttons.Rise);
    input(0, Buttons.Fire);
    for (let i = 0; i < 30 && me().airborne; i++) input(0, Buttons.Fire);
    expect(room.combat.takeShots()).toHaveLength(0);
    const run = room.skatePark!.runOf(id)!;
    expect(run.score).toBe(TRICKS[Trick.Kickflip]!.points);
    flush();
    expect(runs.at(-1)).toMatchObject({ last: SkateCall.Kickflip, award: TRICKS[Trick.Kickflip]!.points, score: TRICKS[Trick.Kickflip]!.points });
    expect(runs.at(-1)!.left).toBeGreaterThan(440);
  });

  it('a grind banks 14 points a metre when the rider comes down off the bar', () => {
    const { room, board, input, me, id } = setup();
    const rail = PARK_RAILS[0]!;
    board(0, rail.x, -158);
    let from = 0;
    for (let i = 0; i < 300 && !(from && !me().grind && !me().airborne); i++) {
      input(me().grind ? 0 : -1);
      if (me().grind && !from) from = me().z;
    }
    expect(from).toBeLessThan(rail.south);
    const run = room.skatePark!.runOf(id)!;
    expect(run.score).toBe(Math.round((from - rail.north) * 14));
  });

  it('runs out after 45 s and pays for the score, capped', () => {
    const { room, board, input, me, id, runs, flush } = setup();
    board(0, 49, -158);
    for (let i = 0; i < 20; i++) input(-1);
    input(-1, Buttons.Rise);
    for (let i = 0; i < 30 && me().airborne; i++) input(0);
    expect(room.skatePark!.runOf(id)!.score).toBe(TRICKS[Trick.Ollie]!.points);
    // Pad the score, then stand still (still on the board, still in the park) until the clock runs out.
    (room.skatePark!.runOf(id) as { score: number }).score = 5000;
    for (let i = 0; i < JAM_TICKS; i++) input(0);
    flush();
    const last = runs.at(-1)!;
    expect(last).toMatchObject({ left: 0, last: SkateCall.Time, prize: SKATE_PRIZE_CAP, best: 5000 });
    expect(room.economy.cash(id)).toBe(SKATE_PRIZE_CAP);
  });

  it('getting off ends the run unpaid', () => {
    const { room, board, input, me, id } = setup();
    board(0, 49, -158);
    for (let i = 0; i < 20; i++) input(-1);
    input(-1, Buttons.Rise);
    for (let i = 0; i < 30 && me().airborne; i++) input(0);
    for (let i = 0; i < 40; i++) input(1);
    input(0, Buttons.Use);
    room.step();
    expect(room.skatePark!.runOf(id)).toMatchObject({ left: 0, last: SkateCall.Ended });
    expect(room.economy.cash(id)).toBe(0);
  });

  it('riding into the Beach Club deck at speed throws the rider: hurt, knocked down, the board where they fell', () => {
    const { room, board, input, me } = setup();
    const { ride } = board(0, 49, -178);
    for (let i = 0; i < 200 && me().ride; i++) input(-1);
    expect(me().ride).toBeUndefined();
    expect(me().down).toBe(true);
    expect(me().health).toBeLessThan(MAX_HEALTH);
    expect(ride.rider).toBe(0);
    expect(Math.hypot(ride.x - me().x, ride.z - me().z)).toBeLessThan(3);
    // Still down a moment later: no getting straight back on.
    input(0, Buttons.Use);
    expect(me().ride).toBeUndefined();
    void room;
  });

  it('a ride left lying about goes back to its rack', () => {
    const { room, board, input } = setup();
    const { spot, ride } = board(0, 49, -170);
    input(0, Buttons.Use);
    expect(ride.rider).toBe(0);
    expect(ride.z).not.toBe(spot.z);
    for (let i = 0; i <= RIDE_RETURN_TICKS; i++) room.step();
    expect([ride.x, ride.z]).toEqual([spot.x, spot.z]);
  });
});
