import { beforeAll, describe, expect, it } from 'vitest';
import { BAR_ENDS, CLUB_CAST, CLUB_DECK, CLUB_POOL, CLUB_POOL_SURFACE, CLUB_STAGE, guestAt, initPhysics, MoveMode, POOL_TREADS, poolBands, SWIM_DRAFT } from '@game/shared';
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
  return { room, id, put, walk, me };
}

describe('Beach Club', () => {
  it('a player walks straight onto the deck from the sand, through the gateway', () => {
    const { put, walk, me } = setup();
    put(40.2, -195.3);
    walk(-Math.PI / 2, 2.5);
    expect(me().x).toBeGreaterThan(CLUB_DECK.x - CLUB_DECK.w / 2 + 0.5);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
  });

  it('the deck is a step up: on and off it anywhere along its edge', () => {
    const { put, walk, me } = setup();
    put(40.2, -206);
    walk(-Math.PI / 2, 2.5);
    expect(me().x).toBeGreaterThan(CLUB_DECK.x - CLUB_DECK.w / 2 + 1);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
    walk(Math.PI / 2, 3);
    expect(me().x).toBeLessThan(CLUB_DECK.x - CLUB_DECK.w / 2 - 1);
    expect(me().y).toBeCloseTo(0, 2);
    expect(me().mode).toBeUndefined();
  });

  /** The middle of the pool's shallow end, past the entry steps. */
  const shallow = () => poolBands()[POOL_TREADS]!;

  it('walks down the steps into the shallow end, waist deep, and up again onto the dance floor', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x, CLUB_POOL.z - CLUB_POOL.d / 2 - 1.5, CLUB_DECK.y);
    for (let i = 0; i < 40 && me().z < (shallow().north + shallow().south) / 2; i++) walk(Math.PI, 0.1);
    expect(me().y).toBeCloseTo(shallow().top, 1);
    expect(me().mode).toBeUndefined();
    // North, up the treads and out onto the dance floor.
    for (let i = 0; i < 10 && me().z > CLUB_POOL.z - CLUB_POOL.d / 2 - 0.5; i++) walk(0, 0.5);
    expect(me().z).toBeLessThan(CLUB_POOL.z - CLUB_POOL.d / 2);
    expect(me().z).toBeGreaterThan(CLUB_STAGE.z + CLUB_STAGE.d / 2);
    expect(me().y).toBeCloseTo(CLUB_DECK.y, 1);
  });

  it('wades through the shallow end slower than walking on the sand', () => {
    const deck = setup();
    deck.put(40.5, -191, 0);
    deck.walk(Math.PI / 2, 1);
    const pool = setup();
    pool.put(CLUB_POOL.x + 2.5, (shallow().north + shallow().south) / 2, shallow().top);
    pool.walk(Math.PI / 2, 1);
    const onSand = 40.5 - deck.me().x;
    const inPool = CLUB_POOL.x + 2.5 - pool.me().x;
    expect(inPool).toBeGreaterThan(0.3);
    expect(inPool).toBeLessThan(onSand * 0.75);
  });

  it('wades from the shallow end into the deep end and swims, then swims back and stands up in the shallows', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x, (shallow().north + shallow().south) / 2, shallow().top);
    walk(Math.PI, 2.5);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 2);
    expect(me().z).toBeLessThan(CLUB_POOL.z + CLUB_POOL.d / 2); // the pool's walls keep a swimmer in
    // Back north: standing again in the shallow end.
    for (let i = 0; i < 20 && me().mode === MoveMode.Swim; i++) walk(0, 0.5);
    expect(me().mode).toBeUndefined();
    expect(me().y).toBeCloseTo(shallow().top, 2);
  });

  it('walks off the side of the pool into the deep end and swims from where they meet the water', () => {
    const { put, walk, me } = setup();
    put(CLUB_POOL.x - CLUB_POOL.w / 2 - 1, CLUB_POOL.z + 2.5, CLUB_DECK.y);
    for (let i = 0; i < 30 && me().mode !== MoveMode.Swim; i++) walk(-Math.PI / 2, 0.1);
    expect(me().mode).toBe(MoveMode.Swim);
    expect(me().x).toBeGreaterThan(CLUB_POOL.x - CLUB_POOL.w / 2);
    expect(me().y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 2);
  });

  it('the cast stand on the deck, and the guests walk to the ends of the bar and back on the world clock', () => {
    const { room } = setup();
    const ids = room.beachClub!.castIds();
    expect(ids.every((i) => i > 0)).toBe(true);
    const peds = () => new Map(room.peds.snapshot().map((p) => [p.id, p]));
    const dj = peds().get(ids[1]!)!;
    expect(dj.y).toBeCloseTo(CLUB_DECK.y + CLUB_STAGE.rise, 5);
    expect(peds().get(ids[0]!)!.y).toBeCloseTo(CLUB_DECK.y, 5);
    // Paz is at the bar 35 s into the cycle.
    for (let i = 0; i < 36 * S; i++) room.step();
    const paz = peds().get(ids[2]!)!;
    const at = guestAt(0, room.tick / S);
    expect(Math.hypot(paz.x - at.x, paz.z - at.z)).toBeLessThan(0.01);
    expect(Math.hypot(paz.x - BAR_ENDS[0].x, paz.z - BAR_ENDS[0].z)).toBeLessThan(0.05);
  });

  it('a hurt cast member is replaced a minute later', () => {
    const { room } = setup();
    const bar = room.beachClub!.castIds()[0]!;
    room.peds.damage(bar, 1000, room.tick);
    room.step();
    expect(room.beachClub!.castIds()[0]).toBe(0);
    for (let i = 0; i < 61 * S; i++) room.step();
    const next = room.beachClub!.castIds()[0]!;
    expect(next).toBeGreaterThan(0);
    expect(next).not.toBe(bar);
    const p = room.peds.snapshot().find((q) => q.id === next)!;
    expect([p.x, p.z]).toEqual([CLUB_CAST[0].x, CLUB_CAST[0].z]);
  });
});
