import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { lampRecordsOf, MIAMI_LAMP_SPECS, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, type MiamiLampRecords } from '@game/shared/miami-tables';
import { LampColliders } from '@game/shared/miami-lamp-physics';
import { Buttons, CITY_WITH_BASE, initPhysics, MIAMI_ORIGIN, resolvePlace, TICK_DT } from '@game/shared';
import { Room } from './room';
import { MiamiZone } from './miami-zone';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 1 } as const;

/** The shipped street lights (assets/miami/street-lights.json, packet-local) as world-frame records: no built tables in tests. */
function shippedLamps(): MiamiLampRecords {
  const doc = JSON.parse(readFileSync(new URL('../../../assets/miami/street-lights.json', import.meta.url), 'utf8')) as { lamps: [number, number, number, number, number, number, 0 | 1][] };
  return lampRecordsOf(
    doc.lamps.map(([x, z, yaw, type, tint, span, mapped]) => ({ x: x + MIAMI_ORIGIN.x, z: z + MIAMI_ORIGIN.z, yaw, type: MIAMI_LAMP_TYPES[type]!, tint: MIAMI_LAMP_TINTS[tint]!, span, mapped: mapped === 1 })),
  );
}

let lamps: MiamiLampRecords;
beforeAll(() => {
  lamps = shippedLamps();
});

const COBRA = MIAMI_LAMP_TYPES.indexOf('cobra');
/** How far back along the sidewalk line the car starts from the post (m). */
const RUN_UP = 16;

/**
 * Cobra posts with a clear run along their street (no other post within a car's width of the line from the run-up's
 * start to past the post), nearest Brickell Avenue's place link first.
 */
function cobraCandidates(r: MiamiLampRecords): number[] {
  const brickell = resolvePlace(CITY_WITH_BASE, 'brickell-ave')!;
  const out: number[] = [];
  for (let i = 0; i < r.count; i++) {
    if (r.type[i] !== COBRA || r.mapped[i]) continue;
    out.push(i);
  }
  out.sort((a, b) => Math.hypot(r.x[a]! - brickell.x, r.z[a]! - brickell.z) - Math.hypot(r.x[b]! - brickell.x, r.z[b]! - brickell.z));
  return out.filter((i) => {
    const { ax, az } = along(r, i);
    for (let j = 0; j < r.count; j++) {
      if (j === i || MIAMI_LAMP_SPECS[MIAMI_LAMP_TYPES[r.type[j]!]!].radius <= 0) continue;
      const dx = r.x[j]! - r.x[i]!;
      const dz = r.z[j]! - r.z[i]!;
      const t = dx * ax + dz * az;
      if (t > -RUN_UP - 4 && t < 8 && Math.abs(-dx * az + dz * ax) < 3) return false;
    }
    return true;
  });
}

/** The street's direction at a lamp (its local +x: the arm points along local -z, over the street). */
function along(r: MiamiLampRecords, i: number): { ax: number; az: number; sx: number; sz: number } {
  const yaw = r.yaw[i]!;
  return { ax: Math.cos(yaw), az: -Math.sin(yaw), sx: -Math.sin(yaw), sz: -Math.cos(yaw) };
}

/** A room with a player at the wheel of a car in Miami, and a run at a lamp: how far past its start the car got (m). */
function driver(room: Room) {
  const p = room.addPlayer({ x: MIAMI_ORIGIN.x, z: MIAMI_ORIGIN.z, yaw: 0 });
  let seq = 0;
  const send = (moveZ: number, buttons = 0) => {
    room.receiveInputs(p.id, [{ seq: ++seq, moveX: 0, moveZ, yaw: 0, buttons }]);
    room.step();
  };
  let car = 0;
  const run = (i: number): number => {
    const { ax, az, sx, sz } = along(lamps, i);
    // On the sidewalk's line, a little toward the street, RUN_UP back from the post, facing along the street at it.
    const x0 = lamps.x[i]! - ax * RUN_UP + sx * 0.3;
    const z0 = lamps.z[i]! - az * RUN_UP + sz * 0.3;
    const yaw = lamps.yaw[i]! - Math.PI / 2;
    if (!car) {
      room.sim.setPlayer(p.id, { ...room.sim.players.get(p.id)!, x: x0 + sx * 2.5, z: z0 + sz * 2.5, vx: 0, vz: 0 });
      for (let t = 0; t < 5; t++) send(0);
      car = room.sim.parkVehicle({ x: x0, z: z0, yaw });
      for (let t = 0; t < 3; t++) send(0, t === 1 ? Buttons.Use : 0);
      expect(room.sim.players.get(p.id)!.vehicle).toBe(car);
    }
    const v = room.sim.vehicles.get(car)!;
    Object.assign(v, { x: x0, z: z0, y: room.sim.physics.carGround(x0, z0).y, yaw, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 });
    // The zone makes what's round the car (at once within 40 m), then the run.
    for (let t = 0; t < 10; t++) send(0);
    let best = 0;
    for (let t = 0; t < Math.round(4 / TICK_DT); t++) {
      send(-1);
      best = Math.max(best, (v.x - x0) * ax + (v.z - z0) * az);
    }
    return best;
  };
  return { run };
}

