import { beforeAll, describe, expect, it } from 'vitest';
import { aimRay, BIRD_RESTOCK_TICKS, BIRD_STATE_TYPE, birdKey, BirdKind, birdPose, Buttons, CITY, FLOCKS, initPhysics, isWader, liveScare, MAX_HEALTH, SCARE_TICKS, TICK_HZ, type BirdStateMessage, type InputCommand } from '@game/shared';
import { Birds } from './birds';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A shooter on the mainland's seawall below the bay flock, and a way to fire at a point as their client drew it. */
function setup() {
  const room = new Room(CITY, { police: false });
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x: 30, y: 0, z: -58, vx: 0, vz: 0, yaw: Math.PI, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const fireAt = (tx: number, ty: number, tz: number) => {
    const p = room.sim.players.get(id)!;
    // Aim from where the ray will start (over the shoulder), refined once since the start moves with the yaw.
    let yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
    let pitch = 0;
    for (let k = 0; k < 3; k++) {
      const r = aimRay(p.x, p.y, p.z, yaw, pitch);
      yaw = Math.atan2(-(tx - r.ox), -(tz - r.oz));
      pitch = Math.atan2(ty - r.oy, Math.hypot(tx - r.ox, tz - r.oz));
    }
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, buttons: Buttons.Fire, view: room.tick + 1 } satisfies InputCommand]);
    room.step();
  };
  return { room, id, fireAt };
}

/** A bird of the bay flock that is flying, high and in range of the seawall at the next tick. */
function flyingBird(room: Room) {
  const flock = FLOCKS[0]!;
  for (let i = 0; i < flock.count; i++) {
    const pose = birdPose(flock, i, (room.tick + 1) / TICK_HZ);
    const d = Math.hypot(pose.x - 30, pose.z + 58);
    if (!pose.perched && pose.y > 4 && d < 45) return { i, pose };
  }
  return null;
}

describe('Birds', () => {
  it('a shot bird bursts: it is down for everyone until the restock, and the flock scatters', () => {
    const { room, fireAt } = setup();
    let target = flyingBird(room);
    for (let n = 0; !target && n < 3000; n++) {
      room.step();
      target = flyingBird(room);
    }
    expect(target).not.toBeNull();
    const sent: BirdStateMessage[] = [];
    room.birds.flush(room.players.keys(), (_, m) => sent.push(structuredClone(m)));
    fireAt(target!.pose.x, target!.pose.y, target!.pose.z);
    const key = birdKey(0, target!.i);
    expect(room.birds.isDown(key, room.tick)).toBe(true);
    room.birds.flush(room.players.keys(), (_, m) => sent.push(structuredClone(m)));
    const last = sent.at(-1)!;
    expect(last.type).toBe(BIRD_STATE_TYPE);
    expect(last.down.map((d) => d.key)).toEqual([key]);
    expect(last.scares[0]).not.toBeNull();
    for (let n = 0; n < BIRD_RESTOCK_TICKS; n++) room.step();
    expect(room.birds.isDown(key, room.tick)).toBe(false);
  });

  it('a shot that misses scares the flock near it, and only that one', () => {
    const { room, fireAt } = setup();
    fireAt(30, 30, -120);
    const state = room.birds.state();
    expect(state.scares[0]).not.toBeNull();
    expect(state.scares[4]).toBeNull();
    expect(state.down).toEqual([]);
    for (let n = 0; n < SCARE_TICKS + 1; n++) room.step();
    expect(room.birds.state().scares[0]).toBeNull();
  });

  it('sends a newcomer the birds once, and everyone again only when they change', () => {
    const birds = new Birds();
    const sent: number[] = [];
    birds.flush([1], (id) => sent.push(id));
    birds.join(2);
    birds.flush([1, 2], (id) => sent.push(id));
    birds.flush([1, 2], (id) => sent.push(id));
    birds.alarm(FLOCKS[2]!.x, FLOCKS[2]!.z, 50);
    birds.flush([1, 2], (id) => sent.push(id));
    expect(sent).toEqual([1, 2, 1, 2]);
  });

  it('traces a shot through every flock in well under a millisecond', () => {
    const birds = new Birds();
    const t0 = performance.now();
    for (let n = 0; n < 200; n++) birds.trace({ ox: 30, oy: 1.4, oz: -58, dx: 0, dy: 0.2, dz: -0.98 }, 300, 9000 + n);
    expect((performance.now() - t0) / 200).toBeLessThan(0.5);
  });
});

describe('wading birds', () => {
  // The last egret flock: the room passes its players as an iterator, which once ran dry on the first flock.
  const f = FLOCKS.findLastIndex((fl) => fl.kind === BirdKind.Egret);
  const flock = FLOCKS[f]!;
  const at = (tick: number) => birdPose(flock, 0, tick / TICK_HZ);

  it('flush when someone wades up to them, not while they keep their distance', () => {
    const birds = new Birds();
    const tick = 600 * TICK_HZ;
    const b = at(tick);
    // 25 m off, out from the flock's middle (so no other bird of it is nearer).
    const [ox, oz] = [b.x - flock.x, b.z - flock.z];
    const len = Math.hypot(ox, oz) || 1;
    birds.disturb([{ x: b.x + (ox / len) * 25, z: b.z + (oz / len) * 25, vehicle: 0 }], tick);
    expect(birds.state().scares[f]).toBeNull();
    birds.disturb([{ x: b.x + 8, z: b.z, vehicle: 0 }], tick);
    expect(birds.state().scares[f]).toMatchObject({ tick, x: b.x + 8, z: b.z });
    // Only that flock.
    expect(birds.state().scares.filter(Boolean)).toHaveLength(1);
    expect(isWader(flock.kind)).toBe(true);
  });

  it('flush at a boat from farther off', () => {
    const birds = new Birds();
    const tick = 600 * TICK_HZ;
    const b = at(tick);
    birds.disturb([{ x: b.x + 25, z: b.z, vehicle: 7 }], tick);
    expect(birds.state().scares[f]).not.toBeNull();
  });

  it('flush in a room when a player walks up', () => {
    const room = new Room(CITY, { police: false });
    const id = room.addPlayer().id;
    const b = at(room.tick + 1);
    room.sim.setPlayer(id, { x: b.x + 6, y: b.y, z: b.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let k = 0; k < 8; k++) room.step();
    expect(liveScare(room.birds.state().scares[f], room.tick, flock)).not.toBeNull();
  });
});

