import { beforeAll, describe, expect, it } from 'vitest';
import { glazedDoors, HOUSES, aimRay, Buttons, glassEntry, GLASS_REPAIR_CLEAR, GLASS_REPAIR_TICKS, initPhysics, MAX_GLASS_PER_SNAPSHOT, MAX_HEALTH, PANE_GONE, PANE_HOLED, PANE_WEBBED, Weapon, WEAPONS, type InputCommand, type PaneRect } from '@game/shared';
import { Room } from './room';
import { BLAST_GLASS_RADIUS } from './glass';

beforeAll(() => initPhysics());

const middle = (p: PaneRect): [number, number, number] => [p.x + (p.dx * p.width) / 2, p.y + p.height / 2, p.z + (p.dz * p.width) / 2];

/**
 * A ground-floor pane a player can stand `back` metres out from and shoot square on with nothing in the way: the
 * aim ray from there reaches the facade (within the wall's thickness) and nothing nearer stops it.
 */
function clearPane(room: Room, back: number, building?: string): { id: number; x: number; z: number; yaw: number; pitch: number; target: [number, number, number] } {
  const map = room.glass.map;
  for (const id of map.ids()) {
    const r = map.rect(id)!;
    if (building ? r.y > 0.6 : r.y !== 0) continue;
    if (building && map.buildingOf(id) !== building) continue;
    // Without a building named: any street-level pane (every mainland kit building is a walk-in now, so a round past it goes on into the room).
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
    if (!building) {
      // What a round meets once the pane is gone: a wall or furniture in the room, not another pane.
      const t = hit.t + 0.4;
      const on = room.sim.physics.raycast(ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t, ray.dx, ray.dy, ray.dz, 60);
      if (!on || map.paneAt(ray.ox + ray.dx * (t + on.t), ray.oy + ray.dy * (t + on.t), ray.oz + ray.dz * (t + on.t)) !== null) continue;
    }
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
  it('a round holes the pane it hits, a second webs it, a third takes it out, and each player is sent each change once', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const watcher = room.addPlayer();
    const pane = clearPane(room, 6);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(room.takeGlass(a.id)).toEqual([]);
    expect(room.takeGlass(watcher.id)).toEqual([]);
    const interval = WEAPONS[0]!.interval;
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire });
    expect(room.glass.level(pane.id)).toBe(PANE_HOLED);
    expect(room.glass.isBroken(pane.id)).toBe(false);
    expect(room.takeGlass(a.id)).toEqual([glassEntry(pane.id, PANE_HOLED)]);
    expect(room.takeGlass(a.id)).toEqual([]);
    send({ yaw: pane.yaw, pitch: pane.pitch }, interval);
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire });
    expect(room.glass.level(pane.id)).toBe(PANE_WEBBED);
    send({ yaw: pane.yaw, pitch: pane.pitch }, interval);
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire });
    expect(room.glass.isBroken(pane.id)).toBe(true);
    expect(room.glass.count).toBe(1);
    expect(room.takeGlass(a.id)).toEqual([glassEntry(pane.id, PANE_GONE)]);
    // The watcher missed the steps between: they get where the pane is now, once.
    expect(room.takeGlass(watcher.id)).toEqual([glassEntry(pane.id, PANE_GONE)]);
    expect(room.takeGlass(watcher.id)).toEqual([]);
    // A joiner gets every damaged pane.
    const late = room.addPlayer();
    expect(room.takeGlass(late.id)).toEqual([glassEntry(pane.id, PANE_GONE)]);
  });

  it('shoots out the mansions\' glass, and the rounds carry on into the house through it', () => {
    for (const house of ['estate-casa-luma', 'estate-palazzo-mare']) {
      const room = new Room();
      const { a, send } = shooter(room);
      const pane = clearPane(room, 5, house);
      room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
      room.step();
      send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire }, WEAPONS[0]!.interval * 6);
      expect(room.glass.isBroken(pane.id), house).toBe(true);
      expect(room.glass.map.buildingOf(pane.id)).toBe(house);
    }
  });

  it('shoots out the glass of a mansion door, which has no collider for the round to meet', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const house = HOUSES.find((h) => h.id === 'casa')!;
    // A door with nothing in the way outside it.
    for (const d of glazedDoors(house)) {
      const out = d.alongX ? { x: 0, z: d.side } : { x: d.side, z: 0 };
      const x = d.x + out.x * 4;
      const z = d.z + out.z * 4;
      const target: [number, number, number] = [d.x, (d.bottom ?? 0) + 1.3, d.z];
      let yaw = Math.atan2(-(target[0] - x), -(target[2] - z));
      let pitch = 0;
      for (let i = 0; i < 3; i++) {
        const o = aimRay(x, (d.bottom ?? 0), z, yaw, 0);
        yaw = Math.atan2(-(target[0] - o.ox), -(target[2] - o.oz));
        pitch = Math.atan2(target[1] - o.oy, Math.hypot(target[0] - o.ox, target[2] - o.oz));
      }
      const ray = aimRay(x, d.bottom ?? 0, z, yaw, pitch);
      const hits = room.glass.map.doorsAlong(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, 6);
      if (!hits.length) continue;
      room.sim.setPlayer(a.id, { x, y: d.bottom ?? 0, z, vx: 0, vz: 0, yaw, vehicle: 0, health: MAX_HEALTH });
      room.step();
      send({ yaw, pitch, buttons: Buttons.Fire }, WEAPONS[0]!.interval * 6);
      expect(room.glass.isBroken(hits[0]!.id)).toBe(true);
      return;
    }
    throw new Error('no door to shoot');
  });

  it('one heavy round (the rifle) takes a pane out at once', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const pane = clearPane(room, 6);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.combat.give(a.id, Weapon.Rifle, room.tick); // Carried from the start under the testing armory.
    send({ yaw: pane.yaw, pitch: pane.pitch, select: Weapon.Rifle }, 40);
    send({ yaw: pane.yaw, pitch: pane.pitch, select: Weapon.Rifle, buttons: Buttons.Fire });
    expect(room.glass.isBroken(pane.id)).toBe(true);
  });

  it("a tower lobby's storefront breaks like any other, and rounds then fly on into the lobby", () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const pane = clearPane(room, 6, 'tower-c2');
    expect(room.glass.map.hollow(pane.id)).toBe(false);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire }, WEAPONS[0]!.interval * 6);
    expect(room.glass.isBroken(pane.id)).toBe(true);
    const shots = room.combat.takeShots();
    const last = shots[shots.length - 1]!;
    const f = room.sim.destruction.buildings.find((b) => b.id === 'tower-c2')!.footprint;
    // The last round ended inside the tower's walls, past the broken pane.
    expect(Math.abs(last.to[0] - f.x) < f.w / 2 - 0.1 && Math.abs(last.to[2] - f.z) < f.d / 2 - 0.1).toBe(true);
  });

  it('rounds after the pane is gone carry on to the wall behind', () => {
    const room = new Room();
    const { a, send } = shooter(room);
    const pane = clearPane(room, 6);
    room.sim.setPlayer(a.id, { x: pane.x, y: 0, z: pane.z, vx: 0, vz: 0, yaw: pane.yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    send({ yaw: pane.yaw, pitch: pane.pitch, buttons: Buttons.Fire }, WEAPONS[0]!.interval * 6);
    expect(room.glass.isBroken(pane.id)).toBe(true);
    expect(room.glass.count).toBe(1);
  });

  it('mends a pane ten minutes after its last hit, once nobody is near enough to see', () => {
    const room = new Room();
    const p = room.addPlayer();
    const [first] = room.glass.map.ids();
    const r = room.glass.map.rect(first!)!;
    const [mx, my, mz] = middle(r);
    room.sim.setPlayer(p.id, { x: mx + r.nx * 5, y: 0, z: mz + r.nz * 5, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.glass.breakNear(mx, my, mz, 0.01);
    expect(room.takeGlass(p.id)).toEqual([glassEntry(first!, PANE_GONE)]);
    // Ten minutes on with someone standing at it: still broken.
    const start = room.tick;
    room.glass.step(start + GLASS_REPAIR_TICKS + 30, [{ x: mx + r.nx * 5, z: mz + r.nz * 5 }]);
    expect(room.glass.isBroken(first!)).toBe(true);
    // Too soon, with nobody near.
    room.glass.step(start + GLASS_REPAIR_TICKS - 30, [{ x: mx + GLASS_REPAIR_CLEAR + 10, z: mz }]);
    expect(room.glass.isBroken(first!)).toBe(true);
    room.glass.step(start + GLASS_REPAIR_TICKS + 60, [{ x: mx + GLASS_REPAIR_CLEAR + 10, z: mz }]);
    expect(room.glass.level(first!)).toBe(0);
    expect(room.takeGlass(p.id)).toEqual([glassEntry(first!, 0)]);
    // Mended panes aren't sent to a joiner.
    expect(room.takeGlass(room.addPlayer().id)).toEqual([]);
  });

  it('the bank has breakable windows, and a round goes in through one that is gone', () => {
    const room = new Room();
    const map = room.glass.map;
    const bank = map.ids().filter((id) => map.buildingOf(id) === 'bank');
    expect(bank.length).toBeGreaterThanOrEqual(8);
    for (const id of bank) {
      expect(map.exact(id)).toBe(true);
      expect(map.hollow(id)).toBe(false);
    }
    const { a, send } = shooter(room);
    // A pane on the street face, shot square on from the sidewalk.
    const id = bank.find((p) => map.rect(p)!.nz === 1)!;
    const r = map.rect(id)!;
    const target: [number, number, number] = [r.x + r.dx * r.width * 0.3, 1.6, r.z];
    const x = target[0];
    const z = target[2] + 5;
    let yaw = 0;
    let pitch = 0;
    for (let i = 0; i < 3; i++) {
      const o = aimRay(x, 0, z, yaw, 0);
      yaw = Math.atan2(-(target[0] - o.ox), -(target[2] - o.oz));
      pitch = Math.atan2(target[1] - o.oy, Math.hypot(target[0] - o.ox, target[2] - o.oz));
    }
    room.sim.setPlayer(a.id, { x, y: 0, z, vx: 0, vz: 0, yaw, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.combat.give(a.id, Weapon.Rifle, room.tick); // Carried from the start under the testing armory.
    send({ yaw, pitch, select: Weapon.Rifle }, 40);
    send({ yaw, pitch, select: Weapon.Rifle, buttons: Buttons.Fire });
    expect(room.glass.isBroken(id)).toBe(true);
    room.combat.takeShots();
    send({ yaw, pitch, select: Weapon.Rifle }, 50); // The bolt (45 ticks) worked.
    send({ yaw, pitch, select: Weapon.Rifle, buttons: Buttons.Fire });
    const shots = room.combat.takeShots();
    expect(shots.length).toBe(1);
    // The second round stopped inside the hall, past the window line.
    expect(shots[shots.length - 1]!.to[2]).toBeLessThan(r.z - 0.5);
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

  it('a player who reconnects is sent every damaged pane again (their page may have reloaded)', () => {
    const room = new Room();
    const p = room.addPlayer();
    const [first] = room.glass.map.ids();
    room.glass.breakNear(...middle(room.glass.map.rect(first!)!), 0.01);
    expect(room.takeGlass(p.id)).toEqual([glassEntry(first!, PANE_GONE)]);
    expect(room.takeGlass(p.id)).toEqual([]);
    room.resetConnection(p.id);
    expect(room.takeGlass(p.id)).toEqual([glassEntry(first!, PANE_GONE)]);
  });

  it('a joiner catches up on a long log a snapshot-sized piece at a time', () => {
    const room = new Room();
    for (const id of room.glass.map.ids().slice(0, MAX_GLASS_PER_SNAPSHOT + 10)) room.glass.breakNear(...middle(room.glass.map.rect(id)!), 0.01);
    const p = room.addPlayer();
    expect(room.takeGlass(p.id).length).toBe(MAX_GLASS_PER_SNAPSHOT);
    expect(room.takeGlass(p.id).length).toBe(10);
  });
});
