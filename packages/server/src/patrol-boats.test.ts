import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, hullDistance, MK38_PORT_SEAT, WARSHIP_ID_BASE, BAY_BOUNDS, BOAT_ID_BASE, gladeInland, Buttons, CITY, initPhysics, MAINLAND_LAND, MAX_HEALTH, MoveMode, onLand, onLandOrWall, startSwimming, SWIM_REST_Y, type PlayerState, PropKind } from '@game/shared';
import { Room } from './room';
import { HOLD_RANGE, PATROL_ID_BASE, PATROL_ID_END } from './patrol-boats';
import { CRUISER_ID_BASE, CRUISER_ID_END } from './pursuit';

beforeAll(() => initPhysics());

/** Takes the street's palms and signal poles (shared props.ts) out of a scene that isn't about them. */
function clearPoles(room: Room): void {
  for (const q of room.sim.props.props) if (q.kind === PropKind.Palm || q.kind === PropKind.Signal) room.sim.physics.setPropStanding(q.id, false);
}


const EAST = MAINLAND_LAND.east;
/** Where along the promenade the swimmer is: south of the Isla Larga highway's mouth (z -21..3). */
const SWIM_Z = 40;

/** A cruiser on dry ground: on land, or up on the highway (a road on structure over the water is still a road). */
const ashore = (room: Room, c: { x: number; y: number; z: number }) => onLand(CITY, c.x, c.z) || room.sim.physics.viaductUnder(c.x, c.z, c.y + 0.5) !== undefined;

