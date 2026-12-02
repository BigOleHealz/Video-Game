import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, HitZone, initPhysics, isDead, MAX_HEALTH, STARTING_WEAPONS, Weapon, weaponBit, WEAPONS, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const SNIPER = WEAPONS[Weapon.Rifle]!;

/**
 * A with the sniper rifle and B `gap` metres north (-Z) of A. `high` puts both far up in the open air, clear of every
 * wall, for shots past the city's sightlines.
 */
function range(gap: number, high = 0) {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: high, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: high, z: 10 - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (input: Omit<InputCommand, 'seq' | 'view'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  // Shoulder the rifle (switching takes a moment).
  send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0, select: Weapon.Rifle }, 10);
  /** Aims from A's eye down the scope at B, `dy` metres up from B's feet, and fires. */
  const fireAt = (dy: number): void => {
    // Held in the air, both stay put for the shot.
    for (const id of [a.id, b.id]) {
      const s = room.state(id)!;
      room.sim.setPlayer(id, { ...s, y: high, vx: 0, vz: 0, vy: 0 });
    }
    const sa = room.state(a.id)!;
    const sb = room.state(b.id)!;
    const yaw = Math.atan2(-(sb.x - sa.x), -(sb.z - sa.z));
    const pitch = Math.atan2(sb.y + dy - (sa.y + 1.55), Math.hypot(sb.x - sa.x, sb.z - sa.z));
    send({ moveX: 0, moveZ: 0, yaw, pitch, buttons: Buttons.Fire | Buttons.Aim | Buttons.Sights });
  };
  return { room, a, b, send, fireAt };
}

describe('sniper rifle', () => {
  it('is carried from the start in the testing armory', () => {
    expect(STARTING_WEAPONS & weaponBit(Weapon.Rifle)).toBeTruthy();
    expect(SNIPER.ads?.view).toBe('scope');
    expect(SNIPER.ads?.zooms?.[0]).toBe(SNIPER.ads?.fov);
  });

  it('kills with any headshot, and bursts the head (gore)', () => {
    const { room, b, fireAt } = range(40);
    room.combat.takeShots();
    fireAt(1.62);
    const shot = room.combat.takeShots().at(-1)!;
    expect(shot).toMatchObject({ target: b.id, head: true, zone: HitZone.Head, sever: true });
    expect(isDead(room.state(b.id)!)).toBe(true);
  });

  it('takes two body hits, a bolt apart', () => {
    const { room, b, send, fireAt } = range(40);
    fireAt(1.2);
    expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - SNIPER.damage);
    // Working the bolt: the trigger does nothing until it's done.
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, SNIPER.interval - 10);
    fireAt(1.2);
    expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - SNIPER.damage);
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: 0 }, 10);
    fireAt(1.2);
    expect(isDead(room.state(b.id)!)).toBe(true);
  });

  it('reaches 850 m with no drop in damage, and no further than its range', () => {
    const far = range(850, 220);
    far.room.combat.takeShots();
    far.fireAt(1.62);
    expect(far.room.combat.takeShots().at(-1)).toMatchObject({ target: far.b.id, head: true });
    expect(isDead(far.room.state(far.b.id)!)).toBe(true);
    const beyond = range(SNIPER.range + 30, 220);
    beyond.room.combat.takeShots();
    beyond.fireAt(1.2);
    expect(beyond.room.combat.takeShots().at(-1)?.target ?? 0).toBe(0);
    expect(beyond.room.state(beyond.b.id)!.health).toBe(MAX_HEALTH);
  });
});
