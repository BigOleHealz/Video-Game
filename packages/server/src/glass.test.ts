import { beforeAll, describe, expect, it } from 'vitest';
import { aimRay, Buttons, initPhysics, MAX_GLASS_PER_SNAPSHOT, MAX_HEALTH, Weapon, WEAPONS, type InputCommand, type PaneRect } from '@game/shared';
import { Room } from './room';
import { BLAST_GLASS_RADIUS } from './glass';

beforeAll(() => initPhysics());

const middle = (p: PaneRect): [number, number, number] => [p.x + (p.dx * p.width) / 2, p.y + p.height / 2, p.z + (p.dz * p.width) / 2];

/**
 * A ground-floor pane a player can stand `back` metres out from and shoot square on with nothing in the way: the
 * aim ray from there reaches the facade (within the wall's thickness) and nothing nearer stops it.
 */
function clearPane(room: Room, back: number): { id: number; x: number; z: number; yaw: number; pitch: number; target: [number, number, number] } {
  const map = room.glass.map;
  for (const id of map.ids()) {
    const r = map.rect(id)!;
    if (r.y !== 0) continue;
    const target = middle(r);
    target[1] = 1.4;
    const x = target[0] + r.nx * back;
    const z = target[2] + r.nz * back;
    // Face the glass, then correct for the shoulder the aim ray starts from.
    let yaw = Math.atan2(r.nx, r.nz);
    let pitch = 0;
    for (let i = 0; i < 3; i++) {
      const o = aimRay(x, 0, z, yaw, 0);
      yaw = Math.atan2(-(target[0] - o.ox), -(target[2] - o.oz));
      pitch = Math.atan2(target[1] - o.oy, Math.hypot(target[0] - o.ox, target[2] - o.oz));
    }
    const ray = aimRay(x, 0, z, yaw, pitch);
    const hit = room.sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, back + 2);
    if (!hit || hit.vehicle !== undefined || hit.t < back - 1) continue;
    if (map.paneAt(ray.ox + ray.dx * hit.t, ray.oy + ray.dy * hit.t, ray.oz + ray.dz * hit.t) !== id) continue;
    return { id, x, z, yaw, pitch, target };
  }
  throw new Error('no clear pane');
}

function shooter(room: Room) {
  const a = room.addPlayer();
  let seq = 0;
  const send = (input: Partial<InputCommand>, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick, ...input }]);
      room.step();
    }
  };
  return { a, send };
}

