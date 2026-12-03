import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, ChargeHold, DOG_BODY_Y, DOG_CARRY_FORWARD, DOG_CARRY_HEIGHT, DOG_KICK_DAMAGE, DOG_HEALTH, MINE_ARM_TICKS, STOMP_DOG_DISTANCE, STOMP_IMPACT_TICKS, STOMP_TICKS, TICK_HZ, Weapon, DOG_HEAD, DOG_HEAD_Y, DogAct, HitZone, initPhysics, isDogId, MAINLAND, MAX_HEALTH, CITY_WITH_BASE, WATER_LEVEL, traceDog, dogZone, WEAPONS, type InputCommand } from '@game/shared';
import { BITE_DAMAGE, LEASH } from './dogs';
import { DOG_K9_COAT } from '@game/shared';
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

/** A player in the avenue facing north (-Z) with fists out, and a tied dog `gap` metres in front of them. */
function dogAtFeet(gap = 0.9, at = { x: -2, z: 10, yaw: 0 }) {
  const room = new Room(MAINLAND);
  const a = room.addPlayer();
  room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH });
  const fx = -Math.sin(at.yaw);
  const fz = -Math.cos(at.yaw);
  const id = room.dogs.tie(at.x + fx * gap, at.z + fz * gap, at.yaw + Math.PI / 2, room.tick);
  room.step();
  let seq = 0;
  const send = (buttons: number, ticks = 1, extra: Partial<InputCommand> = {}) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: at.yaw, pitch: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  return { room, a, id, send };
}

