import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { AIRCRAFT_ID_BASE, Simulation, WARSHIP_ID_BASE } from './sim';
import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { DESTROYER, isBoat, isDestroyer, VehicleModel } from './boat';
import { BAY_BOUNDS, seabedY, WATER_LEVEL } from './water';
import { CITY_WITH_BASE } from './world/military';
import { CHANNEL, girderDepth, HIGHWAY_PROFILE, PIER_XS } from './world/isla-highway';
import { CROSSING_Z } from './world/isla-larga';
import { seatCount, seatPoint } from './seats';
import {
  ANCHORAGE_SWING,
  DESTROYER_AIR_DRAFT,
  DESTROYER_ANCHORAGE,
  DESTROYER_KEEL,
  destroyerFloor,
  GROUND_LIMIT,
  girderStrike,
  moveRudder,
  moveTelegraph,
  telegraphNotch,
  TELEGRAPH_MAX,
  TELEGRAPH_MIN,
  WARSHIP_ANCHORAGES,
} from './warship';
import { decode, encode, MessageType, type VehicleSnapshot } from './net/codec';
import type { VehicleState } from './vehicle';

/** A vehicle as the server writes it into a snapshot. */
const snap = (v: VehicleState): VehicleSnapshot => ({ ...v, health: v.health ?? 250, wrecked: false, occupant: 0, police: false, siren: false, fuel: 100 }) as unknown as VehicleSnapshot;

beforeAll(() => initPhysics());

const ID = WARSHIP_ID_BASE;
type Cmd = Omit<InputCommand, 'seq'>;
const idle: Cmd = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
/** W (ahead on the telegraph) and S (astern); A and D the rudder. */
const ahead: Cmd = { ...idle, moveZ: -1 };
const astern: Cmd = { ...idle, moveZ: 1 };
const right: Cmd = { ...idle, moveX: 1 };

/** A room's sim with the destroyer at `pose` and player 1 at her helm. */
function atHelm(pose: { x: number; z: number; yaw: number } = DESTROYER_ANCHORAGE) {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.spawnWarships([pose]);
  const ship = sim.vehicles.get(ID)!;
  sim.setPlayer(1, { x: ship.x, y: ship.y, z: ship.z, vx: 0, vz: 0, yaw: ship.yaw, vehicle: ID });
  ship.driver = 1;
  let seq = 0;
  const run = (input: Cmd, ticks: number, each?: (tick: number) => boolean | void) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
      if (each?.(i)) break;
    }
  };
  /** A tap: one tick held, then let go. */
  const tap = (input: Cmd, times = 1) => {
    for (let i = 0; i < times; i++) {
      run(input, 1);
      run(idle, 1);
    }
  };
  /** Rings a notch on the telegraph from where it stands. */
  const ring = (notch: number) => {
    while (telegraphNotch(ship) < notch) tap(ahead);
    while (telegraphNotch(ship) > notch) tap(astern);
  };
  return { sim, ship, run, tap, ring };
}

