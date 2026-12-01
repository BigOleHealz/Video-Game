import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  ESCAPE_TICKS,
  JACK_APPROACH_TICKS,
  JACK_TICKS,
  KNOCKDOWN_TICKS,
  initPhysics,
  MAINLAND,
  MAX_HEALTH,
  OFFICER_HEALTH,
  officersFor,
  ARMOURED_HEALTH_FACTOR,
  POLICE_LOOK,
  signalLight,
  starsFor,
  TICK_DT,
  wantedView,
  addHeat,
  coolHeat,
  HitZone,
  isDead,
  severs,
  type ShotEvent,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** A room with police on, one player at the spawn and one pedestrian beside them. */
/** Officers on foot alone: cruisers have their own tests (pursuit.test.ts). */
const scene = () => {
  const room = new Room(MAINLAND, { police: true, cruisers: false });
  const a = room.addPlayer();
  const ped = room.peds.spawn(room.peds.nodes[0]!.id, true);
  return { room, a, ped };
};

describe('heat rules', () => {
  it('stars follow the old thresholds, crimes add up to five stars, and escaping drops one star', () => {
    expect([0, 1, 2, 3, 5, 6, 9, 10, 14, 15, 99].map(starsFor)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    expect(addHeat(0, 'defeat')).toBe(2);
    expect(addHeat(14, 'bank')).toBe(15);
    expect(starsFor(coolHeat(12))).toBe(3);
    expect(coolHeat(2)).toBe(0);
    expect(wantedView(true, 3, 10)).toEqual({ stars: 2, phase: 'pursuit', escape: 10 });
    expect(wantedView(true, 3, 200)).toEqual({ stars: 2, phase: 'search', escape: 4 });
    expect(wantedView(false, 9, 0).phase).toBe('off');
  });
});

describe('police', () => {
  it('killing someone brings a star and an officer who closes in and opens fire', () => {
    const { room, a, ped } = scene();
    room.combat.hurt(ped, 999, room.tick, a.id);
    expect(room.police.view(a.id, room.tick).stars).toBe(1);
    expect(room.snapshotPlayers()[0]!.wanted).toMatchObject({ stars: 1, phase: 'pursuit' });
    room.step();
    const [officer] = room.police.officers.values();
    expect(officer).toBeDefined();
    expect(room.snapshotPeds().find((p) => p.id === officer!.id)!.look).toBeGreaterThanOrEqual(POLICE_LOOK);
    const me = room.state(a.id)!;
    const start = Math.hypot(officer!.x - me.x, officer!.z - me.z);
    let shots = 0;
    run(room, 30 * 15, () => {
      shots += room.combat.takeShots().filter((s) => s.shooter === officer!.id).length;
    });
    expect(Math.hypot(officer!.x - me.x, officer!.z - me.z)).toBeLessThan(Math.min(start, 19));
    expect(shots).toBeGreaterThan(0);
    expect(room.state(a.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('an officer\'s rounds land on a part of the body, and a killing one to a limb or the head takes it off', () => {
    const { room, a, ped } = scene();
    // Wanted for a killing: an officer comes and opens fire.
    room.combat.hurt(ped, 999, room.tick, a.id);
    const shots: ShotEvent[] = [];
    let kill: ShotEvent | undefined;
    run(room, 30 * 20, () => {
      const mine = room.combat.takeShots().filter((s) => s.target === a.id);
      shots.push(...mine);
      if (!kill && isDead(room.state(a.id)!)) kill = mine.at(-1);
      // Kept whole for a few rounds, then just alive, so the next one kills.
      else if (!kill) room.state(a.id)!.health = shots.length >= 4 ? 1 : MAX_HEALTH;
    });
    expect(shots.length).toBeGreaterThan(4);
    const zones = new Set(shots.map((s) => s.zone));
    expect(zones.has(undefined)).toBe(false);
    expect(zones.size).toBeGreaterThan(1);
    for (const s of shots) expect(s.head).toBe(s.zone === HitZone.Head);
    expect(kill).toBeDefined();
    expect(kill!.sever ?? false).toBe(severs(kill!.zone!));
  });

    it('officers who can see the suspect fan out instead of stacking on one spot', () => {
    const { room, a } = scene();
    const me = room.state(a.id)!;
    const ids = [0, 1, 2].map((i) => room.police.deploy(a.id, me.x + 14 + i * 0.3, me.z + 0.4 * i, 0, room.tick, i));
    run(room, 30 * 10);
    const crew = ids.map((id) => room.police.officers.get(id)!).filter((o) => o.health > 0);
    expect(crew.length).toBeGreaterThan(1);
    for (const o of crew) for (const m of crew) if (o !== m) expect(Math.hypot(o.x - m.x, o.z - m.z)).toBeGreaterThan(1);
  });

  it('shooting a pedestrian dead with a gun records the crime: a star and an officer (regression for the e2e report)', () => {
    const { room, a } = scene();
    // A stands in the open street; a person stands 8 m away, in line.
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const ped = room.peds.post(-2.55 + 0.55, 2, 0, 3);
    room.step();
    const me = room.state(a.id)!;
    const target = room.peds.peds.get(ped)!;
    const ox = me.x + 0.55;
    const yaw = Math.atan2(-(target.x - ox), -(target.z - me.z));
    const pitch = Math.atan2(1.0 - 1.5, Math.hypot(target.x - ox, target.z - me.z));
    for (let i = 0; i < 60 && target.health > 0; i++) {
      room.receiveInputs(a.id, [{ seq: i + 1, moveX: 0, moveZ: 0, yaw, pitch, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
    }
    expect(target.health).toBeLessThanOrEqual(0);
    expect(room.police.view(a.id, room.tick).stars).toBeGreaterThan(0);
    run(room, 3);
    expect(room.police.officers.size).toBeGreaterThan(0);
  });

  it('five stars sends a bigger, armoured response', () => {
    expect(officersFor(5)).toBeGreaterThan(officersFor(4));
    const { room, a } = scene();
    for (let i = 0; i < 3; i++) room.police.record(a.id, 'bank', room.tick);
    expect(room.police.view(a.id, room.tick).stars).toBe(5);
    room.step();
    const crew = [...room.police.officers.values()];
    expect(crew.length).toBeGreaterThan(0);
    for (const o of crew) expect(o.health).toBe(OFFICER_HEALTH * ARMOURED_HEALTH_FACTOR);
    run(room, 30 * 6);
    expect(room.police.officers.size).toBeGreaterThan(officersFor(4));
  });

  it('with heat switched off, crimes add nothing; switching it off mid-chase recalls the police', () => {
    const { room, a, ped } = scene();
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    room.combat.hurt(ped, 999, room.tick, a.id);
    expect(room.police.view(a.id, room.tick)).toEqual({ stars: 0, phase: 'off', escape: 0 });
    room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    room.police.record(a.id, 'officer', room.tick);
    run(room, 3);
    expect(room.police.officers.size).toBeGreaterThan(0);
    room.receiveInputs(a.id, [{ seq: 3, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    expect(room.police.officers.size).toBe(0);
  });

  it('out of sight for long enough, a star drops and the police stand down', () => {
    const { room, a } = scene();
    room.police.record(a.id, 'defeat', room.tick);
    run(room, 2);
    expect(room.police.officers.size).toBe(1);
    // Hide far across the map, out of every officer's sight.
    const hide = { x: MAINLAND.bounds.west + 8, z: MAINLAND.bounds.north + 8 };
    run(room, ESCAPE_TICKS + 30, () => room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: hide.x, z: hide.z, vx: 0, vz: 0 }));
    expect(room.police.view(a.id, room.tick).stars).toBe(0);
    expect(room.police.officers.size).toBe(0);
  });

  it('killing an officer is worth more heat; dying clears your record', () => {
    const { room, a } = scene();
    room.police.record(a.id, 'theft', room.tick);
    run(room, 2);
    const [officer] = room.police.officers.values();
    room.combat.hurt(officer!.id, OFFICER_HEALTH, room.tick, a.id);
    expect(room.police.heat(a.id)).toBe(1 + 3);
    room.combat.hurt(a.id, MAX_HEALTH, room.tick);
    room.step();
    expect(room.police.heat(a.id)).toBe(0);
    expect([...room.police.officers.values()].filter((o) => o.health > 0)).toHaveLength(0);
  });

  it('taking a traffic car is theft, and blowing a car up is a wreck', () => {
    const room = new Room(MAINLAND, { police: true });
    const lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
    for (let i = 0; i < 1000 && signalLight(lane.group, room.tick * TICK_DT) !== 'red'; i++) room.step();
    const id = room.traffic.spawn(lane, 4, true);
    run(room, 30 * 6);
    const v = room.sim.vehicles.get(id)!;
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { x: v.x - 2.2, y: 0, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.receiveInputs(p.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    for (let i = 0; i < JACK_TICKS + JACK_APPROACH_TICKS && !room.state(p.id)!.vehicle; i++) {
      room.receiveInputs(p.id, [{ seq: 2 + i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.state(p.id)!.vehicle).toBe(id);
    expect(room.police.heat(p.id)).toBe(1);
    // Shoot up the parked Cheetah until it blows.
    room.combat.damageVehicle(1, 9999, room.tick, p.id);
    run(room, 30 * 5);
    expect(room.sim.vehicles.get(1)!.wrecked).toBe(true);
    expect(room.police.heat(p.id)).toBe(1 + 2);
  });

  it('officers walk the sidewalks round the buildings to where the suspect was seen', () => {
    const { room, a } = scene();
    // Enough heat that the chase outlasts the escape timer while the officer walks round.
    room.police.record(a.id, 'bank', room.tick);
    run(room, 2);
    const [officer] = room.police.officers.values();
    // Start the officer on a corner with a building between them and the suspect.
    const seen = { ...room.state(a.id)! };
    const blocked = room.peds.nodes.find((n) => {
      const d = Math.hypot(seen.x - n.x, seen.z - n.z);
      if (d < 25 || d > 60) return false;
      return !!room.sim.physics.raycast(n.x, 0.6, n.z, (seen.x - n.x) / d, 0, (seen.z - n.z) / d, d - 0.5);
    })!;
    expect(blocked).toBeDefined();
    officer!.x = blocked.x;
    officer!.z = blocked.z;
    officer!.nextSense = room.tick;
    let closest = Infinity;
    run(room, 30 * 25, () => {
      closest = Math.min(closest, Math.hypot(officer!.x - seen.x, officer!.z - seen.z));
      for (const b of MAINLAND.buildings) expect(Math.abs(officer!.x - b.x) < b.w / 2 - 0.3 && Math.abs(officer!.z - b.z) < b.d / 2 - 0.3).toBe(false);
    });
    expect(closest).toBeLessThan(7);
  });

  it('a knocked-down officer neither moves nor shoots, then resumes', () => {
    const { room, a, ped } = scene();
    room.combat.hurt(ped, 999, room.tick, a.id);
    room.step();
    const [officer] = room.police.officers.values();
    room.combat.blast(officer!.x + 4.5, 0.7, officer!.z, room.tick);
    expect(officer!.health).toBeGreaterThan(0);
    expect(room.snapshotPeds().find((p) => p.id === officer!.id)!.down).toBe(true);
    expect(officer!.kvx).toBeLessThan(0);
    const at = { x: officer!.x, z: officer!.z };
    const down = officer!.downUntil;
    let shots = 0;
    run(room, down - room.tick - 1, () => {
      shots += room.combat.takeShots().filter((s) => s.shooter === officer!.id).length;
    });
    expect(officer!.x).toBeLessThan(at.x - 0.5);
    expect(Math.abs(officer!.kvx)).toBe(0);
    expect(shots).toBe(0);
    run(room, 3);
    expect(room.snapshotPeds().find((p) => p.id === officer!.id)!.down).toBe(false);
    expect(KNOCKDOWN_TICKS).toBeGreaterThan(0);
  });
});

describe('police off (a player starts with the police against them off)', () => {
  const quiet = () => {
    const room = new Room(MAINLAND, { police: true, policeOn: false, cruisers: false, peds: 22 });
    const a = room.addPlayer();
    const ped = room.peds.spawn(room.peds.nodes[0]!.id, true);
    return { room, a, ped };
  };

  it('crimes bring no star and no officer, however loud', () => {
    const { room, a, ped } = quiet();
    expect(room.police.view(a.id, room.tick).phase).toBe('off');
    room.combat.hurt(ped, 999, room.tick, a.id);
    room.police.record(a.id, 'officer', room.tick);
    room.police.report(a.id, 0, 0, room.tick);
    run(room, 30 * 20);
    expect(room.police.view(a.id, room.tick)).toEqual({ stars: 0, phase: 'off', escape: 0 });
    expect(room.police.officers.size).toBe(0);
  });

  it('P turns them on for that player, and off again', () => {
    const { room, a } = quiet();
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    expect(room.police.view(a.id, room.tick).phase).toBe('clear');
    room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    expect(room.police.view(a.id, room.tick).phase).toBe('off');
  });

  it("one player's switch leaves the other's alone", () => {
    const { room, a } = quiet();
    const b = room.addPlayer();
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    room.police.record(a.id, 'defeat', room.tick);
    room.police.record(b.id, 'defeat', room.tick);
    expect(room.police.view(a.id, room.tick).stars).toBeGreaterThan(0);
    expect(room.police.view(b.id, room.tick).stars).toBe(0);
  });

  it('officers still walk the sidewalks as people, and a room without police has none', () => {
    const { room } = quiet();
    const beat = (r: Room) => r.peds.snapshot().filter((p) => p.look >= POLICE_LOOK);
    expect(beat(room).length).toBeGreaterThan(0);
    for (const o of beat(room)) expect(o.id).toBeLessThan(0xf000);
    expect(beat(new Room(MAINLAND, { police: false, peds: 22 })).length).toBe(0);
  });
});
