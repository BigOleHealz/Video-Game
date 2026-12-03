import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  HitZone,
  initPhysics,
  isDead,
  MAX_HEALTH,
  PUNCH_WINDUP,
  PICKUP_RESPAWN_TICKS,
  PICKUP_SPOTS,
  RESPAWN_TICKS,
  STARTING_WEAPONS,
  VEHICLE_HEALTH,
  Weapon,
  weaponBit,
  WEAPONS,
  type InputCommand,
} from '@game/shared';
import { SHOTGUN_GIB_RANGE } from './combat';
import { Room } from './room';

beforeAll(() => initPhysics());

const bat = WEAPONS[Weapon.Bat]!;
const sword = WEAPONS[Weapon.Sword]!;
const fists = WEAPONS[Weapon.Fists]!;

/** Gives a player a weapon and takes it out (a pickup only goes into empty hands, and they start with the carbine out). */
function arm(room: Room, id: number, weapon: number): void {
  expect(room.combat.give(id, weapon, room.tick)).toBe(true);
  room.combat.input(id, { seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: weapon }, room.tick);
}

/** A at (-2, 10) facing north (-Z), B `gap` metres in front of them. A holds `weapon`. */
function scuffle(gap = 1.4, weapon: number = Weapon.Bat) {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: 0, z: 10 - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  // Carried from the start (the carbine is in hand, fists a switch away), or picked up.
  if (STARTING_WEAPONS & weaponBit(weapon)) {
    if (weapon !== Weapon.Carbine) send(a.id, 0, { select: weapon });
  } else arm(room, a.id, weapon);
  // Past the switch delay.
  for (let i = 0; i < 10; i++) room.step();
  room.combat.takeSwings();
  return { room, a, b, send, health: () => room.state(b.id)!.health! };
}

