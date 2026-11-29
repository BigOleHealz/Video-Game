import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, isDead, MAINLAND, MAX_HEALTH, REGEN_DELAY_TICKS, RESPAWN_TICKS, WEAPONS, type InputCommand } from '@game/shared';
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
    expect(shot!.to[0]).toBeCloseTo(tower.x - tower.w / 2, 1);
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

  it('wears down and breaks a café wall chunk with enough hits', () => {
    const { room, a, tick } = duel();
    const cafe = MAINLAND.buildings.find((x) => x.id === 'cafe')!;
    // Stand south of the café and shoot its south wall at waist height.
    room.sim.setPlayer(a.id, { x: cafe.x - 0.55, y: 0, z: cafe.z + cafe.d / 2 + 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    const before = room.sim.destruction.destroyedCount;
    const fire = { seq: 0, moveX: 0, moveZ: 0, yaw: 0, pitch: Math.atan2(1 - 1.5, 8), buttons: Buttons.Fire | 0 };
    tick(fire, 3 * 20);
    expect(room.sim.destruction.destroyedCount).toBeGreaterThan(before);
  });
});