describe("Miami's lamp posts (#1440)", () => {
  it('stops a car driven into a cobra post, which drives past the same spot with no lamps', async () => {
    // Without lamps: find a cobra whose run along its sidewalk is clear of buildings (the car passes the post's spot).
    const bare = new Room(CITY_WITH_BASE, quiet);
    await bare.miami.ready();
    const b = driver(bare);
    let lamp = -1;
    for (const i of cobraCandidates(lamps).slice(0, 6)) {
      if (b.run(i) > RUN_UP + 3) {
        lamp = i;
        break;
      }
    }
    bare.dispose();
    expect(lamp).toBeGreaterThanOrEqual(0);
    // With the shipped lamps: the same run stops at the post (the car's nose against it, its centre short of it).
    const room = new Room(CITY_WITH_BASE, { ...quiet, miamiLamps: () => Promise.resolve(lamps) });
    await room.miami.ready();
    const d = driver(room);
    const got = d.run(lamp);
    expect(room.sim.physics.zonePostCount('miami')).toBeGreaterThan(0);
    expect(got).toBeLessThan(RUN_UP - 1);
    expect(got).toBeGreaterThan(RUN_UP - 4);
    room.dispose();
  }, 120_000);

  it('makes only the posts round the players, and frees every one at sleep: the collider count goes back where it was', async () => {
    const physics = new Room(CITY_WITH_BASE, quiet).sim.physics;
    const idle = physics.colliderCount;
    const zone = new MiamiZone(physics, { lingerSeconds: 1, lamps: () => Promise.resolve(lamps) });
    const brickell = resolvePlace(CITY_WITH_BASE, 'brickell-ave')!;
    zone.wakeFor(brickell.x, brickell.z);
    await zone.ready();
    for (let i = 0; i < 1500 && !zone.filled; i++) zone.update([brickell]);
    expect(zone.filled).toBe(true);
    const posts = physics.zonePostCount('miami');
    const all = new LampColliders(lamps);
    expect(posts).toBeGreaterThan(100);
    expect(posts).toBeLessThan(all.postCount / 3);
    expect(zone.tiles.lamps.loaded).toBeGreaterThan(0);
    // Nobody near: the zone sleeps and its posts go with everything else.
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) zone.update([]);
    expect(zone.active).toBe(false);
    expect(physics.zonePostCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(idle);
    // Woken again, it starts over (the zone's epoch) and makes them again.
    zone.wakeFor(brickell.x, brickell.z);
    for (let i = 0; i < 1500 && !zone.filled; i++) zone.update([brickell]);
    expect(physics.zonePostCount('miami')).toBe(posts);
    zone.dispose();
    expect(physics.zonePostCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(idle);
  }, 120_000);

  it('skips the lamps with no post (wall lanterns, strings of lights) and stands each post on the ground at its head height', () => {
    const r = lampRecordsOf([
      { x: 100, z: 100, yaw: 0, type: 'cobra', tint: 'neutral', span: 0, mapped: false },
      { x: 110, z: 100, yaw: 0, type: 'wall-lantern', tint: 'warm', span: 0, mapped: false },
      { x: 120, z: 100, yaw: 0, type: 'string-lights', tint: 'amber', span: 12, mapped: false },
      { x: 400, z: 100, yaw: 0, type: 'mast-twin', tint: 'neutral', span: 0, mapped: false },
    ]);
    const made: { key: number; posts: { x: number; y: number; z: number; radius: number; height: number }[] }[] = [];
    const host = {
      zoneOpen: () => true,
      zoneEpoch: () => 1,
      addZonePosts: (_zone: 'miami', key: number, posts: readonly { x: number; y: number; z: number; radius: number; height: number }[]) => {
        made.push({ key, posts: posts.map((p) => ({ ...p })) });
        return true;
      },
      removeZonePosts: () => true,
      zonePostCount: () => made.reduce((s, m) => s + m.posts.length, 0),
    };
    const c = new LampColliders(r, null);
    expect(c.postCount).toBe(2);
    expect(c.cellCount).toBe(2);
    expect(c.build(host, [{ x: 100, z: 100 }], 1)).toBe(1);
    expect(made[0]!.posts).toEqual([{ x: 100, y: 0, z: 100, radius: MIAMI_LAMP_SPECS.cobra.radius, height: MIAMI_LAMP_SPECS.cobra.height }]);
    // The next cell waits for the next call's budget.
    expect(c.done(host)).toBe(false);
    expect(c.build(host, [{ x: 100, z: 100 }], 1)).toBe(1);
    expect(made[1]!.posts[0]!.radius).toBe(MIAMI_LAMP_SPECS['mast-twin'].radius);
    expect(c.done(host)).toBe(true);
  });
});