describe('breakable glass', () => {
  it('a bullet breaks the pane it hits, and each player is sent it once', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const watcher = room.addPlayer();
    const pane = clearPane(room, 6);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(room.takeGlass(a.id)).toEqual([]);
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire });
    expect(room.glass.isBroken(pane.id)).toBe(true);
    expect(room.glass.count).toBe(1);
    expect(room.takeGlass(a.id)).toEqual([pane.id]);
    expect(room.takeGlass(a.id)).toEqual([]);
    expect(room.takeGlass(watcher.id)).toEqual([pane.id]);
    // A joiner gets the whole log.
    const late = room.addPlayer();
    expect(room.takeGlass(late.id)).toEqual([pane.id]);
  });

  it('a second shot through the broken pane carries on to the wall behind', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const pane = clearPane(room, 6);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire }, WEAPONS[0]!.interval * 3);
    expect(room.glass.count).toBe(1);
  });

  it('a bat swung at a window breaks it', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const pane = clearPane(room, 0.9);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    expect(room.combat.give(a.id, Weapon.Bat, room.tick)).toBe(true);
    // Face square on: a swing goes where the body faces.
    const face = Math.atan2(room.glass.map.rect(pane.id)!.nx, room.glass.map.rect(pane.id)!.nz);
    send({ yaw: face, select: Weapon.Bat });
    send({ yaw: face, buttons: Buttons.Fire }, 30);
    expect(room.glass.isBroken(pane.id)).toBe(true);
  });

  it('a blast breaks every pane round it and none further off', () => {
    const room = new Room();
    const pane = clearPane(room, 2);
    const [x, , z] = pane.target;
    room.combat.blast(x, 1, z, room.tick);
    const near = room.glass.map.panesNear(x, 1, z, BLAST_GLASS_RADIUS);
    expect(near.length).toBeGreaterThan(1);
    expect(room.glass.count).toBe(near.length);
    for (const id of near) expect(room.glass.isBroken(id)).toBe(true);
  });

  it('a chunk coming down breaks the glass round it', () => {
    const room = new Room();
    const chunk = room.sim.destruction.chunks.find((c) => room.glass.map.panesNear(c.x, c.y, c.z, Math.max(c.hx, c.hy, c.hz) + 1).length > 0);
    expect(chunk).toBeDefined();
    room.sim.breakChunks([chunk!.id]);
    room.step();
    expect(room.glass.count).toBeGreaterThan(0);
  });

  it('a car driven into a shopfront breaks its glass', () => {
    const room = new Room();
    const pane = clearPane(room, 6);
    const r = room.glass.map.rect(pane.id)!;
    const car = room.sim.vehicles.get(1)!;
    // Nose toward the facade (a car faces -Z at yaw 0, like a player).
    room.sim.setVehicle({ ...car, x: pane.x, z: pane.z, yaw: Math.atan2(r.nx, r.nz), speed: 12, lateral: 0, spin: 0 });
    for (let i = 0; i < 30 && !room.glass.count; i++) room.step();
    expect(room.glass.count).toBeGreaterThan(0);
  });

  it('a car thrown into a shopfront breaks the glass at the height it hits, not only at the street', () => {
    const room = new Room();
    const map = room.glass.map;
    const car = room.sim.vehicles.get(1)!;
    // An upper-floor pane with open street in front of it.
    for (const id of map.ids()) {
      const r = map.rect(id)!;
      if (r.y < 3 || r.y > 6) continue;
      const [cx, , cz] = middle(r);
      const x = cx + r.nx * 7;
      const z = cz + r.nz * 7;
      if (room.sim.physics.carGround(x, z).y !== 0 || room.sim.physics.raycast(x, r.y + 1, z, -r.nx, 0, -r.nz, 8)?.t === undefined) continue;
      if (room.sim.physics.raycast(x, r.y + 1, z, -r.nx, 0, -r.nz, 8)!.t < 6) continue;
      // Flying at the pane's height, heading for the facade and tumbling.
      room.sim.setVehicle({ ...car, x, z, y: r.y, vy: 2, yaw: Math.atan2(r.nx, r.nz), speed: 14, lateral: 0, spin: 0, roll: 0.3, rollRate: 4 });
      for (let i = 0; i < 30 && !room.glass.count; i++) room.step();
      expect(room.glass.count).toBeGreaterThan(0);
      // What broke is up there, not the street-level glass.
      const broken = map.ids().filter((p) => room.glass.isBroken(p));
      expect(broken.some((p) => map.rect(p)!.y >= 2)).toBe(true);
      return;
    }
    throw new Error('no clear upper pane');
  });

  it('a player who reconnects is sent the whole log again (their page may have reloaded)', () => {
    const room = new Room();
    const p = room.addPlayer();
    const [first] = room.glass.map.ids();
    room.glass.breakNear(...middle(room.glass.map.rect(first!)!), 0.01);
    expect(room.takeGlass(p.id)).toEqual([first]);
    expect(room.takeGlass(p.id)).toEqual([]);
    room.resetConnection(p.id);
    expect(room.takeGlass(p.id)).toEqual([first]);
  });

  it('a joiner catches up on a long log a snapshot-sized piece at a time', () => {
    const room = new Room();
    for (const id of room.glass.map.ids().slice(0, MAX_GLASS_PER_SNAPSHOT + 10)) room.glass.breakNear(...middle(room.glass.map.rect(id)!), 0.01);
    const p = room.addPlayer();
    expect(room.takeGlass(p.id).length).toBe(MAX_GLASS_PER_SNAPSHOT);
    expect(room.takeGlass(p.id).length).toBe(10);
  });
});
