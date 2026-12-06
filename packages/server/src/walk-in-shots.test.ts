import { beforeAll, describe, expect, it } from 'vitest';
import { aimRay, Buttons, CITY_WITH_BASE, doorways, facadeOutward, initPhysics, MAX_HEALTH, PANE_GONE, PANE_HOLED, sides, Weapon, WEAPONS, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * Shooting into and out of a walk-in building (the user, 2026-12-02: "I can't shoot people who are outside of the house
 * while I am inside of the house"). Rounds go out and in through doorways, windows (holing the glass, whole or gone) and
 * blown-out holes; a solid wall still stops them (guns don't break walls).
 */
function setup() {
  const room = new Room(CITY_WITH_BASE, { peds: 0, traffic: 0, police: false, cruisers: false, drawbridges: false });
  const a = room.addPlayer();
  const b = room.addPlayer();
  let seq = 0;
  const send = (input: Partial<InputCommand>, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick, ...input }]);
      room.step();
    }
  };
  /** Stands the shooter at one point and the target at another, aims at the target's chest and fires one round. */
  const shoot = (from: [number, number], at: [number, number]) => {
    room.sim.setPlayer(a.id, { x: from[0], y: 0, z: from[1], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(b.id, { x: at[0], y: 0, z: at[1], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    // Both stand where they were put (nothing there to push them aside), so the round goes where the test means.
    for (const [id, p] of [[a.id, from], [b.id, at]] as const) {
      const s = room.sim.players.get(id)!;
      expect(Math.hypot(s.x - p[0], s.z - p[1])).toBeLessThan(0.05);
    }
    let yaw = 0;
    let pitch = 0;
    for (let i = 0; i < 4; i++) {
      const o = aimRay(from[0], 0, from[1], yaw, 0);
      yaw = Math.atan2(-(at[0] - o.ox), -(at[1] - o.oz));
      pitch = Math.atan2(1.2 - o.oy, Math.hypot(at[0] - o.ox, at[1] - o.oz));
    }
    send({ yaw, pitch, select: Weapon.Sidearm }, WEAPONS[Weapon.Sidearm]!.interval + 2);
    room.combat.takeShots();
    send({ yaw, pitch, select: Weapon.Sidearm, buttons: Buttons.Fire });
    const shots = room.combat.takeShots();
    expect(shots.length).toBe(1);
    return { shot: shots[0]!, health: room.sim.players.get(b.id)!.health };
  };
  return { room, a, send, shoot };
}

// House-1: house-3's street window has a sidewalk prop 7 m out that nudges the shooter off the line.
const HOUSE = 'house-1';

interface Window {
  id: number;
  /** The middle of its glass, on the facade. */
  x: number;
  z: number;
  /** Outward normal. */
  nx: number;
  nz: number;
  /** A point on the wall beside the glass, in the same cell. */
  bx: number;
  bz: number;
}

/** Where a shooter stands `d` metres out from a point on the facade (negative: inside). */
const out = (w: Window, x: number, z: number, d: number): [number, number] => [x + w.nx * d, z + w.nz * d];

/** A ground-floor window of house-1 with wall all across its cell (no doorway beside it) and wall beside its glass. */
function window(room: Room): Window {
  const map = room.glass.map;
  for (const id of map.ids()) {
    const r = map.rect(id)!;
    if (map.buildingOf(id) !== HOUSE || r.y > 0.1) continue;
    const at = (a: number): [number, number] => [r.x + r.dx * a, r.z + r.dz * a];
    const [x, z] = at(r.width / 2);
    const beside = [0.3, r.width - 0.3].find((a) => !map.inOpening(id, at(a)[0], 1.3, at(a)[1]));
    if (!map.inOpening(id, x, 1.3, z) || beside === undefined) continue;
    const solid = [0.25, r.width / 2, r.width - 0.25].every((a) => {
      const [px, pz] = at(a);
      const hit = room.sim.physics.raycast(px - r.nx * 2.5, 1.3, pz - r.nz * 2.5, r.nx, 0, r.nz, 5);
      return hit && Math.abs(hit.t - 2.2) < 0.05;
    });
    if (!solid) continue;
    const [bx, bz] = at(beside);
    return { id, x, z, nx: r.nx, nz: r.nz, bx, bz };
  }
  throw new Error('no window');
}

describe('shooting into and out of walk-in buildings', () => {
  it('a round from inside goes out through a whole window into someone outside, holing the glass', () => {
    const { room, shoot } = setup();
    const w = window(room);
    expect(room.glass.map.hollow(w.id)).toBe(false);
    const { shot, health } = shoot(out(w, w.x, w.z, -2.5), out(w, w.x, w.z, 7));
    expect(shot.target).not.toBe(0);
    expect(health).toBeLessThan(MAX_HEALTH);
    expect(room.glass.level(w.id)).toBe(PANE_HOLED);
  });

  it('once the window is gone, rounds go out through it at full strength, and in through it from outside', () => {
    const { room, shoot } = setup();
    const w = window(room);
    room.glass.hit(w.id, 1000);
    expect(room.glass.level(w.id)).toBe(PANE_GONE);
    const whole = MAX_HEALTH - (shoot(out(w, w.x, w.z, -2.5), out(w, w.x, w.z, 7)).health ?? 0);
    expect(whole).toBeCloseTo(WEAPONS[Weapon.Sidearm]!.damage, 0);
    const back = shoot(out(w, w.x, w.z, 7), out(w, w.x, w.z, -2.5));
    expect(back.shot.target).not.toBe(0);
    expect(back.health).toBeLessThan(MAX_HEALTH);
  });

  it('a round from outside goes in through a whole window into someone inside', () => {
    const { room, shoot } = setup();
    const w = window(room);
    const { shot, health } = shoot(out(w, w.x, w.z, 7), out(w, w.x, w.z, -2.5));
    expect(shot.target).not.toBe(0);
    expect(health).toBeLessThan(MAX_HEALTH);
    expect(room.glass.level(w.id)).toBe(PANE_HOLED);
  });

  it('goes out through the open doorway', () => {
    const { shoot } = setup();
    const house = CITY_WITH_BASE.buildings.find((b) => b.id === HOUSE)!;
    const d = doorways(house, CITY_WITH_BASE)[0]!;
    const side = sides(house, CITY_WITH_BASE)[d.side]!;
    const [nx, nz] = facadeOutward(side);
    const a = (d.a0 + d.a1) / 2;
    const x = side.ox + side.dx * a;
    const z = side.oz + side.dz * a;
    const { shot, health } = shoot([x - nx * 2.5, z - nz * 2.5], [x + nx * 7, z + nz * 7]);
    expect(shot.target).not.toBe(0);
    expect(health).toBeLessThan(MAX_HEALTH);
  });

  it('the wall round a window still stops the round (guns do not break walls), and the glass stays whole', () => {
    const { room, shoot } = setup();
    const w = window(room);
    const { shot, health } = shoot(out(w, w.bx, w.bz, -2.5), out(w, w.bx, w.bz, 7));
    expect(shot.target).toBe(0);
    expect(health).toBe(MAX_HEALTH);
    // It stopped at the wall's inner face.
    expect((shot.to[0] - w.bx) * w.nx + (shot.to[2] - w.bz) * w.nz).toBeLessThan(0.01);
    expect(room.glass.level(w.id)).toBe(0);
    expect(room.sim.destruction.downIn(room.sim.destruction.buildings.find((b) => b.id === HOUSE)!)).toBe(0);
  });

  it('once a blast has blown the wall out, rounds go through the hole', () => {
    const { room, shoot } = setup();
    const w = window(room);
    const blocked = shoot(out(w, w.bx, w.bz, -2.5), out(w, w.bx, w.bz, 7));
    expect(blocked.shot.target).toBe(0);
    // The wall panels round where the round stopped come down.
    const [cx, cz] = out(w, w.bx, w.bz, -0.15);
    room.sim.breakChunks(room.sim.destruction.near(cx, 1.3, cz, 0.8).filter((id) => room.sim.destruction.chunks[id]!.kind === 'wall'));
    const hole = shoot(out(w, w.bx, w.bz, -2.5), out(w, w.bx, w.bz, 7));
    expect(hole.shot.target).not.toBe(0);
    expect(hole.health).toBeLessThan(MAX_HEALTH);
  });

  /** The shooter stood 2.5 m inside the window, square on to it, with `weapon` drawn. */
  const inside = (weapon: number) => {
    const { room, a, send, w } = (() => {
      const r = setup();
      return { ...r, w: window(r.room) };
    })();
    const [x, z] = out(w, w.x, w.z, -2.5);
    room.sim.setPlayer(a.id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const yaw = Math.atan2(-w.nx, -w.nz);
    send({ yaw, select: weapon }, 40);
    room.combat.takeBlasts();
    return { room, send, w, yaw };
  };
  /** How far out past the facade a point is (m; negative: inside). */
  const past = (w: Window, x: number, z: number): number => (x - w.x) * w.nx + (z - w.z) * w.nz;

  it('a rocket fired from inside flies out through a window that is gone and bursts outside, and bursts at a whole one', () => {
    for (const gone of [true, false]) {
      const { room, send, w, yaw } = inside(Weapon.Launcher);
      if (gone) room.glass.hit(w.id, 1000);
      send({ yaw, pitch: 0.02, select: Weapon.Launcher, buttons: Buttons.Fire });
      let blasts = room.combat.takeBlasts();
      // Long enough for one out of a street window to cross the street to whatever it meets there.
      for (let i = 0; i < 120 && !blasts.length; i++) {
        send({ yaw, pitch: 0.02, select: Weapon.Launcher });
        blasts = room.combat.takeBlasts();
      }
      expect(blasts.length).toBe(1);
      if (gone) expect(past(w, blasts[0]!.x, blasts[0]!.z)).toBeGreaterThan(3);
      else expect(Math.abs(past(w, blasts[0]!.x, blasts[0]!.z))).toBeLessThan(0.6);
    }
  });

  it('a grenade thrown from inside smashes the window and lands outside', () => {
    const { room, send, w, yaw } = inside(Weapon.Grenade);
    send({ yaw, pitch: 0.05, select: Weapon.Grenade, buttons: Buttons.Fire }, 10);
    send({ yaw, pitch: 0.05, select: Weapon.Grenade });
    const [g] = room.combat.throwables.thrownList();
    expect(g).toBeDefined();
    for (let i = 0; i < 40 && !g!.rest; i++) send({ yaw, select: Weapon.Grenade });
    expect(room.glass.level(w.id)).toBe(PANE_GONE);
    expect(past(w, g!.x, g!.z)).toBeGreaterThan(1);
  });

  it('a round fired with the right shoulder against a wall still leaves (the shoulder point is pulled out of the wall)', () => {
    const { shoot } = setup();
    // House-3's east wall's outer face is x = -32. Facing south (+z) along it, the right shoulder is towards it: the
    // over-the-shoulder point (0.55 m to the right) would be inside the wall.
    const x = -31.55;
    const { shot, health } = shoot([x, -196], [x + 0.3, -187]);
    expect(shot.from[0]).toBeGreaterThan(-32);
    expect(shot.target).not.toBe(0);
    expect(health).toBeLessThan(MAX_HEALTH);
  });
});
