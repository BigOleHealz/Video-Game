import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, FISH, fishKey, fishPose, initPhysics, MAX_HEALTH, MoveMode, RESTOCK_TICKS, SCHOOLS, SPEAR_HEIGHT, SPEAR_RELOAD_TICKS, SpearHit, SWIM_REST_Y, TICK_HZ, WATER_LEVEL, type InputCommand, type SpearStateMessage } from '@game/shared';
import { Room } from './room';
import { Spearfishing } from './spearfish';

beforeAll(() => initPhysics());

/** A room with one diver holding still `depth` under floating at (x, z), and a way to aim and fire. */
function setup(x: number, z: number, depth = 1) {
  const room = new Room(CITY);
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x, y: SWIM_REST_Y - depth, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
  let seq = 0;
  const tick = (yaw = 0, pitch = 0, buttons = 0) => {
    // The client draws the tick the server is about to run (no lag in a test).
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, buttons, view: room.tick + 1 } satisfies InputCommand]);
    room.step();
  };
  /** Aim at a point and fire. */
  const fireAt = (tx: number, ty: number, tz: number) => {
    const p = room.sim.players.get(id)!;
    const dx = tx - p.x;
    const dy = ty - (p.y + SPEAR_HEIGHT);
    const dz = tz - p.z;
    tick(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), Buttons.Fire);
  };
  const sent: SpearStateMessage[] = [];
  const flush = () => room.spearfish.flush(room.players.keys(), (to, m) => to === id && sent.push(structuredClone(m)));
  return { room, id, tick, fireAt, sent, flush };
}

/** A fish of school `s` as it will be drawn on the next tick, with a spot for a diver `back` metres behind it, level. */
function nextFish(room: Room, s: number, i: number, back = 2) {
  const pose = fishPose(SCHOOLS[s]!, i, (room.tick + 2) / TICK_HZ);
  const y = WATER_LEVEL - pose.depth;
  // Behind it along +x (towards open water east of the reef).
  return { pose, y, diver: { x: pose.x + back, z: pose.z } };
}

describe('Spearfishing', () => {
  it('spears the fish a diver aims at: it pays, scores and comes back after the restock', () => {
    const school = 2;
    const probe = new Room(CITY);
    for (let i = 0; i < 40; i++) probe.step();
    const start = nextFish(probe, school, 0);
    const { room, id, tick, fireAt, sent, flush } = setup(start.diver.x, start.diver.z, SWIM_REST_Y - start.y + SPEAR_HEIGHT);
    for (let i = 0; i < 39; i++) tick();
    expect(room.spearfish.armed(id)).toBe(true);
    const cash = room.economy.cash(id);
    const f = nextFish(room, school, 0);
    fireAt(f.pose.x, f.y, f.pose.z);
    expect(room.spearfish.isSpeared(fishKey(school, 0))).toBe(true);
    const tally = room.spearfish.tally(id);
    expect(tally.catches).toBe(1);
    expect(tally.streak).toBe(1);
    const landed = tally.last!;
    expect(landed.kind).toBe(SCHOOLS[school]!.kind);
    expect(landed.lengthCm).toBe(Math.round(FISH[landed.kind]!.length * f.pose.scale * 100));
    expect(room.economy.cash(id) - cash).toBe(landed.cash);
    flush();
    expect(sent.at(-1)!.shots).toEqual([expect.objectContaining({ shooter: id, hit: SpearHit.Fish })]);
    expect(sent.at(-1)!.speared.map((s) => s.key)).toContain(fishKey(school, 0));
    expect(sent.at(-1)!.you.last?.points).toBe(landed.points);
    // The spear startled its school.
    expect(sent.at(-1)!.startles[school]).not.toBeNull();
    // Shots go out once, and nothing goes out while nothing changes.
    const before = sent.length;
    tick();
    flush();
    expect(sent).toHaveLength(before);
    expect(room.spearfish.stateFor(id).shots).toHaveLength(0);
    for (let i = 0; i < RESTOCK_TICKS; i++) room.step();
    expect(room.spearfish.isSpeared(fishKey(school, 0))).toBe(false);
  });

  it('a miss breaks the streak; the gun reloads between shots; the surface stops a spear', () => {
    // Open water well away from every school.
    const { room, id, tick, sent, flush } = setup(160, -398);
    room.spearfish.tally(id).streak = 3;
    tick(0, 0, Buttons.Fire);
    expect(room.spearfish.tally(id).streak).toBe(0);
    flush();
    expect(sent.at(-1)!.shots[0]!.hit).toBe(SpearHit.Miss);
    // Held Fire doesn't fire again until the reload.
    for (let i = 1; i < SPEAR_RELOAD_TICKS; i++) tick(0, 0, Buttons.Fire);
    flush();
    expect(sent.filter((m) => m.shots.length)).toHaveLength(1);
    // Straight up: the spear ends at the surface.
    tick(0, Math.PI / 2 - 0.01, Buttons.Fire);
    flush();
    const up = sent.at(-1)!.shots[0]!;
    expect(up.to[1]).toBeCloseTo(WATER_LEVEL, 1);
  });

  it('needs the head under and breath left, and leaves Fire to the gun on land', () => {
    const shallow = setup(160, -398, 0.1);
    expect(shallow.room.spearfish.armed(shallow.id)).toBe(false);
    const breathless = setup(160, -398);
    breathless.room.sim.players.get(breathless.id)!.air = 0;
    expect(breathless.room.spearfish.armed(breathless.id)).toBe(false);
    const land = new Room(CITY);
    const walker = land.addPlayer().id;
    expect(land.spearfish.armed(walker)).toBe(false);
  });

  it('a spear into a sea animal hurts it and is a miss for the streak', () => {
    const room = new Room(CITY);
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: 160, y: SWIM_REST_Y - 1, z: -398, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    const hurt: number[] = [];
    const reef = new Spearfishing(room.sim, { give: () => {}, traceAnimal: () => ({ id: 99, t: 1.5 }), hurtAnimal: (a, amount) => hurt.push(a, amount) });
    reef.tally(id).streak = 2;
    expect(reef.input(id, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Fire }, true, 10)).toBe(true);
    expect(hurt).toEqual([99, 40]);
    expect(reef.tally(id).streak).toBe(0);
    const m = reef.stateFor(id);
    expect(m.shots[0]!.hit).toBe(SpearHit.Animal);
    expect(m.shots[0]!.to[2]).toBeCloseTo(-399.5, 3);
  });
});