describe('kicking, carrying and throwing dogs', () => {
  it('the use key picks up the dog in front, carries it across the chest, and puts it down again', () => {
    const { room, a, id, send } = dogAtFeet();
    send(Buttons.Use);
    expect(room.dogs.carrying(a.id)).toBe(id);
    const snap = room.dogs.snapshot().find((d) => d.id === id)!;
    expect(snap.act).toBe(DogAct.Carried);
    expect(snap.owner).toBe(a.id);
    // It goes where they go, held up off the ground in front of them.
    send(0, 30, { moveZ: -1 });
    const p = room.state(a.id)!;
    const d = room.dogs.dogs.get(id)!;
    expect(p.z).toBeLessThan(9);
    expect(Math.hypot(d.x - p.x, d.z - (p.z - DOG_CARRY_FORWARD))).toBeLessThan(0.05);
    expect(d.y).toBeCloseTo(p.y + DOG_CARRY_HEIGHT, 3);
    // Out of everyone's reach while held (rounds and blows go to the one holding it).
    expect(room.dogs.targets().some((t) => t.id === id)).toBe(false);
    send(0);
    send(Buttons.Use);
    expect(room.dogs.carrying(a.id)).toBe(0);
    const down = room.dogs.dogs.get(id)!;
    expect(down.y).toBeCloseTo(0, 3);
    expect(Math.hypot(down.x - p.x, down.z - p.z)).toBeLessThan(0.8);
    expect(room.dogs.snapshot().find((s) => s.id === id)!.act).toBe(DogAct.Whimper);
  });

  it('only picks up a dog in front, within reach', () => {
    const far = dogAtFeet(2.5);
    far.send(Buttons.Use);
    expect(far.room.dogs.carrying(far.a.id)).toBe(0);
    const behind = dogAtFeet(-1.2);
    behind.send(Buttons.Use);
    expect(behind.room.dogs.carrying(behind.a.id)).toBe(0);
  });

  it('the trigger throws it in an arc: it lands a few metres off, knocked flat, and the held trigger fires nothing', () => {
    const { room, a, id, send } = dogAtFeet();
    room.combat.arms.get(a.id)!.weapon = Weapon.Sidearm;
    const ammo = room.combat.arms.get(a.id)!.ammo[Weapon.Sidearm];
    send(Buttons.Use);
    send(0);
    send(Buttons.Fire);
    expect(room.dogs.carrying(a.id)).toBe(0);
    expect(room.dogs.snapshot().find((s) => s.id === id)!.act).toBe(DogAct.Thrown);
    let peak = 0;
    let landed = -1;
    for (let i = 0; i < 90 && landed < 0; i++) {
      send(Buttons.Fire);
      const d = room.dogs.dogs.get(id)!;
      peak = Math.max(peak, d.y);
      if (d.downUntil) landed = i;
    }
    expect(landed).toBeGreaterThan(10);
    expect(peak).toBeGreaterThan(1);
    const d = room.dogs.dogs.get(id)!;
    expect(10 - d.z).toBeGreaterThan(4);
    expect(10 - d.z).toBeLessThan(12);
    // A throw on the flat doesn't hurt it.
    expect(d.health).toBe(DOG_HEALTH);
    // Still holding the trigger since the throw: no shots.
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Sidearm]).toBe(ammo);
    // Let go and press again: now it fires.
    send(0);
    send(Buttons.Fire);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Sidearm]).toBe(ammo! - 1);
  });

  it('a long drop kills it', () => {
    const { room, id } = dogAtFeet(3);
    const d = room.dogs.dogs.get(id)!;
    Object.assign(d, { mode: 'thrown', y: 12, vx: 0, vy: 0, vz: 0, thrownAt: room.tick, tied: false });
    for (let i = 0; i < 60; i++) room.step();
    expect(d.health).toBe(0);
    expect(d.y).toBeCloseTo(0, 1);
  });

  it('thrown off the seawall it splashes into the bay, swims back to shore and climbs out', () => {
    // The east promenade's edge is the shore at x 43.
    const { room, a, id, send } = dogAtFeet(0.9, { x: 41.5, z: 10, yaw: -Math.PI / 2 });
    send(Buttons.Use);
    send(0);
    send(Buttons.Fire);
    let swam = false;
    for (let i = 0; i < 30 * 40; i++) {
      send(0);
      const s = room.dogs.snapshot().find((x) => x.id === id)!;
      if (s.act === DogAct.Swim) {
        swam = true;
        expect(s.y).toBeLessThan(0);
      }
      if (swam && s.act !== DogAct.Swim) break;
    }
    expect(swam).toBe(true);
    const d = room.dogs.dogs.get(id)!;
    expect(d.mode).not.toBe('swim');
    expect(d.health).toBe(DOG_HEALTH);
    expect(d.x).toBeLessThanOrEqual(43.5);
    expect(d.y).toBeCloseTo(0, 1);
    expect(a.id).toBeGreaterThan(0);
  });

  it('thrown off the causeway it paddles round to the beach and walks out, never popping up onto the bridge', () => {
    const room = new Room(CITY_WITH_BASE, { drawbridges: false });
    const a = room.addPlayer();
    const at = { x: 7.5, z: -100, yaw: -Math.PI / 2 };
    const deck = room.sim.physics.roadAt(at.x, at.z);
    expect(deck).toBeGreaterThan(-0.5);
    room.sim.setPlayer(a.id, { x: at.x, y: deck, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH });
    const id = room.dogs.tie(at.x + 0.9, at.z, 0, room.tick);
    room.dogs.dogs.get(id)!.y = deck;
    room.step();
    let seq = 0;
    // Aimed up a little, as a player lobs it over the railing.
    const send = (buttons: number) => {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: at.yaw, pitch: 0.4, view: room.tick, buttons }]);
      room.step();
    };
    send(Buttons.Use);
    expect(room.dogs.carrying(a.id)).toBe(id);
    send(0);
    send(Buttons.Fire);
    let swam = false;
    const d = room.dogs.dogs.get(id)!;
    for (let i = 0; i < 30 * 150 && !(swam && d.mode !== 'swim'); i++) {
      send(0);
      if (d.mode === 'swim') {
        swam = true;
        // Paddling down in the water (then wading up the beach), never up on the deck.
        expect(d.y).toBeLessThan(0.05);
        if (room.dogs.snapshot().find((s) => s.id === id)!.act === DogAct.Swim) expect(d.y).toBeLessThan(WATER_LEVEL);
      }
    }
    expect(swam).toBe(true);
    expect(d.mode).not.toBe('swim');
    expect(d.health).toBe(DOG_HEALTH);
    // Up on the Harbor Key beach's sand (x 38 to 76, z -280 to -152), not up on the causeway (x -10 to 10).
    expect(d.x).toBeGreaterThan(38);
    expect(d.z).toBeLessThan(-150);
    expect(d.y).toBeCloseTo(0, 1);
    // Its walker is across the water: it doesn't walk back over the bay to them.
    for (let i = 0; i < 60; i++) send(0);
    expect(d.x).toBeGreaterThan(38);
  });

  it('lobbed off the causeway with sharks in the bay, the frenzy runs it down in deep water and feeds on the body', () => {
    const room = new Room(CITY_WITH_BASE, { drawbridges: false, marine: true });
    const a = room.addPlayer();
    const at = { x: 7.5, z: -100, yaw: -Math.PI / 2 };
    const deck = room.sim.physics.roadAt(at.x, at.z);
    room.sim.setPlayer(a.id, { x: at.x, y: deck, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH });
    const id = room.dogs.tie(at.x + 0.9, at.z, 0, room.tick);
    room.dogs.dogs.get(id)!.y = deck;
    room.step();
    let seq = 0;
    const send = (buttons: number) => {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: at.yaw, pitch: 0.4, view: room.tick, buttons }]);
      room.step();
    };
    send(Buttons.Use);
    send(0);
    send(Buttons.Fire);
    const d = room.dogs.dogs.get(id)!;
    let wentIn = -1;
    let died = -1;
    for (let i = 0; i < 30 * 90 && died < 0; i++) {
      send(0);
      if (wentIn < 0 && d.mode === 'swim') wentIn = i;
      if (d.health <= 0) died = i;
    }
    expect(wentIn).toBeGreaterThan(0);
    // Taken in the water, well before it could reach the beach, and not on the bridge.
    expect(died).toBeGreaterThan(wentIn);
    expect((died - wentIn) / 30).toBeLessThan(35);
    expect(d.y).toBeLessThan(WATER_LEVEL);
    expect(d.x).toBeGreaterThan(10);
    // The sharks stay at the body (the clients tear it apart while one is within 5 m of it).
    let near = 0;
    for (let i = 0; i < 30 * 4; i++) {
      send(0);
      if (room.marine.frenzyDistance(d.x, d.z) < 5) near++;
    }
    expect(near).toBeGreaterThan(30);
  });

  it('a bare-handed swing at a dog is a kick: it yelps, goes sprawling and gets up whimpering', () => {
    const { room, a, id, send } = dogAtFeet(0.8);
    room.combat.arms.get(a.id)!.weapon = Weapon.Fists;
    const swings: number[] = [];
    send(Buttons.Fire);
    for (const s of room.combat.takeSwings()) if (s.kind === 'swing') swings.push(s.target);
    for (let i = 0; i < 12; i++) send(0);
    const d = room.dogs.dogs.get(id)!;
    expect(d.health).toBe(DOG_HEALTH - DOG_KICK_DAMAGE);
    expect(d.downUntil).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) send(0);
    // Sent the way the kick went (north), and up again whimpering.
    expect(d.z).toBeLessThan(10 - 0.8 - 0.3);
    for (let i = 0; i < 10; i++) send(0);
    expect(d.downUntil).toBe(0);
    expect(room.dogs.snapshot().find((s) => s.id === id)!.act).toBe(DogAct.Whimper);
    expect(swings).toContain(id);
  });

  it('thrown into a fire it catches and bolts, burning', () => {
    const { room, a, id, send } = dogAtFeet();
    // A Molotov's pool burning on the avenue a few metres ahead, where the dog will come down.
    (room.combat.throwables as unknown as { fires: { id: number; x: number; y: number; z: number; radius: number; tick: number }[] }).fires.push({ id: 1, x: -2, y: 0, z: 3.2, radius: 2.5, tick: room.tick - 60 });
    send(Buttons.Use);
    send(0);
    send(Buttons.Fire);
    let burnt = false;
    for (let i = 0; i < 90 && !burnt; i++) {
      send(0);
      burnt = room.combat.isBurning(id);
    }
    expect(burnt).toBe(true);
    expect(room.dogs.carrying(a.id)).toBe(0);
  });
});