describe('the destroyer', () => {
  it('is a boat of model 12 with a 152 m hull, a 9.4 m keel and a 41.5 m mast', () => {
    expect(VehicleModel.Destroyer).toBe(12);
    expect(isBoat({ model: 12 })).toBe(true);
    expect(isDestroyer({ model: 12 })).toBe(true);
    expect(DESTROYER.halfLength * 2).toBe(152);
    expect(WATER_LEVEL - DESTROYER.keel).toBeCloseTo(DESTROYER_KEEL);
    expect(DESTROYER.airDraft).toBe(DESTROYER_AIR_DRAFT);
  });

  it("has ids clear of the aircraft's and the traffic's", () => {
    expect(AIRCRAFT_ID_BASE + (CITY_WITH_BASE.aircraft ?? []).length).toBeLessThanOrEqual(WARSHIP_ID_BASE);
    expect(WARSHIP_ID_BASE + WARSHIP_ANCHORAGES.length).toBeLessThanOrEqual(100);
  });

  it('lies at an anchorage whose whole swing circle is deep water, outside the cruise channel and south of the highway', () => {
    const { x, z } = DESTROYER_ANCHORAGE;
    expect(WARSHIP_ANCHORAGES[0]).toBe(DESTROYER_ANCHORAGE);
    for (let a = 0; a < 32; a++) {
      for (const r of [0, ANCHORAGE_SWING / 2, ANCHORAGE_SWING]) {
        const px = x + Math.cos((a / 32) * 2 * Math.PI) * r;
        const pz = z + Math.sin((a / 32) * 2 * Math.PI) * r;
        expect(seabedY(CITY_WITH_BASE.lands, px, pz), `at ${px.toFixed(0)}, ${pz.toFixed(0)}`).toBeLessThan(GROUND_LIMIT - 20);
        expect(px > CHANNEL.east || px < CHANNEL.west).toBe(true);
      }
    }
    expect(z - ANCHORAGE_SWING).toBeGreaterThan(CROSSING_Z + 40);
    expect(z + ANCHORAGE_SWING).toBeLessThan(BAY_BOUNDS.south - 40);
  });

  it('seats a helmsman on the bridge, the gunners at their stations and two riders on its wings', () => {
    const v = { id: ID, model: VehicleModel.Destroyer, police: false };
    expect(seatCount(v)).toBe(8);
    const helm = seatPoint(v, 0).at;
    expect(helm[1]).toBeGreaterThan(10);
    expect(helm[2]).toBeLessThan(0);
    // The 25 mm gunners port and starboard amidships, the wings out at the bridge's rails.
    // The 25 mm gunners each on their own side (the measured mounts aren't quite mirrored: seats.test.ts).
    expect(seatPoint(v, 3).at[0]).toBeLessThan(-5);
    expect(seatPoint(v, 4).at[0]).toBeGreaterThan(5);
    expect(Math.abs(seatPoint(v, 5).at[0])).toBeGreaterThan(8);
    expect(seatPoint(v, 5).at[0]).toBe(-seatPoint(v, 6).at[0]);
  });

  it('round-trips on the wire with her telegraph lever and rudder', () => {
    const { ship, tap, run } = atHelm();
    tap(ahead, 3);
    run(right, 20);
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [], vehicles: [snap(ship)], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.vehicles[0]).toMatchObject({ model: VehicleModel.Destroyer, pitchRate: ship.pitchRate, steer: ship.steer, speed: ship.speed });
  });
});

describe('the telegraph and the rudder', () => {
  it('steps one notch a tap, and stays where it is left', () => {
    let lever = 0;
    lever = moveTelegraph(lever, 1, TICK_DT);
    expect(Math.round(lever)).toBe(1);
    lever = moveTelegraph(lever, 0, TICK_DT);
    expect(lever).toBe(1);
    for (let i = 0; i < 90; i++) lever = moveTelegraph(lever, 0, TICK_DT);
    expect(lever).toBe(1);
    lever = moveTelegraph(moveTelegraph(lever, -1, TICK_DT), 0, TICK_DT);
    expect(lever).toBe(0);
  });

  it('held, steps on every half second up to Flank, and never past Back full', () => {
    let lever = 0;
    for (let i = 0; i < 31; i++) lever = moveTelegraph(lever, 1, TICK_DT);
    // A step at once, then one at 0.5 s and 1.0 s.
    expect(Math.round(lever)).toBe(3);
    for (let i = 0; i < 300; i++) lever = moveTelegraph(lever, 1, TICK_DT);
    expect(moveTelegraph(lever, 0, TICK_DT)).toBe(TELEGRAPH_MAX);
    for (let i = 0; i < 600; i++) lever = moveTelegraph(lever, -1, TICK_DT);
    expect(moveTelegraph(lever, 0, TICK_DT)).toBe(TELEGRAPH_MIN);
  });

  it('swings the rudder while held and holds its angle when let go', () => {
    let rudder = 0;
    for (let i = 0; i < 30; i++) rudder = moveRudder(rudder, 1, TICK_DT);
    expect(rudder).toBeGreaterThan(0.35);
    expect(rudder).toBeLessThan(0.5);
    expect(moveRudder(rudder, 0, TICK_DT)).toBe(rudder);
    for (let i = 0; i < 300; i++) rudder = moveRudder(rudder, 1, TICK_DT);
    expect(rudder).toBe(1);
  });
});

