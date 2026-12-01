import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, MoveMode, SWIM_DRAFT, TERRACE_PIT, TERRACE_POOL, terracePoolBands } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const id = room.addPlayer().id;
  const put = (x: number, z: number, y = 0) => {
    Object.assign(room.sim.players.get(id)!, { x, y, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  let seq = 0;
  /** Walks for `seconds` heading `yaw` (0 is north, -π/2 east). */
  const walk = (yaw: number, seconds: number) => {
    for (let i = 0; i < seconds * S; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }]);
      room.step();
    }
  };
  const me = () => room.sim.players.get(id)!;
  return { put, walk, me };
}

const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const NORTH = 0;
const P = TERRACE_POOL;
const bands = terracePoolBands();
/** The shallow end: the band after the treads. */
const shallow = bands[4]!;
const mid = (b: { west: number; east: number }) => (b.west + b.east) / 2;

describe('casino terrace pool', () => {
  it('steps down from the west end in risers a walker can take, to a shallow end and a deep end deep enough to swim', () => {
    let last = 0;
    // The treads and the shallow end (the steps down to the deep end are drops, as at the Beach Club).
    for (const b of bands.slice(0, 5)) {
      expect(last - b.top).toBeLessThan(0.3);
      last = b.top;
    }
    expect(P.surface - shallow.top).toBeLessThan(SWIM_DRAFT);
    expect(P.surface - TERRACE_PIT.floor).toBeGreaterThan(SWIM_DRAFT + 0.5);
  });

  it('walks down the treads into the shallow end, waist deep, and back up onto the terrace', () => {
    const { put, walk, me } = setup();
    put(TERRACE_PIT.west - 1.5, P.z);
    for (let i = 0; i < 60 && me().x < mid(shallow); i++) walk(EAST, 0.1);
    expect(me().y).toBeCloseTo(shallow.top, 1);
    expect(me().mode).toBeUndefined();
    for (let i = 0; i < 20 && me().x > TERRACE_PIT.west - 0.6; i++) walk(WEST, 0.5);
    expect(me().x).toBeLessThan(TERRACE_PIT.west);
    expect(me().y).toBeCloseTo(0, 1);
  });

  it('wades into the deep end and swims, then swims back and stands up in the shallows', () => {
    const { put, walk, me } = setup();
    put(mid(shallow), P.z, shallow.top);
    for (let i = 0; i < 60 && me().mode !== MoveMode.Swim; i++) walk(EAST, 0.1);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().y).toBeCloseTo(P.surface - SWIM_DRAFT, 2);
    // The pool's walls and the fire wall keep a swimmer in.
    walk(NORTH, 3);
    expect(me().z).toBeGreaterThan(TERRACE_PIT.north);
    for (let i = 0; i < 40 && me().mode === MoveMode.Swim; i++) walk(WEST, 0.5);
    expect(me().mode).toBeUndefined();
    expect(me().y).toBeLessThan(0);
  });

  it('walks off the south coping into the deep end and swims from where they meet the water', () => {
    const { put, walk, me } = setup();
    put(P.x + 6, TERRACE_PIT.south + 0.9);
    for (let i = 0; i < 30 && me().mode !== MoveMode.Swim; i++) walk(NORTH, 0.1);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().z).toBeLessThan(TERRACE_PIT.south);
    expect(me().y).toBeCloseTo(P.surface - SWIM_DRAFT, 2);
  });
});
