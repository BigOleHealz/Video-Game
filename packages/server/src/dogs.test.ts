import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, ChargeHold, DOG_BODY_Y, DOG_HEALTH, MINE_ARM_TICKS, TICK_HZ, Weapon, DOG_HEAD, DOG_HEAD_Y, DogAct, HitZone, initPhysics, isDogId, MAINLAND, MAX_HEALTH, traceDog, dogZone, WEAPONS, type InputCommand } from '@game/shared';
import { BITE_DAMAGE, LEASH } from './dogs';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A player in the avenue and a dog tied up `gap` metres north (-Z) of them, side on (facing east). */
function dogAhead(gap = 8, brave = false) {
  const room = new Room(MAINLAND);
  const a = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const id = room.dogs.tie(-2, 10 - gap, -Math.PI / 2, room.tick);
  room.dogs.setBrave(id, brave);
  room.step();
  let seq = 0;
  /** Aims at a point on the dog: `along` its facing from where it stands, `up` from the ground, `across` to its right. */
  const aimAt = (along: number, up: number, across = 0): InputCommand => {
    const s = room.state(a.id)!;
    const d = room.dogs.dogs.get(id)!;
    const fx = -Math.sin(d.yaw);
    const fz = -Math.cos(d.yaw);
    const tx = d.x + fx * along - fz * across;
    const tz = d.z + fz * along + fx * across;
    // The aim ray starts over the right shoulder (as in combat.test).
    const ox = s.x + 0.55;
    const yaw = Math.atan2(-(tx - ox), -(tz - s.z));
    const pitch = Math.atan2(d.y + up - (s.y + 1.5), Math.hypot(tx - ox, tz - s.z));
    return { seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, view: room.tick, buttons: Buttons.Fire };
  };
  const tick = (input: InputCommand | null, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      if (input) room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  return { room, a, id, aimAt, tick };
}

describe('dogs', () => {
  it('walkers take their dogs out, and every dog stays on its leash as they walk', () => {
    const room = new Room(MAINLAND, { peds: 16, dogs: 4 });
    expect(room.dogs.dogs.size).toBe(4);
    const owners = new Set([...room.dogs.dogs.values()].map((d) => d.owner));
    expect(owners.size).toBe(4);
    let moved = 0;
    const start = new Map([...room.dogs.dogs.values()].map((d) => [d.id, { x: d.x, z: d.z }]));
    for (let i = 0; i < 600; i++) {
      room.step();
      for (const d of room.dogs.dogs.values()) {
        expect(isDogId(d.id)).toBe(true);
        const w = room.peds.peds.get(d.owner)!;
        expect(Math.hypot(d.x - w.x, d.z - w.z)).toBeLessThanOrEqual(LEASH + 1e-6);
      }
    }
    for (const d of room.dogs.dogs.values()) if (Math.hypot(d.x - start.get(d.id)!.x, d.z - start.get(d.id)!.z) > 5) moved++;
    expect(moved).toBeGreaterThan(0);
    // In the snapshot, on their walkers' leashes.
    for (const s of room.dogs.snapshot()) expect(s.owner).toBe(room.dogs.dogs.get(s.id)!.owner);
  });

  it('a dog sits when its walker waits, and gets up when they walk on', () => {
    const room = new Room(MAINLAND, { peds: 16, dogs: 4 });
    const seen = new Set<number>();
    for (let i = 0; i < 3000; i++) {
      room.step();
      for (const d of room.dogs.dogs.values()) seen.add(d.act);
    }
    expect(seen.has(DogAct.Sit) || seen.has(DogAct.Sniff)).toBe(true);
    expect(seen.has(DogAct.Move)).toBe(true);
  });

  it('is traced by its own long, low body, and says which part a round went into', () => {
    const pose = { x: 0, y: 0, z: 0, yaw: -Math.PI / 2 }; // facing +X
    // From the south, level: the body, the head out front, a front leg low down, and over its back nothing.
    const from = (x: number, y: number) => ({ ox: x, oy: y, oz: 5, dx: 0, dy: 0, dz: -1 });
    expect(traceDog(from(0, 0.42), pose)).toMatchObject({ head: false });
    expect(traceDog(from(DOG_HEAD, DOG_HEAD_Y), pose)).toMatchObject({ head: true });
    expect(traceDog(from(0, 0.9), pose)).toBeNull();
    expect(traceDog(from(1.2, 0.42), pose)).toBeNull();
    // Seen from the south it shows its right side (facing +X, its right is +Z).
    expect(dogZone(pose, 0.22, 0.1, 0.1, false)).toBe(HitZone.RForearm);
    expect(dogZone(pose, 0.22, 0.22, -0.1, false)).toBe(HitZone.LUpperArm);
    expect(dogZone(pose, -0.3, 0.1, 0.1, false)).toBe(HitZone.RCalf);
    expect(dogZone(pose, -0.3, 0.22, 0.1, false)).toBe(HitZone.RThigh);
    expect(dogZone(pose, 0, 0.42, 0.1, false)).toBe(HitZone.Torso);
    expect(dogZone(pose, 0, 0.42, 0.1, true)).toBe(HitZone.Head);
  });

  it('a body shot hurts it, a headshot kills it and the round takes the head (gore)', () => {
    const { room, id, aimAt, tick } = dogAhead();
    tick(aimAt(0, 0.42));
    let shot = room.combat.takeShots().at(-1)!;
    expect(shot.target).toBe(id);
    expect(shot.head).toBe(false);
    expect(room.dogs.dogs.get(id)!.health).toBeCloseTo(DOG_HEALTH - WEAPONS[0]!.damage);
    tick(null, WEAPONS[0]!.interval);
    tick(aimAt(DOG_HEAD, DOG_HEAD_Y));
    shot = room.combat.takeShots().at(-1)!;
    expect(shot).toMatchObject({ target: id, head: true, zone: HitZone.Head, sever: true });
    expect(room.dogs.isAlive(id)).toBe(false);
    // Dead, it's in the snapshot lying where it fell (no health, nobody's).
    expect(room.dogs.snapshot().find((d) => d.id === id)).toMatchObject({ health: 0, owner: 0 });
  });

  it('a round low into a leg is a leg, and the killing one takes it off', () => {
    const { room, id, aimAt, tick } = dogAhead();
    room.dogs.dogs.get(id)!.health = 1;
    tick(aimAt(0.22, 0.12));
    const shot = room.combat.takeShots().at(-1)!;
    expect(shot.target).toBe(id);
    expect([HitZone.RForearm, HitZone.LForearm]).toContain(shot.zone);
    expect(shot.sever).toBe(true);
  });

  it('a brave dog goes for whoever shoots near it and bites them, then gives up once they are gone', () => {
    const { room, a, id, tick } = dogAhead(10, true);
    // A round into the air nearby.
    tick({ seq: 0, moveX: 0, moveZ: 0, yaw: Math.PI, pitch: 0.5, buttons: Buttons.Fire });
    expect(room.dogs.attackers().get(id)).toBe(a.id);
    let bitten = false;
    for (let i = 0; i < 150 && !bitten; i++) {
      room.step();
      bitten = (room.state(a.id)?.health ?? MAX_HEALTH) < MAX_HEALTH - BITE_DAMAGE / 2;
    }
    expect(bitten).toBe(true);
    // A bite goes out as a swing from the dog (its sound on the clients).
    expect(room.combat.takeSwings().some((s) => s.attacker === id && s.kind === 'person' && s.target === a.id)).toBe(true);
    // Far away: it gives up and goes back to its post.
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 200, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.step();
    expect(room.dogs.attackers().has(id)).toBe(false);
  });

  it('a timid dog only barks at gunfire', () => {
    const { room, id, tick } = dogAhead(10, false);
    tick({ seq: 0, moveX: 0, moveZ: 0, yaw: Math.PI, pitch: 0.5, buttons: Buttons.Fire });
    expect(room.dogs.attackers().size).toBe(0);
    expect(room.dogs.snapshot().find((d) => d.id === id)!.act).toBe(DogAct.Bark);
  });

  it('a blast close by kills it; further off it is knocked down and gets up', () => {
    const { room, id } = dogAhead(8);
    const d = room.dogs.dogs.get(id)!;
    const far = room.dogs.tie(d.x + 6, d.z, 0, room.tick);
    room.combat.blast(d.x + 0.5, d.y + 0.3, d.z, room.tick);
    expect(room.dogs.isAlive(id)).toBe(false);
    if (room.dogs.isAlive(far)) {
      room.step();
      expect(room.dogs.snapshot().find((s) => s.id === far)!.down).toBe(true);
    }
  });

  it('a car at speed runs it down', () => {
    const { room, id } = dogAhead(20);
    const d = room.dogs.dogs.get(id)!;
    const car = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...car, x: d.x, z: d.z + 6, yaw: 0, speed: 14 });
    let hit = false;
    for (let i = 0; i < 30 && !hit; i++) {
      room.step();
      const s = room.dogs.snapshot().find((x) => x.id === id)!;
      hit = s.health < DOG_HEALTH || s.down;
    }
    expect(hit).toBe(true);
  });

  it('a dog whose walker is killed stays by the body, loose', () => {
    const room = new Room(MAINLAND, { peds: 16, dogs: 2 });
    room.step();
    const dog = [...room.dogs.dogs.values()][0]!;
    const owner = room.peds.peds.get(dog.owner)!;
    room.combat.hurt(owner.id, 1000, room.tick);
    for (let i = 0; i < 90; i++) room.step();
    const s = room.dogs.snapshot().find((x) => x.id === dog.id)!;
    expect(s.owner).toBe(0);
    expect(Math.hypot(dog.x - owner.x, dog.z - owner.z)).toBeLessThan(2);
  });

  it('is deterministic for a seed', () => {
    const run = () => {
      const room = new Room(MAINLAND, { peds: 16, dogs: 4, seed: 3 });
      for (let i = 0; i < 400; i++) room.step();
      return room.dogs.snapshot().map((d) => [d.id, d.x.toFixed(4), d.z.toFixed(4), d.act]);
    };
    expect(run()).toEqual(run());
  });

  it('steps on an armed landmine and it goes off under it', () => {
    const { room, a, id } = dogAhead(8);
    let seq = 0;
    const send = (buttons = 0, extra: Partial<InputCommand> = {}) => {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    };
    send(0, { select: Weapon.Mine });
    for (let i = 0; i < 10; i++) room.step();
    send(Buttons.Fire);
    const mine = room.combat.charges.snapshot()[0]!;
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: mine.x + 15 });
    for (let i = 0; i < MINE_ARM_TICKS + 2; i++) room.step();
    room.combat.takeBlasts();
    // The dog is led onto it.
    const d = room.dogs.dogs.get(id)!;
    d.x = mine.x + 0.2;
    d.z = mine.z;
    room.step();
    expect(room.combat.charges.snapshot()).toHaveLength(0);
    expect(room.combat.takeBlasts()).toHaveLength(1);
    expect(room.dogs.dogs.get(id)!.health).toBe(0);
  });

  it('takes a thrown C4 on its flank, carries it off, and dies when it goes off', () => {
    const { room, a, id } = dogAhead(5);
    let seq = 0;
    const send = (buttons = 0, extra: Partial<InputCommand> = {}) => {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    };
    send(0, { select: Weapon.C4 });
    for (let i = 0; i < 10; i++) room.step();
    // Lobbed from over the right shoulder, down at the dog's back.
    const d = room.dogs.dogs.get(id)!;
    send(Buttons.Fire, { yaw: Math.atan2(0.55, 5), pitch: -0.25 });
    for (let i = 0; i < 20; i++) send();
    const c = room.combat.charges.snapshot()[0]!;
    expect(c.hold).toBe(ChargeHold.Person);
    expect(c.target).toBe(id);
    expect(Math.abs(c.y - (d.y + DOG_BODY_Y))).toBeLessThan(0.15);
    // It goes where the dog goes.
    d.x += 3;
    room.step();
    expect(Math.hypot(room.combat.charges.snapshot()[0]!.x - d.x, room.combat.charges.snapshot()[0]!.z - d.z)).toBeLessThan(0.45);
    send(Buttons.Detonate);
    expect(room.dogs.dogs.get(id)!.health).toBe(0);
  });

  it('the flamethrower sets it alight: it bolts, whimpering, and the fire kills it', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const id = room.dogs.tie(-2, 6, -Math.PI / 2, room.tick);
    room.dogs.dogs.get(id)!.tied = false;
    room.step();
    let seq = 0;
    room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0, select: Weapon.Flamethrower }]);
    for (let i = 0; i < 10; i++) room.step();
    // Down at the dog, a short squirt.
    for (let i = 0; i < 20 && !room.combat.isBurning(id); i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, pitch: -0.25, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
    }
    expect(room.combat.isBurning(id)).toBe(true);
    room.receiveInputs(a.id, [{ seq: seq + 1, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0 }]);
    const d = room.dogs.dogs.get(id)!;
    const from = { x: d.x, z: d.z };
    let ran = 0;
    for (let i = 0; i < 2 * TICK_HZ; i++) {
      room.step();
      if (d.health > 0) ran = Math.max(ran, Math.hypot(d.x - from.x, d.z - from.z));
    }
    expect(ran).toBeGreaterThan(4);
    expect(room.dogs.snapshot().find((s) => s.id === id)!.owner).toBe(0);
    for (let i = 0; i < 20 * TICK_HZ && d.health > 0; i++) room.step();
    expect(d.health).toBe(0);
  });
});
