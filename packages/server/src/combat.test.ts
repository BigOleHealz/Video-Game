import { beforeAll, describe, expect, it } from 'vitest';
import { BLAST_RADIUS, Buttons, initPhysics, isDead, isDown, KNOCKDOWN_BLAST_FRACTION, KNOCKDOWN_TICKS, MAINLAND, MAX_HEALTH, MAX_REWIND_TICKS, REGEN_DELAY_TICKS, RESPAWN_TICKS, WEAPONS, type InputCommand } from '@game/shared';
import { HitZone, type ShotEvent } from '@game/shared';
import { MarinePhase, Species } from '@game/shared';
import { carSubmerged, CITY, createVehicle, HARBOR_BEACH, isBoat, seabedY } from '@game/shared';
import { SUNK_TICKS } from './combat';
import { Room } from './room';

beforeAll(() => initPhysics());

/** Two players in the avenue, B standing `gap` metres north (-Z) of A. */
function duel(gap = 12) {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: 0, z: 10 - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  /** A aims at B's chest (aim ray starts over A's right shoulder, so yaw corrects for it). */
  const aimAt = (dy = 1.0, buttons = Buttons.Fire): InputCommand => {
    const sa = room.state(a.id)!;
    const sb = room.state(b.id)!;
    const ox = sa.x + Math.cos(0) * 0.55;
    const yaw = Math.atan2(-(sb.x - ox), -(sb.z - sa.z));
    const pitch = Math.atan2(sb.y + dy - (sa.y + 1.5), Math.hypot(sb.x - ox, sb.z - sa.z));
    return { seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, view: room.tick, buttons };
  };
  const tick = (input: InputCommand | null, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      if (input) room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  return { room, a, b, aimAt, tick };
}

describe('combat', () => {
  it('a body shot takes the carbine damage and a headshot more, with a shot event for tracers', () => {
    const { room, b, aimAt, tick } = duel();
    tick(aimAt(1.0));
    expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - WEAPONS[0]!.damage);
    const [shot] = room.combat.takeShots();
    expect(shot).toMatchObject({ target: b.id, head: false });
    tick(null, WEAPONS[0]!.interval);
    tick(aimAt(1.62));
    expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - WEAPONS[0]!.damage * (1 + WEAPONS[0]!.headshot));
    expect(room.combat.takeShots().at(-1)).toMatchObject({ target: b.id, head: true });
  });

  it('says which part each round hit, and that the killing one took it off (gore)', () => {
    const { room, b, aimAt, tick } = duel();
    // B faces north, away from A: a hit at knee height is a calf, and a body shot is the torso, with nothing severed.
    tick(aimAt(0.3));
    let shot = room.combat.takeShots().at(-1)!;
    expect(shot.target).toBe(b.id);
    expect([HitZone.LCalf, HitZone.RCalf]).toContain(shot.zone);
    expect(shot.sever).toBeUndefined();
    tick(null, WEAPONS[0]!.interval);
    tick(aimAt(1.3));
    shot = room.combat.takeShots().at(-1)!;
    expect(shot.zone).toBeUndefined();
    // Headshots until one kills: only that one bursts the head.
    let shots: ShotEvent[] = [];
    for (let i = 0; i < 10 && !isDead(room.state(b.id)!); i++) {
      tick(null, WEAPONS[0]!.interval);
      tick(aimAt(1.62));
      shots = shots.concat(room.combat.takeShots());
    }
    expect(isDead(room.state(b.id)!)).toBe(true);
    const last = shots.at(-1)!;
    expect(last).toMatchObject({ target: b.id, head: true, zone: HitZone.Head, sever: true });
    expect(shots.slice(0, -1).every((s) => !s.sever)).toBe(true);
  });

  it('sends where each player aims, so everyone draws their gun pointing there', () => {
    const { room, a, b, tick } = duel();
    tick({ seq: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.3, view: 0, buttons: 0 });
    const players = room.snapshotPlayers();
    expect(players.find((p) => p.id === a.id)?.aim).toBeCloseTo(1.3, 6);
    // B never looked up or down: level, and left off the wire.
    expect(players.find((p) => p.id === b.id)?.aim).toBeUndefined();
  });

  it('keeps to the fire rate and magazine, then reloads', () => {
    const { room, a, aimAt, tick } = duel();
    const w = WEAPONS[0]!;
    tick(aimAt(), w.interval * w.magazine + 1);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.ammo[0]).toBe(0);
    expect(room.combat.takeShots().length).toBe(w.magazine);
    tick(aimAt(), 1);
    expect(arms.reloadUntil).toBeGreaterThan(0);
    tick(null, w.reloadTicks + 1);
    expect(arms.ammo[0]).toBe(w.magazine);
  });

  it('kills at zero health: the dead stop moving, drop out of their car, and respawn with full health', () => {
    const { room, b, aimAt, tick } = duel();
    let shots = 0;
    while (!isDead(room.state(b.id)!) && shots++ < 20) tick(aimAt(1.62), WEAPONS[0]!.interval);
    expect(isDead(room.state(b.id)!)).toBe(true);
    const at = { ...room.state(b.id)! };
    room.receiveInputs(b.id, [{ seq: 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }]);
    room.step();
    expect(room.state(b.id)!.z).toBe(at.z);
    tick(null, RESPAWN_TICKS + 1);
    const back = room.state(b.id)!;
    expect(back.health).toBe(MAX_HEALTH);
    expect(back.x).toBeCloseTo(MAINLAND.spawn.x);
  });

  it('regenerates only after a pause in damage', () => {
    const { room, b, aimAt, tick } = duel();
    tick(aimAt());
    const hurt = room.state(b.id)!.health!;
    tick(null, REGEN_DELAY_TICKS - 2);
    expect(room.state(b.id)!.health).toBe(hurt);
    tick(null, 60);
    expect(room.state(b.id)!.health).toBeGreaterThan(hurt);
  });

  it('stops at walls: a shot into a building hurts nobody behind it', () => {
    const { room, a, b, tick } = duel();
    // Put B inside 810 Brickell's footprint line of sight: aim east into its west face from the avenue.
    const tower = MAINLAND.buildings.find((x) => x.id === 'hero-810')!;
    room.sim.setPlayer(a.id, { x: 3, y: 0, z: tower.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(b.id, { x: tower.x + tower.w / 2 + 3, y: 0, z: tower.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    tick({ seq: 0, moveX: 0, moveZ: 0, yaw: -Math.PI / 2, pitch: -0.1, buttons: Buttons.Fire });
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
    const [shot] = room.combat.takeShots();
    expect(shot!.target).toBe(0);
    // Through the lobby's glass and into the lobby (it is walk-in), but never out of the far side.
    expect(shot!.to[0]).toBeGreaterThan(tower.x - tower.w / 2 - 0.1);
    expect(shot!.to[0]).toBeLessThan(tower.x + tower.w / 2 - 0.2);
  });

  it('rewinds the target to the tick the shooter saw (lag compensation)', () => {
    const { room, b, aimAt } = duel();
    const seen = aimAt(1.0);
    const sawTick = room.tick;
    // B steps two metres sideways before the shot arrives.
    const sb = room.state(b.id)!;
    room.sim.setPlayer(b.id, { ...sb, x: sb.x + 2 });
    room.step();
    room.step();
    // Without rewind this misses; aimed at where B was on the shooter's screen, it hits.
    room.receiveInputs(1, [{ ...seen, seq: 1000, view: sawTick }]);
    room.step();
    expect(room.combat.takeShots().at(-1)!.target).toBe(b.id);
    expect(room.state(b.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('rewinds a shot that took most of a second to arrive, but no further (regression: CI shots aged 15-22 ticks missed)', () => {
    const { room, b, aimAt } = duel();
    const seen = aimAt(1.0);
    const sawTick = room.tick;
    const sb = room.state(b.id)!;
    // B runs off sideways (a fleeing pedestrian's pace) while the shot waits 22 ticks.
    for (let i = 0; i < 22; i++) {
      room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: sb.x + ((i + 1) * 4) / 30 });
      room.step();
    }
    room.receiveInputs(1, [{ ...seen, seq: 1000, view: sawTick }]);
    room.step();
    expect(room.combat.takeShots().at(-1)!.target).toBe(b.id);
    // A view older than the window is clamped to its edge, so it can't reach back to where B stood long ago.
    const { room: late, b: b2, aimAt: aim2 } = duel();
    const old = aim2(1.0);
    const oldTick = late.tick;
    const s2 = late.state(b2.id)!;
    late.sim.setPlayer(b2.id, { ...s2, x: s2.x + 3 });
    for (let i = 0; i < MAX_REWIND_TICKS + 5; i++) late.step();
    late.receiveInputs(1, [{ ...old, seq: 1000, view: oldTick }]);
    late.step();
    expect(late.combat.takeShots().at(-1)!.target).toBe(0);
  });

  it('never breaks a wall chunk with gunfire, however long the burst (guns only scar walls)', () => {
    const { room, a, tick } = duel();
    const cafe = MAINLAND.buildings.find((x) => x.id === 'cafe')!;
    // Stand south of the café and shoot its south wall at waist height.
    room.sim.setPlayer(a.id, { x: cafe.x - 0.55, y: 0, z: cafe.z + cafe.d / 2 + 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    const before = room.sim.destruction.destroyedCount;
    const fire = { seq: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: Math.atan2(1 - 1.5, 8), buttons: Buttons.Fire | 0 };
    tick(fire, 3 * 20);
    expect(room.sim.destruction.destroyedCount).toBe(before);
  });

  describe('knockdown', () => {
    it('a car at speed knocks a surviving player down: no moving, no firing, up after KNOCKDOWN_TICKS', () => {
      const { room, b } = duel(30);
      room.sim.setPlayer(b.id, { x: -2, y: 0, z: -20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      const car = room.sim.vehicles.get(1)!;
      room.sim.setVehicle({ ...car, x: -2, z: -14, yaw: 0, speed: 8 });
      let downAt = 0;
      for (let i = 0; i < 40 && !downAt; i++) {
        room.step();
        if (isDown(room.state(b.id)!)) downAt = room.tick;
      }
      expect(downAt).toBeGreaterThan(0);
      expect(isDead(room.state(b.id)!)).toBe(false);
      expect(room.snapshotPlayers().find((p) => p.id === b.id)!.down).toBe(true);
      // The driverless car is parked out of the way, or it rolls on over them (a fresh hit once the cooldown ends).
      room.sim.setVehicle({ ...room.sim.vehicles.get(1)!, x: 20, z: -14, speed: 0, lateral: 0, spin: 0 });
      // Let the knockback slide finish, then inputs must not move them.
      for (let i = 0; i < 40; i++) {
        room.receiveInputs(b.id, [{ seq: 100 + i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick }]);
        room.step();
      }
      expect(room.state(b.id)!.vx).toBe(0);
      expect(room.state(b.id)!.vz).toBe(0);
      const at = { ...room.state(b.id)! };
      // B tries to walk and shoot.
      room.receiveInputs(b.id, [{ seq: 500, moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Fire, view: room.tick }]);
      room.step();
      expect(room.state(b.id)!.z).toBe(at.z);
      expect(room.combat.takeShots().filter((s) => s.shooter === b.id)).toHaveLength(0);
      for (let i = 0; i < KNOCKDOWN_TICKS + 2; i++) room.step();
      expect(isDown(room.state(b.id)!)).toBe(false);
    });

    it('a fatal blast leaves the player dead, not down; a far one does not knock down', () => {
      const { room, a, b } = duel(30);
      room.combat.blast(-2, 0.7, 10, room.tick);
      expect(isDead(room.state(a.id)!)).toBe(true);
      expect(room.state(a.id)!.down).toBe(false);
      room.sim.setPlayer(b.id, { x: -2, y: 0, z: -20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      room.combat.blast(-2 + BLAST_RADIUS * KNOCKDOWN_BLAST_FRACTION + 0.5, 0.7, -20, room.tick);
      expect(room.state(b.id)!.health).toBeLessThan(MAX_HEALTH);
      expect(isDown(room.state(b.id)!)).toBe(false);
      room.sim.setPlayer(b.id, { x: -2, y: 0, z: -20, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      room.combat.blast(-2 + 4.5, 0.7, -20, room.tick);
      expect(isDown(room.state(b.id)!)).toBe(true);
      expect(room.state(b.id)!.vx).toBeLessThan(0);
      // Hit again while down: the timer restarts.
      const until = room.combat.arms.get(b.id)!.downUntil;
      room.step();
      room.step();
      room.state(b.id)!.health = MAX_HEALTH;
      room.combat.blast(-2 + 4.5, 0.7, -20, room.tick);
      expect(room.combat.arms.get(b.id)!.downUntil).toBeGreaterThan(until);
    });
  });
});

describe('cars sunk in the bay', () => {
  it('go back to their spot (a parked car) or are cleared away (anything else) once they have lain on the seabed a while', () => {
    const room = new Room();
    room.step();
    const parked = [...room.sim.spawns.keys()].find((id) => !isBoat(room.sim.vehicles.get(id)!))!;
    const pose = room.sim.spawns.get(parked)!;
    // Out in the bay off Harbor Key's beach, on the seabed, nobody aboard.
    const x = HARBOR_BEACH.east + 40;
    const sea = (id: number) => room.sim.setVehicle({ ...room.sim.vehicles.get(id)!, x, z: -215, y: seabedY(CITY.lands, x, -215), speed: 0, driver: 0 });
    sea(parked);
    room.sim.setVehicle({ ...createVehicle(0xe000, x, -230, 0), y: seabedY(CITY.lands, x, -230) });
    expect(carSubmerged(room.sim.vehicles.get(parked)!)).toBe(true);
    for (let i = 0; i < SUNK_TICKS - 5; i++) room.step();
    expect(room.sim.vehicles.get(parked)!.x).toBeCloseTo(x, 0);
    expect(room.sim.vehicles.has(0xe000)).toBe(true);
    for (let i = 0; i < 10; i++) room.step();
    expect(room.sim.vehicles.has(0xe000)).toBe(false);
    const back = room.sim.vehicles.get(parked)!;
    expect([back.x, back.z]).toEqual([pose.x, pose.z]);
    expect(back.y).toBe(0);
  });

  it('a bullet kills a sea animal outright (it floats and bleeds), while a blast bursts it apart', () => {
    const room = new Room(CITY, { marine: true });
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const [shot, blasted] = room.marine.animals.filter((m) => m.species === Species.Shark);
    const put = (m: typeof shot) => Object.assign(m!, { x: -2, y: 1, z: -2, speed: 0 });
    const ox = -2 + 0.55;
    let seq = 0;
    for (let i = 0; i < 90 && shot!.phase !== MarinePhase.Dead && shot!.phase !== MarinePhase.Burst; i++) {
      put(shot);
      const yaw = Math.atan2(-(-2 - ox), -(-2 - 10));
      const pitch = Math.atan2(1 - 1.5, Math.hypot(-2 - ox, -12));
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
    }
    expect(shot!.phase).toBe(MarinePhase.Dead);
    put(blasted);
    room.combat.blast(-2, 1, -2, room.tick, 0, a.id);
    expect(blasted!.phase).toBe(MarinePhase.Burst);
  });
});
