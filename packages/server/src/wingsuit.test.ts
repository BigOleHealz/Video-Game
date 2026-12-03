import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CHUTE_OPEN, CITY_WITH_BASE, initPhysics, isDead, JET_SIDE, MAX_HEALTH, MoveMode, WING, WING_OPEN_TICKS } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const room = () => new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
const SPAWN = { x: CITY_WITH_BASE.spawn.x, z: CITY_WITH_BASE.spawn.z };
/** Steps the room `ticks` times with player `id` sending an idle input each tick. */
function fly(r: Room, id: number, ticks: number): void {
  for (let t = 0; t < ticks; t++) {
    r.receiveInputs(id, [{ seq: t + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
    r.step();
  }
}

describe('wingsuit crashes on the server', () => {
  it('flying into the ground at speed kills, and everyone is told so for the gore', () => {
    const r = room();
    const me = r.addPlayer();
    r.sim.setPlayer(me.id, { ...SPAWN, y: 30, vx: 0, vz: -8, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, vy: -30, wingPitch: 0, wingBank: 0 });
    fly(r, me.id, 60);
    expect(isDead(r.sim.players.get(me.id)!)).toBe(true);
    expect(r.combat.takeSquashed()).toContain(me.id);
    r.dispose();
  });

  it('a slower crash hurts and knocks down without the gore', () => {
    const r = room();
    const me = r.addPlayer();
    // Touching down at 12 m/s across and 6 m/s down: an impact of about 8 m/s.
    r.sim.setPlayer(me.id, { ...SPAWN, y: 1.5, vx: 0, vz: -12, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, vy: -6, wingPitch: 0, wingBank: 0 });
    fly(r, me.id, 15);
    const p = r.sim.players.get(me.id)!;
    expect(isDead(p)).toBe(false);
    expect(p.health).toBeLessThan(MAX_HEALTH);
    expect(r.combat.takeSquashed()).not.toContain(me.id);
    r.dispose();
  });

  it('puts the glide in the snapshot: sink rate, pitch and bank', () => {
    const r = room();
    const me = r.addPlayer();
    r.sim.setPlayer(me.id, { ...SPAWN, y: 300, vx: 0, vz: -40, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, vy: -15, wingPitch: 0, wingBank: 0 });
    fly(r, me.id, 1);
    const snap = r.snapshotPlayers().find((p) => p.id === me.id)!;
    expect(snap.side).toBe(WING);
    expect(snap.vy).toBeLessThan(-10);
    expect(snap.wingPitch).toBe(0);
    r.dispose();
  });

  it('Space out of a glide opens the canopy even for someone wearing the jetpack', () => {
    // The pack flies on the fall's mode too; its side must be its own, and a glider's Space is the parachute.
    expect(WING).not.toBe(JET_SIDE);
    const r = room();
    const me = r.addPlayer();
    r.sim.setPlayer(me.id, { ...SPAWN, y: 300, vx: 0, vz: -40, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, vy: -15, wingPitch: 0, wingBank: 0, jetpack: true });
    r.receiveInputs(me.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Jump }]);
    r.step();
    expect(r.sim.players.get(me.id)!.side).toBe(CHUTE_OPEN);
    r.dispose();
  });
});

describe('fatal falls', () => {
  const drop = (from: number, water = false) => {
    const r = room();
    const me = r.addPlayer();
    const at = water ? { x: -2000, z: -2000 } : SPAWN;
    r.sim.setPlayer(me.id, { ...at, y: from, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, move: 0, vy: 0 });
    fly(r, me.id, 150);
    const dead = isDead(r.sim.players.get(me.id)!);
    const out = { dead, splat: r.combat.takeSplatted().includes(me.id), gib: r.combat.takeSquashed().includes(me.id) };
    r.dispose();
    return out;
  };
  it('a lethal drop splats the body for everyone', () => {
    expect(drop(22)).toEqual({ dead: true, splat: true, gib: false });
  });
  it('a very high drop bursts it as under rubble', () => {
    expect(drop(60)).toEqual({ dead: true, splat: false, gib: true });
  });
  it('a drop that is survived does neither', () => {
    expect(drop(8)).toEqual({ dead: false, splat: false, gib: false });
  });
  it('into the bay there is no splat', () => {
    expect(drop(40, true)).toEqual({ dead: false, splat: false, gib: false });
  });
});
