import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, FISH, fishKey, fishValue, fromBodyFrame, MAX_STUCK_PER_ANIMAL, fishPose, initPhysics, MAX_HEALTH, MoveMode, RESTOCK_TICKS, SCHOOLS, SHOULDER_OFFSET, SPEAR_HEIGHT, SPEAR_RELOAD_TICKS, spearRay, SpearHit, SWIM_REST_Y, TICK_HZ, WATER_LEVEL, type InputCommand, type SpearStateMessage } from '@game/shared';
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
    // The crosshair's ray leaves from over the right shoulder, so turn until that ray (not one from the chest) meets the target.
    let yaw = 0;
    let pitch = 0;
    for (let k = 0; k < 4; k++) {
      const o = spearRay(p.x, p.y, p.z, yaw, 0);
      yaw = Math.atan2(-(tx - o.ox), -(tz - o.oz));
      const q = spearRay(p.x, p.y, p.z, yaw, 0);
      pitch = Math.atan2(ty - q.oy, Math.hypot(tx - q.ox, tz - q.oz));
    }
    tick(yaw, pitch, Buttons.Fire);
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
  it('spears the fish a diver aims at: it goes in the bag, scores and comes back after the restock', () => {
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
    // Nothing is paid at the reef: the fish waits in the bag for the stall, worth what the catch banner says.
    expect(room.economy.cash(id)).toBe(cash);
    expect(room.fishMarket.bag(id)).toEqual([{ kind: landed.kind, lengthCm: landed.lengthCm, trophy: landed.trophy, bounty: landed.bounty }]);
    expect(landed.cash).toBe(fishValue(room.fishMarket.bag(id)[0]!));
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
    const reef = new Spearfishing(room.sim, { canStore: () => true, store: () => {}, traceAnimal: () => ({ id: 99, t: 1.5 }), hurtAnimal: (a, amount) => !!hurt.push(a, amount) && false, parryAnimal: () => false, animalCarries: () => false, animalPose: () => null });
    reef.tally(id).streak = 2;
    expect(reef.input(id, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Fire }, true, 10)).toBe(true);
    expect(hurt).toEqual([99, 40]);
    expect(reef.tally(id).streak).toBe(0);
    const m = reef.stateFor(id);
    expect(m.shots[0]!.hit).toBe(SpearHit.Animal);
    expect(m.shots[0]!.target).toBe(99);
    expect(m.shots[0]!.parry).toBe(false);
    expect(m.shots[0]!.to[2]).toBeCloseTo(-399.5, 3);
  });

  /** A diver at (160, -398) firing along -z at a fake animal 3 m ahead, whose pose and fate the test sets. */
  function animalRig(over: { killed?: boolean; parry?: boolean } = {}) {
    const room = new Room(CITY);
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: 160, y: SWIM_REST_Y - 1, z: -398, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    const state = { carries: true, parry: over.parry ?? false, yaw: Math.PI / 2, pitch: 0 };
    const reef = new Spearfishing(room.sim, {
      canStore: () => true, store: () => {},
      traceAnimal: () => ({ id: 7, t: 3 }),
      hurtAnimal: () => over.killed ?? false,
      parryAnimal: () => state.parry,
      animalCarries: () => state.carries,
      animalPose: () => ({ x: 160 + SHOULDER_OFFSET, y: SWIM_REST_Y - 1 + SPEAR_HEIGHT, z: -402, yaw: state.yaw, pitch: state.pitch }),
    });
    const fire = (tick: number) => reef.input(id, { seq: tick, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Fire }, true, tick);
    return { reef, state, fire, id };
  }

  it('leaves the spear in the animal, in its own frame, until the body is gone', () => {
    const { reef, state, fire, id } = animalRig();
    fire(10);
    const [k] = reef.stateFor(id).stuck;
    expect(k).toMatchObject({ animal: 7 });
    // Back in the world, the tip is 3 m along the shot plus the embed, 0.8 m behind the animal's centre (at z -402).
    const world = fromBodyFrame(state.yaw, state.pitch, ...k!.at);
    expect(world[0]).toBeCloseTo(0, 1);
    expect(world[1]).toBeCloseTo(0, 1);
    expect(world[2]).toBeCloseTo(0.8, 1);
    const d = fromBodyFrame(state.yaw, state.pitch, ...k!.dir);
    expect(d[2]).toBeCloseTo(-1, 1);
    // Still there while the animal carries it; gone (and the reef told) once it doesn't.
    reef.step(11);
    expect(reef.stateFor(id).stuck).toHaveLength(1);
    const before = reef.stateFor(id).revision;
    state.carries = false;
    reef.step(12);
    expect(reef.stateFor(id).stuck).toHaveLength(0);
    expect(reef.stateFor(id).revision).toBeGreaterThan(before);
  });

  it('keeps at most six spears in one animal, the oldest dropping out', () => {
    const { reef, fire, id } = animalRig();
    for (let i = 0; i < 9; i++) fire(10 + i * 40);
    const stuck = reef.stateFor(id).stuck;
    expect(stuck).toHaveLength(MAX_STUCK_PER_ANIMAL);
    expect(stuck.map((k) => k.serial)).toEqual([3, 4, 5, 6, 7, 8]);
  });

  it('flags a parry on the shot only when the animal flinched, and a kill sticks the spear without one', () => {
    const parried = animalRig({ parry: true });
    parried.fire(10);
    expect(parried.reef.stateFor(parried.id).shots[0]).toMatchObject({ hit: SpearHit.Animal, target: 7, parry: true });
    const killed = animalRig({ killed: true, parry: true });
    killed.fire(10);
    expect(killed.reef.stateFor(killed.id).shots[0]!.parry).toBe(false);
    expect(killed.reef.stateFor(killed.id).stuck).toHaveLength(1);
  });

  it('sends the spear through the crosshair, not parallel to it from the chest', () => {
    // Open water well clear of the reef, facing -z with nothing to hit: a miss reports the line the spear took.
    const { room, id, tick, sent, flush } = setup(300, -300, 3);
    for (let i = 0; i < 39; i++) tick();
    const p = room.sim.players.get(id)!;
    tick(0, 0, Buttons.Fire);
    flush();
    const shot = sent.at(-1)!.shots[0]!;
    // It leaves from the camera's orbit point, SHOULDER_OFFSET to the right of the body, and runs straight ahead,
    // so at any range it is still on the crosshair's line (x of the body plus the offset), not left of it.
    expect(shot.from[0]).toBeCloseTo(p.x + SHOULDER_OFFSET, 3);
    expect(shot.to[0]).toBeCloseTo(p.x + SHOULDER_OFFSET, 3);
    expect(shot.to[2]).toBeLessThan(shot.from[2]);
  });
});
