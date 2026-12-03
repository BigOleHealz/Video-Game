import { beforeAll, describe, expect, it } from 'vitest';
import {
  aimHeight,
  Buttons,
  CITY_WITH_BASE,
  FLYER_TARGET,
  initPhysics,
  isDead,
  WING_FUEL_FULL,
  WING,
  MAX_HEALTH,
  MoveMode,
  RUNWAY_X,
  shoulderFrame,
  SHOULDER_LOCK_TICKS,
  Weapon,
  type InputCommand,
  type SimPlayer,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('the jet wing on the server', () => {
  it('X in a high free fall lights it: the snapshot carries the glide, throttle and fuel, and it flies on', () => {
    const r = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, traffic: 0, peds: 0, rebuildAfter: 1e9 });
    const me = r.addPlayer();
    const { x, z } = CITY_WITH_BASE.spawn;
    r.sim.setPlayer(me.id, { x, y: 300, z, vx: 0, vz: -10, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, move: 20, side: 0 });
    let seq = 0;
    const send = (buttons: number) => {
      r.receiveInputs(me.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons }]);
      r.step();
    };
    send(Buttons.Flare);
    expect(r.sim.players.get(me.id)!.side).toBe(WING);
    for (let i = 0; i < 150; i++) send(0);
    const snap = r.snapshotPlayers().find((p) => p.id === me.id)!;
    expect(snap.side).toBe(WING);
    expect(snap.wingThrottle).toBeGreaterThan(0);
    expect(snap.wingFuel).toBeLessThan(WING_FUEL_FULL);
    expect(Math.hypot(snap.vx, snap.vz)).toBeGreaterThan(15);
    r.dispose();
  });

  /** A Stinger on the runway and a jet wing flyer pinned `ahead` m north and `up` m high, turbines at `throttle`. */
  function duel(throttle: number) {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.sim.setPlayer(a.id, { x: RUNWAY_X, y: 0, z: -150, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.combat.give(a.id, Weapon.Stinger, room.tick);
    const at = { x: RUNWAY_X, y: 60, z: -150 - 200 };
    let flee = 0;
    const flyer = (): SimPlayer => ({ x: at.x, y: at.y, z: at.z, vx: 0, vz: -flee, yaw: 0, vehicle: 0, mode: MoveMode.Fall, side: WING, move: 40, vy: 0, wingPitch: 0, wingBank: 0, wingThrottle: throttle, wingFuel: 1000 });
    let seq = 0;
    let seqB = 0;
    const send = (input: Partial<Omit<InputCommand, 'seq'>>) => {
      at.z -= flee / 30;
      const health = room.sim.players.get(b.id)?.health ?? MAX_HEALTH;
      if (!isDead(room.sim.players.get(b.id)!)) room.sim.setPlayer(b.id, { ...flyer(), health });
      room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Stinger, ...input, seq: ++seq, view: room.tick }]);
      room.receiveInputs(b.id, [{ moveX: 0, moveZ: 0, yaw: 0, buttons: throttle ? 0 : Buttons.Dive, seq: ++seqB, view: room.tick }]);
      room.step();
    };
    const aim = () => {
      const p = room.state(a.id)!;
      const cy = at.y + 0.3;
      let yaw = Math.atan2(-(at.x - p.x), -(at.z - p.z));
      let pitch = 0;
      for (let i = 0; i < 3; i++) {
        const o = shoulderFrame(p.x, p.y, p.z, yaw, pitch, aimHeight(p)).origin;
        yaw = Math.atan2(-(at.x - o.x), -(at.z - o.z));
        pitch = Math.atan2(cy - o.y, Math.hypot(at.x - o.x, at.z - o.z));
      }
      return { yaw, pitch };
    };
    const hold = (buttons: number, ticks: number) => {
      for (let i = 0; i < ticks; i++) send({ ...aim(), buttons });
    };
    return { room, a, b, send, hold, flee: (s: number) => (flee = s) };
  }

  it('the Stinger locks a flyer whose turbines burn, and the missile runs them down', () => {
    const d = duel(19);
    d.hold(Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    d.hold(Buttons.Sights | Buttons.Fire, 1);
    const missile = d.room.combat.rocketList().find((r) => r.shooter === d.a.id)!;
    expect(missile.target).toBe(FLYER_TARGET + d.b.id);
    d.flee(25);
    for (let i = 0; i < 90 && d.room.combat.rocketList().length; i++) d.send({});
    expect(d.room.combat.rocketList()).toHaveLength(0);
    expect(isDead(d.room.sim.players.get(d.b.id)!)).toBe(true);
    d.room.dispose();
  });

  it('a flyer gliding with the turbines at idle is cold: no lock', () => {
    const d = duel(0);
    d.hold(Buttons.Sights, SHOULDER_LOCK_TICKS + 2);
    d.hold(Buttons.Sights | Buttons.Fire, 1);
    const missile = d.room.combat.rocketList().find((r) => r.shooter === d.a.id);
    expect(missile?.target).toBeUndefined();
    d.room.dispose();
  });
});