/** A wanted swimmer `off` metres out from the east promenade, treading water. */
function swimmer(off: number, heat = 1) {
  const room = new Room(CITY, { police: true, traffic: 0, peds: 0 });
  // The boats' doing: with the street's palms and signal poles in, the first cruiser comes from further off and the
  // swimmer's one star can lapse before anyone sees them, so no boat is still out when the test looks.
  clearPoles(room);
  const p = room.addPlayer();
  room.sim.setPlayer(p.id, { x: EAST, y: 0, z: SWIM_Z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const me = room.sim.players.get(p.id)!;
  startSwimming(me, EAST + off, SWIM_Z);
  // Its body goes with it: the server steps a player who sends nothing (QUIET_STEP_TICKS) from where the body is.
  room.sim.physics.placeCharacter(p.id, me.x, me.y, me.z);
  room.step();
  for (let i = 0; i < heat; i++) room.police.record(p.id, 'theft', room.tick);
  return { room, p, me };
}

const patrols = (room: Room) => [...room.sim.vehicles.values()].filter((v) => v.id >= PATROL_ID_BASE && v.id < PATROL_ID_END);
const cruisers = (room: Room) => [...room.sim.vehicles.values()].filter((v) => v.id >= CRUISER_ID_BASE && v.id < CRUISER_ID_END);
const afloat = (x: number, z: number) => !onLandOrWall(CITY.lands, x, z, 0) && x > BAY_BOUNDS.west && x < BAY_BOUNDS.east && z > BAY_BOUNDS.north && z < BAY_BOUNDS.south;

describe('patrol boats', () => {
  it("won't follow a wanted swimmer into Sawgrass Island's creeks: the flats are a refuge", () => {
    const room = new Room(CITY, { police: true, traffic: 0, peds: 0 });
    const p = room.addPlayer();
    // In the station creek, 2.5 m deep, well inside the coast.
    const [x, z] = [1720, -1100];
    expect(gladeInland(x, z)).toBeGreaterThan(20);
    room.sim.setPlayer(p.id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const me = room.sim.players.get(p.id)!;
    startSwimming(me, x, z);
    room.sim.physics.placeCharacter(p.id, me.x, me.y, me.z);
    room.step();
    room.police.record(p.id, 'theft', room.tick);
    room.police.record(p.id, 'theft', room.tick);
    let inside = 0;
    for (let i = 0; i < 30 * 45; i++) {
      room.step();
      me.mode = MoveMode.Swim;
      for (const b of patrols(room)) if (gladeInland(b.x, b.z) > 0) inside++;
    }
    expect(inside).toBe(0);
  });

  it('come out of open water for a wanted swimmer, never touch land, hold off them and shoot', () => {
    const { room, p, me } = swimmer(30);
    let first: { x: number; z: number } | null = null;
    let closest = Infinity;
    let aground = 0;
    let lowest = MAX_HEALTH;
    for (let i = 0; i < 30 * 60; i++) {
      room.step();
      lowest = Math.min(lowest, me.health ?? MAX_HEALTH);
      // Treading water where they are.
      me.mode = MoveMode.Swim;
      const b = patrols(room)[0];
      if (!b) continue;
      first ??= { x: b.x, z: b.z };
      closest = Math.min(closest, Math.hypot(b.x - me.x, b.z - me.z));
      if (!afloat(b.x, b.z)) aground++;
    }
    expect(first).not.toBeNull();
    expect(Math.hypot(first!.x - (EAST + 30), first!.z - SWIM_Z)).toBeGreaterThanOrEqual(59);
    const snap = room.snapshotVehicles().find((v) => v.id >= PATROL_ID_BASE && v.id < PATROL_ID_END)!;
    expect(snap).toMatchObject({ police: true, siren: true, model: 1 });
    expect(aground).toBe(0);
    expect(closest).toBeLessThan(HOLD_RANGE + 6);
    expect(closest).toBeGreaterThan(HOLD_RANGE - 6);
    // Shot (by the boat's gunner and the officers at the seawall).
    expect(lowest).toBeLessThan(MAX_HEALTH);
    void p;
  });

  it('lose a diver who stays deep enough under', () => {
    const { room, me } = swimmer(30);
    let hits = 0;
    let last = me.health ?? MAX_HEALTH;
    for (let i = 0; i < 30 * 40; i++) {
      me.mode = MoveMode.Swim;
      me.y = SWIM_REST_Y - 3;
      me.air = 25;
      room.step();
      if ((me.health ?? MAX_HEALTH) < last) hits++;
      last = me.health ?? MAX_HEALTH;
    }
    expect(hits).toBe(0);
  });
});

describe('a wanted boater', () => {
  it('is run down by a patrol boat, and cruisers wait ashore instead of driving into the bay', () => {
    const room = new Room(CITY, { police: true, traffic: 0, peds: 0 });
    const p = room.addPlayer();
    const boat = room.sim.vehicles.get(BOAT_ID_BASE)!;
    room.sim.setPlayer(p.id, { x: boat.x, y: 0, z: MAINLAND_LAND.south - 0.5, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    let seq = 1;
    room.step();
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    expect(room.state(p.id)!.vehicle).toBe(BOAT_ID_BASE);
    room.police.record(p.id, 'theft', room.tick);
    let closest = Infinity;
    let wet = 0;
    for (let i = 0; i < 30 * 60; i++) {
      // Out from the wall, then round in a wide circle off the promenade.
      room.receiveInputs(p.id, [{ seq: seq++, moveX: i < 60 ? 0.6 : 0.35, moveZ: -0.7, yaw: 0, buttons: 0 }]);
      room.step();
      for (const b of patrols(room)) closest = Math.min(closest, Math.hypot(b.x - boat.x, b.z - boat.z));
      for (const c of cruisers(room)) if (!ashore(room, c)) wet++;
    }
    expect(room.state(p.id)!.vehicle).toBe(BOAT_ID_BASE);
    expect(closest).toBeLessThan(30);
    expect(wet).toBe(0);
  });
});

describe('police at the seawall', () => {
  it('cruisers stop on the road and officers shoot from the shore, never stepping into the bay', () => {
    const { room, p, me } = swimmer(8, 3);
    let wet = 0;
    let officerWet = 0;
    let parked = false;
    let lowest = MAX_HEALTH;
    for (let i = 0; i < 30 * 50; i++) {
      room.step();
      lowest = Math.min(lowest, me.health ?? MAX_HEALTH);
      me.mode = MoveMode.Swim;
      for (const c of cruisers(room)) if (!ashore(room, c)) wet++;
      for (const o of room.police.officers.values()) if (!onLand(CITY, o.x, o.z)) officerWet++;
      parked ||= [...room.pursuit.cruisers.values()].some((c) => c.mode === 'parked');
    }
    expect(wet).toBe(0);
    expect(officerWet).toBe(0);
    expect(parked).toBe(true);
    expect(lowest).toBeLessThan(MAX_HEALTH);
    void p;
  });
});


describe('police after someone aboard the destroyer', () => {
  /** A wanted player aboard the destroyer, at her anchorage, at station `seat` (0 = helm). */
  function aboardShip(seat: number) {
    const room = new Room(CITY_WITH_BASE, { police: true, policeOn: true, traffic: 0, peds: 0, warships: 1, drawbridges: false });
    // Only the boats: cruisers and helicopters have their own tests.
    room.pursuit.enabled = false;
    room.helis.enabled = false;
    clearPoles(room);
    const p = room.addPlayer();
    room.step();
    const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    let seq = 0;
    const send = (buttons = 0, select?: number): void => {
      room.receiveInputs(p.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: ship.yaw, view: room.tick, buttons, ...(select === undefined ? {} : { select }) }]);
      room.step();
    };
    room.sim.setPlayer(p.id, { x: ship.x - Math.cos(ship.yaw) * 12, y: -0.5, z: ship.z + Math.sin(ship.yaw) * 12, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(Buttons.Use);
    send();
    send();
    expect(room.state(p.id)!.vehicle).toBe(WARSHIP_ID_BASE);
    if (seat) send(0, seat);
    for (let i = 0; i < 6; i++) room.police.record(p.id, 'theft', room.tick);
    const me = room.sim.players.get(p.id)!;
    const shipHealth = ship.health;
    let lowest = MAX_HEALTH;
    let closest = Infinity;
    for (let i = 0; i < 30 * 50; i++) {
      send();
      lowest = Math.min(lowest, me.health ?? MAX_HEALTH);
      if ((me.health ?? MAX_HEALTH) < 40) me.health = MAX_HEALTH;
      for (const b of patrols(room)) {
        const d = hullDistance(ship, b.x, b.z);
        closest = Math.min(closest, d);
      }
    }
    return { room, p, ship, lowest, closest, shipHealth };
  }

  it('shoot the exposed 25 mm gunner, not the ship, and never ram her', () => {
    const { ship, closest, room, p, lowest, shipHealth } = aboardShip(MK38_PORT_SEAT);
    expect(room.sim.players.get(p.id)!.seat).toBe(MK38_PORT_SEAT);
    expect(room.police.heat(p.id)).toBeGreaterThan(0);
    expect(closest).toBeLessThan(30);
    expect(closest).toBeGreaterThan(1);
    expect(lowest).toBeLessThan(MAX_HEALTH);
    expect(ship.health).toBe(shipHealth);
  });

  it('cannot hit the helmsman inside her bridge, and leave the ship herself alone', () => {
    const { ship, closest, lowest, shipHealth } = aboardShip(0);
    expect(closest).toBeLessThan(30);
    expect(closest).toBeGreaterThan(1);
    expect(lowest).toBe(MAX_HEALTH);
    expect(ship.health).toBe(shipHealth);
  });
});

void ({} as PlayerState);