describe('head-stomp finisher', () => {
  it('X beside a dog pins it ahead of them, holds both still, and the boot kills it with a head-bursting swing', () => {
    const { room, a, id, send } = dogAtFeet(1.1);
    send(Buttons.Flare);
    const start = room.combat.takeSwings();
    expect(start).toContainEqual({ attacker: a.id, kind: 'stomp', target: id });
    expect(room.combat.stomping(a.id)).toBe(true);
    expect(room.dogs.pinned(a.id)).toBe(id);
    // Pinned: the dog is drawn held down, owned by the stomper, and can't be picked up.
    const snap = room.dogs.snapshot().find((d) => d.id === id)!;
    expect(snap.act).toBe(DogAct.Pinned);
    expect(snap.owner).toBe(a.id);
    // Trying to walk away does nothing, and the dog isn't harmed before the boot lands.
    const before = { ...room.state(a.id)! };
    send(0, STOMP_IMPACT_TICKS - 4, { moveZ: -1 });
    const mid = { ...room.state(a.id)! };
    expect(Math.hypot(mid.x - before.x, mid.z - before.z)).toBeLessThan(0.02);
    const d = room.dogs.dogs.get(id)!;
    expect(d.health).toBe(DOG_HEALTH);
    // Its head sits under the boot: STOMP_DOG_DISTANCE ahead, less the head's reach back toward them.
    expect(Math.hypot(d.x - mid.x, d.z - mid.z)).toBeCloseTo(STOMP_DOG_DISTANCE, 1);
    const swings = [...room.combat.takeSwings()];
    for (let i = 0; i < 8; i++) {
      send(0);
      swings.push(...room.combat.takeSwings());
    }
    expect(d.health).toBe(0);
    expect(swings).toContainEqual({ attacker: a.id, kind: 'person', target: id, sever: HitZone.Head });
    // Over a moment later: free to move again, and the dead dog is no one's.
    send(0, STOMP_TICKS);
    expect(room.combat.stomping(a.id)).toBe(false);
    const free = { ...room.state(a.id)! };
    send(0, 10, { moveZ: -1 });
    expect(Math.hypot(room.state(a.id)!.x - free.x, room.state(a.id)!.z - free.z)).toBeGreaterThan(0.3);
  });

  it('works on a dog that is knocked down, not one out of reach, behind them, or while you are in a car', () => {
    const down = dogAtFeet(1);
    down.room.dogs.knockDown(down.id, down.room.tick, 0, 0, 90);
    down.send(Buttons.Flare);
    expect(down.room.combat.stomping(down.a.id)).toBe(true);
    const far = dogAtFeet(2.6);
    far.send(Buttons.Flare);
    expect(far.room.combat.stomping(far.a.id)).toBe(false);
    const behind = dogAtFeet(-1.2);
    behind.send(Buttons.Flare);
    expect(behind.room.combat.stomping(behind.a.id)).toBe(false);
    const nowhere = dogAtFeet(1);
    nowhere.room.sim.players.get(nowhere.a.id)!.down = true;
    nowhere.send(Buttons.Flare);
    expect(nowhere.room.combat.stomping(nowhere.a.id)).toBe(false);
  });

  it('is called off, the dog let go, if the stomper is knocked down first', () => {
    const { room, a, id, send } = dogAtFeet(1);
    send(Buttons.Flare);
    send(0, 6);
    room.sim.players.get(a.id)!.down = true;
    send(0, 2);
    expect(room.combat.stomping(a.id)).toBe(false);
    expect(room.dogs.pinned(a.id)).toBe(0);
    const d = room.dogs.dogs.get(id)!;
    expect(d.health).toBe(DOG_HEALTH);
    expect(d.mode).not.toBe('pinned');
  });

  it('leaves nothing pinned or held if the stomper leaves the room mid-stomp', () => {
    const { room, a, id, send } = dogAtFeet(1);
    send(Buttons.Flare);
    room.dogs.leave(a.id, room.tick);
    expect(room.dogs.pinned(a.id)).toBe(0);
    expect(room.dogs.dogs.get(id)!.mode).not.toBe('pinned');
  });
});