describe('handling', () => {
  it('takes about 40 s from Stop to Flank, at 15 m/s', () => {
    const { ship, ring, run } = atHelm();
    ring(4);
    let t = 0;
    run(idle, 30 * 90, (i) => {
      t = i;
      return ship.speed >= 14.9;
    });
    expect(ship.speed).toBeCloseTo(15, 0);
    expect(t / 30).toBeGreaterThan(32);
    expect(t / 30).toBeLessThan(48);
  });

  it('stops from Flank in about 250 m on Back full, and goes astern', () => {
    const { ship, ring, run } = atHelm({ x: 4000, z: 270, yaw: Math.PI / 2 });
    ship.speed = 15;
    ship.pitchRate = 4;
    const x0 = ship.x;
    ring(-2);
    run(idle, 30 * 60, () => ship.speed <= 0);
    expect(x0 - ship.x).toBeGreaterThan(200);
    expect(x0 - ship.x).toBeLessThan(300);
    run(idle, 30 * 30);
    expect(ship.speed).toBeLessThan(-4);
  });

  it('turns a circle about 450 m across at Flank, heeling outward up to 6°', () => {
    // North of the highway, where the sea runs 800 m to its north wall.
    const { ship, run } = atHelm({ x: 3300, z: -350, yaw: 0 });
    ship.speed = 15;
    ship.pitchRate = 4;
    run(right, 30 * 3);
    let minX = Infinity;
    let maxX = -Infinity;
    let roll = 0;
    run(idle, 30 * 120, () => {
      minX = Math.min(minX, ship.x);
      maxX = Math.max(maxX, ship.x);
      roll = Math.max(roll, Math.abs(ship.roll));
    });
    expect(maxX - minX).toBeGreaterThan(350);
    expect(maxX - minX).toBeLessThan(560);
    expect(roll).toBeGreaterThan(0.03);
    expect(roll).toBeLessThanOrEqual((6 * Math.PI) / 180 + 1e-9);
    // Turning right (to starboard), she heels to port.
    expect(ship.roll).toBeLessThan(0);
  });

  it('barely turns with no way on, but her bow thrusters swing her about 1°/s', () => {
    const { ship, run } = atHelm();
    const yaw0 = ship.yaw;
    run(right, 30 * 3);
    run(idle, 30 * 10);
    const turned = Math.abs(ship.yaw - yaw0);
    expect(turned).toBeGreaterThan((5 * Math.PI) / 180);
    expect(turned).toBeLessThan((16 * Math.PI) / 180);
    expect(Math.hypot(ship.x - DESTROYER_ANCHORAGE.x, ship.z - DESTROYER_ANCHORAGE.z)).toBeLessThan(1);
  });

  it('rings Stop and centres the rudder when the helm is left, and coasts to a stop', () => {
    const { sim, ship, ring, run } = atHelm();
    ring(3);
    run(right, 30);
    run(idle, 30 * 20);
    sim.vehicles.get(ID)!.driver = 0;
    sim.players.delete(1);
    for (let i = 0; i < 30 * 200; i++) sim.stepUnoccupied(TICK_DT);
    expect(ship.pitchRate).toBe(0);
    expect(ship.steer).toBe(0);
    expect(ship.speed).toBe(0);
  });
});