describe('melee', () => {
  it('a bat swing lands after its wind-up, not before, and sends a swing then a hit', () => {
    const { room, a, b, send, health } = scuffle();
    send(a.id, Buttons.Fire);
    expect(room.combat.takeSwings()).toEqual([{ attacker: a.id, kind: 'swing', target: 0 }]);
    send(a.id, 0, {}, bat.windup! - 2);
    expect(health()).toBe(MAX_HEALTH);
    send(a.id, 0, {}, 2);
    expect(health()).toBeCloseTo(MAX_HEALTH - bat.damage);
    expect(room.combat.takeSwings()).toEqual([{ attacker: a.id, kind: 'person', target: b.id }]);
  });

  it('holding the trigger swings at the weapon rate: three bat hits drop someone', () => {
    const { room, a, b, send } = scuffle();
    send(a.id, Buttons.Fire, {}, bat.interval * 2 + bat.windup! + 1);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(room.combat.takeSwings().filter((s) => s.kind === 'swing').length).toBe(3);
  });

  it('the sword reaches someone the bat cannot, and two cuts drop them', () => {
    const gap = 2.05;
    const far = scuffle(gap, Weapon.Bat);
    far.send(far.a.id, Buttons.Fire, {}, bat.windup! + 1);
    expect(far.health()).toBe(MAX_HEALTH);
    const s = scuffle(gap, Weapon.Sword);
    s.send(s.a.id, Buttons.Fire, {}, sword.interval + sword.windup! + 1);
    expect(isDead(s.room.state(s.b.id)!)).toBe(true);
    // The killing cut takes a head or a limb off, and says which; the first cut didn't.
    const cuts = s.room.combat.takeSwings().filter((w) => w.kind === 'person');
    expect(cuts).toHaveLength(2);
    expect(cuts[0]!.sever).toBeUndefined();
    expect(cuts[1]!.sever).toBeGreaterThan(0);
  });

  it('a killing bat blow takes nothing off', () => {
    const { room, a, send } = scuffle();
    send(a.id, Buttons.Fire, {}, bat.interval * 2 + bat.windup! + 1);
    expect(room.combat.takeSwings().some((w) => w.sever !== undefined)).toBe(false);
  });

  it('misses someone behind, and the swing follows where you face as it lands', () => {
    const { a, send, health } = scuffle();
    // Facing south, away from B.
    send(a.id, Buttons.Fire, { yaw: Math.PI });
    send(a.id, 0, { yaw: Math.PI }, bat.windup!);
    expect(health()).toBe(MAX_HEALTH);
    // Start the swing facing away, turn round during the wind-up: it connects.
    send(a.id, 0, {}, bat.interval);
    send(a.id, Buttons.Fire, { yaw: Math.PI });
    send(a.id, 0, { yaw: 0 }, bat.windup!);
    expect(health()).toBeCloseTo(MAX_HEALTH - bat.damage);
  });

  it('switching weapons mid-swing cancels it', () => {
    const { a, send, health } = scuffle();
    send(a.id, Buttons.Fire);
    send(a.id, 0, { select: Weapon.Carbine });
    send(a.id, 0, {}, bat.windup! + 2);
    expect(health()).toBe(MAX_HEALTH);
  });

  it('a swing at a car dents it', () => {
    const room = new Room();
    const a = room.addPlayer();
    const car = room.sim.vehicles.get(1)!;
    // Just behind the parked Cheetah's tail, facing its rear (north, -Z).
    room.sim.setPlayer(a.id, { x: car.x, y: 0, z: car.z + 3.2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    arm(room, a.id, Weapon.Bat);
    for (let i = 0; i < 10; i++) room.step();
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Fire }]);
    for (let i = 0; i < bat.windup! + 1; i++) room.step();
    expect(room.sim.vehicles.get(1)!.health).toBeCloseTo(VEHICLE_HEALTH - bat.vehicleDamage!);
    expect(room.combat.takeSwings().at(-1)).toEqual({ attacker: a.id, kind: 'vehicle', target: 1 });
  });

  it('fists are always to hand: a punch lands on the street-fight wind-up, a swing then a hit', () => {
    const { room, a, b, send, health } = scuffle(1.0, Weapon.Fists);
    expect(room.combat.arms.get(a.id)!.weapon).toBe(Weapon.Fists);
    expect(fists.windup).toBe(PUNCH_WINDUP);
    send(a.id, Buttons.Fire);
    expect(room.combat.takeSwings()).toEqual([{ attacker: a.id, kind: 'swing', target: 0 }]);
    send(a.id, 0, {}, fists.windup! - 1);
    expect(health()).toBe(MAX_HEALTH);
    send(a.id, 0, {}, 1);
    expect(health()).toBeCloseTo(MAX_HEALTH - fists.damage);
    expect(room.combat.takeSwings()).toEqual([{ attacker: a.id, kind: 'person', target: b.id }]);
  });

  it('a fist has a shorter reach than the bat', () => {
    const s = scuffle(1.4, Weapon.Fists);
    s.send(s.a.id, Buttons.Fire, {}, fists.windup! + 1);
    expect(s.health()).toBe(MAX_HEALTH);
  });

  it('fists are never dropped: dying keeps them, and the guns stay the starting loadout', () => {
    expect(STARTING_WEAPONS).toBe(weaponBit(Weapon.Carbine) | weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Rifle) | weaponBit(Weapon.Shotgun) | weaponBit(Weapon.Launcher) | weaponBit(Weapon.Flamethrower) | weaponBit(Weapon.Fists) | weaponBit(Weapon.C4) | weaponBit(Weapon.Mine) | weaponBit(Weapon.Grenade) | weaponBit(Weapon.Molotov) | weaponBit(Weapon.CameraDrone) | weaponBit(Weapon.BombDrone) | weaponBit(Weapon.RobotDog));
    const { room, a } = scuffle(1.4, Weapon.Fists);
    room.combat.hurt(a.id, MAX_HEALTH * 2, room.tick);
    for (let i = 0; i < RESPAWN_TICKS + 2; i++) room.step();
    expect(room.combat.arms.get(a.id)!.owned & weaponBit(Weapon.Fists)).toBeTruthy();
  });

  it('a wall between you and them blocks the swing', () => {
    // A west of the café's west wall (x 9), B inside it, 1.6 m apart through the wall.
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.sim.setPlayer(a.id, { x: 8.2, y: 0, z: 16, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(b.id, { x: 9.8, y: 0, z: 16, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(room.sim.physics.raycast(8.2, 1.15, 16, 1, 0, 0, 1.6)).not.toBeNull();
    arm(room, a.id, Weapon.Bat);
    for (let i = 0; i < 10; i++) room.step();
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: -Math.PI / 2, buttons: Buttons.Fire }]);
    for (let i = 0; i < bat.windup! + 1; i++) room.step();
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
  });
});