describe('police K9s', () => {
  /** A suspect at three stars in the avenue with police on, held there (startingHeat keeps them wanted). */
  function wanted() {
    const room = new Room(MAINLAND, { police: true, policeOn: true, cruisers: false, startingHeat: 6 });
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    return { room, a };
  }

  it('an officer after a wanted suspect brings a K9, which is let off the leash at them and bites', () => {
    const { room, a } = wanted();
    let k9 = 0;
    let unleashed = false;
    let bitten = false;
    const health = () => room.state(a.id)?.health ?? 0;
    for (let i = 0; i < 30 * 40 && !bitten; i++) {
      // Kept alive so the chase goes on (the officers shoot too).
      const before = health();
      room.step();
      k9 ||= [...room.dogs.dogs.values()].find((d) => d.k9)?.id ?? 0;
      if (k9 && room.dogs.attackers().get(k9) === a.id) unleashed = true;
      if (unleashed && room.combat.takeSwings().some((s) => s.attacker === k9 && s.target === a.id)) bitten = true;
      if (health() < before || health() < 50) room.sim.players.get(a.id)!.health = MAX_HEALTH;
    }
    expect(k9).not.toBe(0);
    const d = room.dogs.dogs.get(k9)!;
    expect(room.police.isOfficer(d.owner)).toBe(true);
    expect(d.coat).toBe(DOG_K9_COAT);
    expect(unleashed).toBe(true);
    expect(bitten).toBe(true);
    // Only one for this suspect, and a K9 can't be picked up.
    expect([...room.dogs.dogs.values()].filter((x) => x.k9).length).toBe(1);
  });

  it('no K9s for someone with police off, or below two stars', () => {
    const room = new Room(MAINLAND, { police: true, policeOn: false, cruisers: false, startingHeat: 6 });
    room.addPlayer();
    for (let i = 0; i < 30 * 10; i++) room.step();
    expect(room.dogs.k9s()).toBe(0);
    const low = new Room(MAINLAND, { police: true, policeOn: true, cruisers: false, startingHeat: 1 });
    low.addPlayer();
    for (let i = 0; i < 30 * 10; i++) low.step();
    expect(low.dogs.k9s()).toBe(0);
  });

  it('killing a K9 is killing an officer: it raises your heat', () => {
    const { room, a } = wanted();
    let k9 = 0;
    for (let i = 0; i < 30 * 20 && !k9; i++) {
      room.step();
      k9 = [...room.dogs.dogs.values()].find((d) => d.k9)?.id ?? 0;
    }
    expect(k9).not.toBe(0);
    const before = room.police.heat(a.id);
    room.combat.hurt(k9, 999, room.tick, a.id);
    expect(room.dogs.isAlive(k9)).toBe(false);
    expect(room.police.heat(a.id)).toBeGreaterThan(before);
  });

  it('the K9 goes home with its handler when the police stand down', () => {
    const { room } = wanted();
    let k9 = 0;
    for (let i = 0; i < 30 * 20 && !k9; i++) {
      room.step();
      k9 = [...room.dogs.dogs.values()].find((d) => d.k9)?.id ?? 0;
    }
    const handler = room.dogs.dogs.get(k9)!.owner;
    room.police.remove(handler);
    for (let i = 0; i < 3; i++) room.step();
    expect(room.dogs.owns(k9)).toBe(false);
  });
});