describe('the seabed and the highway', () => {
  /** Runs her ahead at Flank from `pose` until she stops or the time is up. Returns the ship. */
  function steam(pose: { x: number; z: number; yaw: number }, seconds: number, until?: () => boolean) {
    const h = atHelm(pose);
    h.ship.speed = 15;
    h.ship.pitchRate = 4;
    h.run(idle, 30 * seconds, () => h.ship.speed === 0 || !!until?.());
    return h;
  }

  it('runs aground on the city shelf before her keel touches, stopped dead, and backs off it', () => {
    // From open water south of the mainland, steaming north at it.
    const h = steam({ x: 0, z: 700, yaw: 0 }, 120);
    const { ship } = h;
    expect(ship.speed).toBe(0);
    expect(destroyerFloor(CITY_WITH_BASE.lands, ship.x, ship.z, ship.yaw, DESTROYER.halfWidth, DESTROYER.halfLength)).toBeLessThanOrEqual(GROUND_LIMIT);
    const z = ship.z;
    h.ring(-2);
    h.run(idle, 30 * 30);
    expect(ship.z).toBeGreaterThan(z + 20);
  });

  it("grounds on the keys' bank short of Palm Cay", () => {
    const { ship } = steam({ x: 1150, z: -900, yaw: Math.PI }, 120);
    expect(ship.speed).toBe(0);
    // The bank's edge stops her well out from the island's shore (z about -532).
    expect(ship.z).toBeLessThan(-600);
  });

  it('passes the cruise channel under the high bridge, clear of the girder and the pylons', () => {
    const { ship } = steam({ x: (CHANNEL.west + CHANNEL.east) / 2, z: 400, yaw: 0 }, 50, () => false);
    expect(ship.z).toBeLessThan(CROSSING_Z - 300);
    expect(ship.speed).toBeGreaterThan(14);
  });

  it('strikes the approach girder with her mast between piers, and stops short of it', () => {
    // Between the piers at x 1210 and 1270, where the deck is still low and the water deep up to the highway.
    const x = PIER_XS.find((p) => p > 1200)! + 30;
    // The low approach: the girder's soffit is under her masthead there.
    expect(HIGHWAY_PROFILE(x) - girderDepth(x)).toBeLessThan(WATER_LEVEL + DESTROYER_AIR_DRAFT);
    const { ship } = steam({ x, z: 400, yaw: 0 }, 120);
    expect(ship.speed).toBe(0);
    expect(girderStrike(ship.x, ship.z, ship.yaw)).toBeLessThanOrEqual(0);
    // She got her bow under the deck before the mast met it.
    expect(ship.z - 76).toBeLessThan(CROSSING_Z + 20);
  });

  it('meets a pier head on as a wall', () => {
    const x = PIER_XS.find((p) => p > 3200)!;
    const { ship } = steam({ x, z: 400, yaw: 0 }, 60, () => false);
    // Stopped by the pier (and not through it): her bow short of the highway's centre line.
    expect(ship.z - 76).toBeGreaterThan(CROSSING_Z - 20);
    expect(Math.abs(ship.speed)).toBeLessThan(5);
  });
});

describe('the helm\'s prediction', () => {
  it('replays the telegraph, rudder and her creeping speed from the snapshot, in step with the server', async () => {
    const { Predictor } = await import('./prediction');
    const server = new Simulation(CITY_WITH_BASE);
    const client = new Simulation(CITY_WITH_BASE);
    server.spawnWarships([DESTROYER_ANCHORAGE]);
    const ship = server.vehicles.get(ID)!;
    server.setPlayer(1, { x: ship.x, y: ship.y, z: ship.z, vx: 0, vz: 0, yaw: ship.yaw, vehicle: ID });
    ship.driver = 1;
    const predictor = new Predictor(client, 1);
    // Vehicles through the wire, as the client gets them.
    const sync = (ack: number) => {
      const wire = decode(encode({ type: MessageType.Snapshot, tick: ack, ack, players: [], vehicles: [...server.vehicles.values()].map(snap), chunks: [], shots: [], blasts: [], peds: [] }));
      if (wire.type !== MessageType.Snapshot) throw new Error('wrong type');
      predictor.reconcile({ ...server.players.get(1)! }, wire.vehicles, ack);
    };
    sync(0);
    const inputs: InputCommand[] = [];
    let seq = 0;
    for (let i = 0; i < 4; i++) inputs.push({ seq: ++seq, ...ahead }, { seq: ++seq, ...idle });
    for (let i = 0; i < 60; i++) inputs.push({ seq: ++seq, ...right });
    for (let i = 0; i < 600; i++) inputs.push({ seq: ++seq, ...(i % 200 === 0 ? astern : idle) });
    let worst = 0;
    for (const [i, input] of inputs.entries()) {
      predictor.apply(input);
      if (i >= 5) {
        server.applyInput(1, inputs[i - 5]!, TICK_DT);
        sync(inputs[i - 5]!.seq);
        worst = Math.max(worst, Math.hypot(predictor.visual.x - predictor.state!.x, predictor.visual.z - predictor.state!.z));
      }
    }
    for (let i = inputs.length - 5; i < inputs.length; i++) server.applyInput(1, inputs[i]!, TICK_DT);
    sync(inputs.at(-1)!.seq);
    expect(Math.hypot(ship.x - DESTROYER_ANCHORAGE.x, ship.z - DESTROYER_ANCHORAGE.z)).toBeGreaterThan(20);
    expect(predictor.vehicle!.x).toBeCloseTo(ship.x, 2);
    expect(predictor.vehicle!.z).toBeCloseTo(ship.z, 2);
    expect(predictor.vehicle!.speed).toBe(ship.speed);
    // No visible correction along the way.
    expect(worst).toBeLessThan(0.05);
  });
});