describe('weapon inventory', () => {
  it('select picks a weapon you carry and ignores one you do not; switch cycles what you carry', () => {
    const { room, a, send } = scuffle(1.4, Weapon.Carbine);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.owned).toBe(STARTING_WEAPONS);
    send(a.id, 0, { select: Weapon.Bat });
    expect(arms.weapon).toBe(Weapon.Carbine);
    send(a.id, 0, { select: Weapon.Rifle });
    expect(arms.weapon).toBe(Weapon.Rifle);
    // A pickup goes in the bag while a gun is out; switch cycles through it.
    room.combat.give(a.id, Weapon.Sword, room.tick);
    expect(arms.weapon).toBe(Weapon.Rifle);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Sword);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Fists);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Shotgun);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Launcher);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Flamethrower);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.C4);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Mine);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Carbine);
    send(a.id, Buttons.Switch);
    send(a.id, Buttons.Switch);
    send(a.id, Buttons.Switch);
    expect(arms.weapon).toBe(Weapon.Sword);
    expect(room.snapshotPlayers().find((p) => p.id === a.id)?.owned).toBe(STARTING_WEAPONS | weaponBit(Weapon.Sword));
  });

  it('the rifle drops someone with two body shots', () => {
    const { room, a, b, send } = scuffle(20, Weapon.Rifle);
    const rifle = WEAPONS[Weapon.Rifle]!;
    // Aim from over the right shoulder at B's chest.
    const yaw = Math.atan2(0.55, 20);
    const pitch = Math.atan2(1.0 - 1.5, 20);
    send(a.id, Buttons.Fire, { yaw, pitch });
    expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - rifle.damage);
    send(a.id, Buttons.Fire, { yaw, pitch }, rifle.interval);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Rifle]).toBe(rifle.magazine - 2);
  });

  it('the shotgun drops someone point blank with one shell, sending a shot per pellet with what each hit', () => {
    const { room, a, b, send } = scuffle(3, Weapon.Shotgun);
    const shotgun = WEAPONS[Weapon.Shotgun]!;
    const yaw = Math.atan2(0.55, 3);
    const pitch = Math.atan2(1.0 - 1.5, 3);
    room.combat.takeShots();
    send(a.id, Buttons.Fire, { yaw, pitch });
    const shots = room.combat.takeShots();
    expect(shots).toHaveLength(shotgun.pellets!);
    expect(shots.every((s) => s.shooter === a.id)).toBe(true);
    expect(shots.filter((s) => s.target === b.id).length).toBeGreaterThanOrEqual(7);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Shotgun]).toBe(shotgun.magazine - 1);
  });

  it('every pellet of a point-blank shell hits someone the first pellets already dropped (a pedestrian, a hurt player)', () => {
    // Regression: the server traced only the living, so once two pellets killed a pedestrian the other seven flew
    // through the body: the client saw two hits and gave the kill no shotgun knockback and no torn chest.
    const { room, a, b, send } = scuffle(3, Weapon.Shotgun);
    room.state(b.id)!.health = 20;
    room.combat.takeShots();
    send(a.id, Buttons.Fire, { yaw: Math.atan2(0.55, 3), pitch: Math.atan2(1.0 - 1.5, 3) });
    const shots = room.combat.takeShots();
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(shots.filter((s) => s.target === b.id).length).toBeGreaterThanOrEqual(8);
  });

  it('a point-blank shotgun kill tears the body apart: something always comes off, more when pellets hit limbs', () => {
    for (const aim of [1.0, 0.45, 1.6]) {
      const { room, a, b, send } = scuffle(3, Weapon.Shotgun);
      const yaw = Math.atan2(0.55, 3);
      const pitch = Math.atan2(aim - 1.5, 3);
      room.combat.takeShots();
      send(a.id, Buttons.Fire, { yaw, pitch });
      const shots = room.combat.takeShots().filter((s) => s.target === b.id);
      expect(isDead(room.state(b.id)!)).toBe(true);
      const cuts = shots.filter((s) => s.sever);
      expect(cuts.length).toBeGreaterThanOrEqual(1);
      for (const s of cuts) expect(s.zone).not.toBe(HitZone.Torso);
      // Every pellet that found a limb or the head took it off.
      expect(shots.filter((s) => s.zone !== undefined && !s.sever)).toEqual([]);
    }
  });

  it('a shotgun kill from further off takes off only what the killing pellet hit', () => {
    const { room, a, b, send } = scuffle(SHOTGUN_GIB_RANGE + 2, Weapon.Shotgun);
    room.state(b.id)!.health = 1;
    const d = SHOTGUN_GIB_RANGE + 2;
    send(a.id, Buttons.Fire, { yaw: Math.atan2(0.55, d), pitch: Math.atan2(1.0 - 1.5, d) });
    const shots = room.combat.takeShots().filter((s) => s.target === b.id);
    expect(isDead(room.state(b.id)!)).toBe(true);
    const cuts = shots.filter((s) => s.sever);
    expect(cuts.length).toBeLessThanOrEqual(1);
    for (const s of cuts) expect(s).toBe(shots[0]);
  });

    it('the shotgun only wounds at long range: the pellets spread and weaken', () => {
    const { room, a, b, send } = scuffle(35, Weapon.Shotgun);
    const yaw = Math.atan2(0.55, 35);
    const pitch = Math.atan2(1.0 - 1.5, 35);
    send(a.id, Buttons.Fire, { yaw, pitch });
    const health = room.state(b.id)!.health!;
    expect(health).toBeLessThan(MAX_HEALTH);
    expect(health).toBeGreaterThan(MAX_HEALTH / 2);
  });
});

describe('weapon pickups', () => {
  const spot = PICKUP_SPOTS.find((s) => s.weapon === Weapon.Bat)!;

  it('walking onto one takes it (into empty hands only: a drawn gun stays out); it comes back after a while; you cannot take one you carry', () => {
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    expect(room.pickups.list().map((k) => k.weapon)).toContain(Weapon.Bat);
    room.sim.setPlayer(a.id, { x: spot.x, y: 0, z: spot.z + 0.5, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.owned & weaponBit(Weapon.Bat)).toBeTruthy();
    // Walking over a bat with the carbine out doesn't swap it out (the next shot is still a shot).
    expect(arms.weapon).toBe(Weapon.Carbine);
    expect(room.pickups.list().map((k) => k.weapon)).not.toContain(Weapon.Bat);
    for (let i = 0; i < PICKUP_RESPAWN_TICKS; i++) room.step();
    expect(room.pickups.list().map((k) => k.weapon)).toContain(Weapon.Bat);
    // A already has one: it stays for someone else.
    room.step();
    expect(room.pickups.list().map((k) => k.weapon)).toContain(Weapon.Bat);
    // B has nothing out (fists): it goes straight into their hands.
    room.combat.input(b.id, { seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Fists }, room.tick);
    room.sim.setPlayer(b.id, { x: spot.x, y: 0, z: spot.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(room.combat.arms.get(b.id)!.weapon).toBe(Weapon.Bat);
  });

  it('dying loses picked-up weapons and drops the one in hand, which someone else can take', () => {
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(b.id, { x: -2, y: 0, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    arm(room, a.id, Weapon.Sword);
    room.combat.hurt(a.id, MAX_HEALTH * 2, room.tick);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.owned).toBe(STARTING_WEAPONS);
    const dropped = room.pickups.list().find((k) => k.weapon === Weapon.Sword && k.id >= 1000);
    expect(dropped).toMatchObject({ x: -2, z: 10 });
    for (let i = 0; i < RESPAWN_TICKS + 1; i++) room.step();
    expect(arms.weapon).toBe(Weapon.Carbine);
    room.combat.input(b.id, { seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Fists }, room.tick);
    room.sim.setPlayer(b.id, { x: -2, y: 0, z: 10.3, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(room.combat.arms.get(b.id)!.weapon).toBe(Weapon.Sword);
    expect(room.pickups.list().some((k) => k.id === dropped!.id)).toBe(false);
  });
});
