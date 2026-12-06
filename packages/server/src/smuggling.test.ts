import { beforeAll, describe, expect, it } from 'vitest';
import {
  BOAT_PACKAGE_REACH,
  boatSpec,
  Buttons,
  buyerSpots,
  carryHeat,
  CITY,
  createBoat,
  createRng,
  decode,
  encode,
  FALL_TICKS,
  goodDropSpot,
  gladeDropSpot,
  gladesBedY,
  GLADE_DROP_EVERY,
  CAMP_STASH,
  CAMP_DOCK,
  CAMP_SHACK,
  inGladeBox,
  initPhysics,
  MAX_HEALTH,
  MessageType,
  MoveMode,
  PACKAGE_LIFE_TICKS,
  PACKAGE_PRICE,
  PACKAGE_SINK_RATE,
  packageY,
  passEnd,
  pickDropZone,
  planDrop,
  planeAt,
  POLICE_DELAY_TICKS,
  PURSUIT_TICKS,
  seabedY,
  SINKER_MAX_DEPTH,
  SINKER_MIN_DEPTH,
  SMUGGLE_PACKAGES,
  SMUGGLE_SINKERS,
  SMUGGLE_WARNING_TICKS,
  startSwimming,
  SmugglePhase,
  starsFor,
  SWIM_DRAFT,
  TICK_HZ,
  VehicleModel,
  WATER_LEVEL,
  ZONE_RADIUS,
  type SmugglePackage,
  type SmuggleStateMessage,
} from '@game/shared';
import { Room } from './room';
import { SmugglingRun } from './smuggling';

beforeAll(() => initPhysics());

const zoneOf = (seed = 7) => pickDropZone(CITY.lands, createRng(seed))!;

/** A room with the police off for everyone (as players start), and nobody else about. */
function setup(players = 1) {
  const room = new Room(CITY, { police: true, policeOn: false, traffic: 0, peds: 0, smuggling: false });
  const ids = Array.from({ length: players }, () => room.addPlayer().id);
  for (const id of ids) room.sim.setPlayer(id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  return { room, ids, run: room.smuggling };
}

/** Puts a swimmer's body (lying flat: feet plus SWIM_DRAFT) at (x, y, z). */
function swimAt(room: Room, id: number, x: number, y: number, z: number) {
  Object.assign(room.sim.players.get(id)!, { x, y: y - SWIM_DRAFT, z, mode: MoveMode.Swim, vehicle: 0 });
}

/** Starts a drop over a good zone at tick 0, and returns its packages (floaters first) and the tick they're all down. */
function drop(run: SmugglingRun) {
  const zone = zoneOf();
  expect(run.start(0, zone)).toBe(true);
  const packages = run.list();
  const down = Math.max(...packages.map((p) => p.land));
  return { zone, packages, down, floaters: packages.filter((p) => !p.sinker), sinkers: packages.filter((p) => p.sinker) };
}

describe('drop planning', () => {
  it('picks open water clear of land, and drops six packages inside the zone, three of them sinkers on a reachable bottom', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const zone = zoneOf(seed);
      expect(zone).not.toBeNull();
      expect(goodDropSpot(CITY.lands, zone.x, zone.z)).toBe(true);
      const { pass, packages } = planDrop(CITY.lands, createRng(seed), zone.x, zone.z, 1000, 1);
      expect(packages).toHaveLength(SMUGGLE_PACKAGES);
      expect(packages.filter((p) => p.sinker)).toHaveLength(SMUGGLE_SINKERS);
      for (const p of packages) {
        expect(goodDropSpot(CITY.lands, p.x, p.z)).toBe(true);
        expect(Math.hypot(p.x - zone.x, p.z - zone.z)).toBeLessThan(ZONE_RADIUS + 20);
        expect(p.land - p.release).toBe(FALL_TICKS);
        if (p.sinker) {
          const depth = WATER_LEVEL - p.y;
          expect(depth).toBeGreaterThan(SINKER_MIN_DEPTH - 1);
          expect(depth).toBeLessThan(SINKER_MAX_DEPTH);
          expect(p.y).toBeCloseTo(seabedY(CITY.lands, p.x, p.z) + 0.2, 5);
        } else expect(p.y).toBe(WATER_LEVEL);
        // Each leaves the plane right over where it lands (give or take the chute's drift).
        const at = planeAt(pass, p.release);
        expect(Math.hypot(at.x - p.x, at.z - p.z)).toBeLessThan(16);
      }
      // The plane is well away when the pass starts and ends.
      expect(Math.hypot(pass.x - zone.x, pass.z - zone.z)).toBeGreaterThan(1000);
      const end = planeAt(pass, passEnd(pass));
      expect(Math.hypot(end.x - zone.x, end.z - zone.z)).toBeGreaterThan(1000);
    }
  });

  it('falls from the plane, floats or sinks to the bottom at its rate', () => {
    const p: SmugglePackage = { id: 1, x: 0, z: 0, y: WATER_LEVEL - 12, release: 100, land: 100 + FALL_TICKS, sinker: true };
    expect(packageY(p, 100)).toBeCloseTo(WATER_LEVEL + 120, 5);
    expect(packageY(p, 100 + FALL_TICKS / 2)).toBeCloseTo(WATER_LEVEL + 60, 5);
    expect(packageY(p, p.land)).toBeCloseTo(WATER_LEVEL, 5);
    expect(packageY(p, p.land + TICK_HZ)).toBeCloseTo(WATER_LEVEL - PACKAGE_SINK_RATE, 5);
    expect(packageY(p, p.land + TICK_HZ * 60)).toBe(p.y);
    expect(packageY({ ...p, sinker: false, y: WATER_LEVEL }, p.land + TICK_HZ * 60)).toBe(WATER_LEVEL);
  });

  it('has a buyer off East Quay’s jetty and below Sunset Overlook, in open water', () => {
    const spots = buyerSpots(CITY.lands);
    expect(spots.map((s) => s.name)).toEqual(['East Quay Jetty', 'Sunset Overlook', "the smuggler's camp"]);
    for (const s of spots.filter((s) => !s.swamp)) expect(seabedY(CITY.lands, s.x, s.z)).toBeLessThan(WATER_LEVEL - 1);
    // The camp's airboat floats at its dock.
    const camp = spots.find((s) => s.swamp)!;
    expect(gladesBedY(camp.x, camp.z)).toBeLessThan(WATER_LEVEL - 0.5);
  });

  it('moors the buyer’s speedboat clear of every moored boat and of the land', () => {
    // A hull's footprint as corners, forward (-sin, -cos) yaw; two footprints overlap unless some edge normal separates them.
    const hull = (x: number, z: number, yaw: number, hw: number, hl: number): [number, number][] => {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + fx * a! * hl - fz * b! * hw, z + fz * a! * hl + fx * b! * hw]);
    };
    const axes = (p: [number, number][]): [number, number][] => p.map((c, i) => { const n = p[(i + 1) % p.length]!; return [n[1] - c[1], c[0] - n[0]]; });
    const overlap = (a: [number, number][], b: [number, number][]): boolean =>
      [...axes(a), ...axes(b)].every(([ax, az]) => {
        const pa = a.map(([x, z]) => x * ax + z * az), pb = b.map(([x, z]) => x * ax + z * az);
        return Math.max(...pa) > Math.min(...pb) && Math.max(...pb) > Math.min(...pa);
      });
    const speed = boatSpec({ model: VehicleModel.Speedboat });
    const air = boatSpec({ model: VehicleModel.Airboat });
    for (const s of buyerSpots(CITY.lands)) {
      // Half a metre of water all round, so even a bobbing hull never touches (the camp's airboat glides on a hand's depth).
      const spec = s.swamp ? air : speed;
      const mine = hull(s.x, s.z, s.yaw, spec.halfWidth + 0.25, spec.halfLength + 0.25);
      for (const c of mine) expect(seabedY(CITY.lands, c[0], c[1]), `${s.name} corner on land`).toBeLessThan(WATER_LEVEL - (s.swamp ? 0.4 : 1));
      // And clear of the camp's dock.
      if (s.swamp) for (const c of mine) expect(Math.abs(c[1] - CAMP_DOCK.z), `${s.name} corner on the dock`).toBeGreaterThan(CAMP_DOCK.half);
      for (const m of CITY.boats ?? []) {
        const spec = boatSpec({ model: m.model ?? VehicleModel.Paloma });
        expect(overlap(mine, hull(m.x, m.z, m.yaw, spec.halfWidth + 0.25, spec.halfLength + 0.25)), `${s.name} overlaps the boat at ${m.x}, ${m.z}`).toBe(false);
      }
    }
  });
});

describe('smuggling run', () => {
  it('warns, drops after the warning, and goes quiet once every package is gone and the plane has passed', () => {
    const { room } = setup();
    const run = new SmugglingRun(room.sim, room.police, createRng(3), { give: () => {}, guard: () => {} }, { first: 10, period: 5000 });
    run.step(9);
    expect(run.state).toBe(SmugglePhase.Idle);
    run.step(10);
    expect(run.state).toBe(SmugglePhase.Warning);
    expect(run.list()).toHaveLength(SMUGGLE_PACKAGES);
    run.step(10 + SMUGGLE_WARNING_TICKS);
    expect(run.state).toBe(SmugglePhase.Live);
    const last = Math.max(...run.list().map((p) => p.land));
    run.step(last + PACKAGE_LIFE_TICKS - 1);
    expect(run.list().length).toBeGreaterThan(0);
    run.step(last + PACKAGE_LIFE_TICKS);
    expect(run.list()).toHaveLength(0);
    expect(run.state).toBe(SmugglePhase.Idle);
    // The next one comes a period after the last warning.
    run.step(5009);
    expect(run.state).toBe(SmugglePhase.Idle);
    run.step(5010);
    expect(run.state).toBe(SmugglePhase.Warning);
  });

  it('is off in zombie rooms', () => {
    const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    expect(room.smuggling.enabled).toBe(false);
  });

  it('lets nobody take a package still on its chute; once down, the nearer swimmer gets it, and the lower id on a tie', () => {
    const { room, ids, run } = setup(3);
    const { floaters } = drop(run);
    const [a, b, c] = ids as [number, number, number];
    const f = floaters[0]!;
    swimAt(room, a, f.x + 1, WATER_LEVEL, f.z);
    swimAt(room, b, f.x - 0.5, WATER_LEVEL, f.z);
    run.step(f.land - 1);
    expect(run.carried(a) + run.carried(b)).toBe(0);
    run.step(f.land);
    expect(run.carried(b)).toBe(1);
    expect(run.carried(a)).toBe(0);
    // A tie: the same distance either side.
    const g = floaters[1]!;
    swimAt(room, c, g.x + 1, WATER_LEVEL, g.z);
    swimAt(room, a, g.x - 1, WATER_LEVEL, g.z);
    run.step(g.land);
    expect(run.carried(a)).toBe(1);
    expect(run.carried(c)).toBe(0);
    expect(run.list().some((p) => p.id === f.id || p.id === g.id)).toBe(false);
  });

  it('takes a sinker only once a diver reaches it on the bottom', () => {
    const { room, ids, run } = setup();
    const { sinkers } = drop(run);
    const s = sinkers[0]!;
    const id = ids[0]!;
    swimAt(room, id, s.x, WATER_LEVEL - 0.3, s.z);
    run.step(s.land + 60 * TICK_HZ);
    expect(run.carried(id)).toBe(0);
    swimAt(room, id, s.x + 0.5, s.y + 0.6, s.z);
    run.step(s.land + 60 * TICK_HZ + 1);
    expect(run.carried(id)).toBe(1);
  });

  it('lets a boat’s driver scoop up a floater alongside, but not a passenger', () => {
    const { room, ids, run } = setup(2);
    const { floaters } = drop(run);
    const f = floaters[0]!;
    const [driver, rider] = ids as [number, number];
    room.sim.setVehicle({ ...createBoat(0xa000, f.x + BOAT_PACKAGE_REACH - 0.5, f.z, 0, VehicleModel.Speedboat), driver });
    Object.assign(room.sim.players.get(driver)!, { x: f.x + 2, z: f.z, vehicle: 0xa000, mode: undefined });
    Object.assign(room.sim.players.get(rider)!, { x: f.x, z: f.z, vehicle: 0xa000, seat: 1, mode: undefined });
    run.step(f.land);
    expect(run.carried(driver)).toBe(1);
    expect(run.carried(rider)).toBe(0);
  });

  it('holds a carrier at two stars and more per package, switching the police on for them until they sell, and the buyer pays', () => {
    const { room, ids, run } = setup();
    const { floaters } = drop(run);
    const id = ids[0]!;
    expect(room.police.sessions.get(id)!.enabled).toBe(false);
    swimAt(room, id, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    let tick = floaters[0]!.land;
    run.step(tick);
    expect(run.carried(id)).toBe(1);
    expect(room.police.sessions.get(id)!.enabled).toBe(true);
    expect(starsFor(room.police.heat(id))).toBe(2);
    expect(run.holdsPolice(id)).toBe(true);
    swimAt(room, id, floaters[1]!.x, WATER_LEVEL, floaters[1]!.z);
    tick = Math.max(tick, floaters[1]!.land) + 1;
    run.step(tick);
    expect(run.carried(id)).toBe(2);
    expect(room.police.heat(id)).toBeGreaterThanOrEqual(carryHeat(2));
    expect(starsFor(room.police.heat(id))).toBe(3);
    // Swim up to the buyer.
    const spot = run.buyerSpot!;
    swimAt(room, id, spot.x + 3, WATER_LEVEL, spot.z);
    run.step(tick + 1);
    expect(run.carried(id)).toBe(0);
    expect(room.economy.cash(id)).toBe(2 * PACKAGE_PRICE);
    // The police go back off, as this player had them.
    expect(room.police.sessions.get(id)!.enabled).toBe(false);
    expect(run.holdsPolice(id)).toBe(false);
  });

  it('won’t deal while the police are in pursuit', () => {
    const { room, ids, run } = setup();
    const { floaters } = drop(run);
    const id = ids[0]!;
    swimAt(room, id, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    let tick = floaters[0]!.land;
    run.step(tick);
    const spot = run.buyerSpot!;
    swimAt(room, id, spot.x, WATER_LEVEL, spot.z + 2);
    room.police.spot(id, spot.x, spot.z, tick);
    run.step(++tick);
    expect(run.carried(id)).toBe(1);
    expect(run.inPursuit(id, tick)).toBe(true);
    tick += PURSUIT_TICKS;
    run.step(tick);
    expect(run.carried(id)).toBe(0);
    expect(room.economy.cash(id)).toBe(PACKAGE_PRICE);
  });

  it('drops a dead carrier’s packages where they fell, for anyone to take, and puts their police back', () => {
    const { room, ids, run } = setup(2);
    const { floaters } = drop(run);
    const [a, b] = ids as [number, number];
    const f = floaters[0]!;
    swimAt(room, a, f.x, WATER_LEVEL, f.z);
    run.step(f.land);
    swimAt(room, a, f.x + 20, WATER_LEVEL, f.z + 20);
    const before = run.list().length;
    const me = room.sim.players.get(a)!;
    me.health = 0;
    run.playerDied(a, me.x, me.y, me.z, f.land + 5, true);
    expect(run.carried(a)).toBe(0);
    expect(room.police.sessions.get(a)!.enabled).toBe(false);
    const dropped = run.list().find((p) => Math.hypot(p.x - (f.x + 20), p.z - (f.z + 20)) < 1)!;
    expect(run.list()).toHaveLength(before + 1);
    expect(dropped.y).toBe(WATER_LEVEL);
    swimAt(room, b, dropped.x, WATER_LEVEL, dropped.z);
    run.step(f.land + 6);
    expect(run.carried(b)).toBe(1);
    // On land, it lies on the ground.
    run.playerDied(b, 10, 0.4, 10, f.land + 7, false);
    const onLand = run.list().find((p) => p.x === 10 && p.z === 10)!;
    expect(onLand.y).toBe(0.4);
    expect(onLand.sinker).toBe(false);
  });

  it('loses what a carrier had when they leave the room', () => {
    const { room, ids, run } = setup();
    const { floaters } = drop(run);
    const id = ids[0]!;
    swimAt(room, id, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    run.step(floaters[0]!.land);
    expect(run.carried(id)).toBe(1);
    room.removePlayer(id);
    expect(run.carried(id)).toBe(0);
    expect(run.stateMessage().carriers).toHaveLength(0);
  });

  it('sends the marine unit to the zone a minute after splashdown, and its boats go after a carrier they see', () => {
    const room = new Room(CITY, { police: true, policeOn: false, traffic: 0, peds: 0, smuggling: false });
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const run = room.smuggling;
    const { floaters, zone } = drop(run);
    const firstLand = Math.min(...run.list().map((p) => p.land));
    swimAt(room, id, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    run.step(floaters[0]!.land);
    expect(run.carried(id)).toBe(1);
    run.step(firstLand + POLICE_DELAY_TICKS - 1);
    expect(room.patrol.boats.size).toBe(0);
    run.step(firstLand + POLICE_DELAY_TICKS);
    expect(room.patrol.boats.size).toBe(2);
    for (const b of room.patrol.boats.values()) {
      const v = room.sim.vehicles.get(b.id)!;
      expect(Math.hypot(v.x - zone.x, v.z - zone.z)).toBeLessThan(200);
      expect(v.police).toBe(true);
    }
    // Bring a boat right up to the carrier: it sees them and gives chase.
    const [boat] = [...room.patrol.boats.values()];
    const v = room.sim.vehicles.get(boat!.id)!;
    const me = room.sim.players.get(id)!;
    // Treading water at the surface (not deep enough under to hide).
    startSwimming(me, me.x, me.z);
    v.x = me.x + 25;
    v.z = me.z;
    boat!.nextSight = 0;
    for (let i = 0; i < 3; i++) room.step();
    expect(boat!.mode).toBe('chase');
    expect(boat!.target).toBe(id);
  });

  it('round-trips the wire, and sends a newcomer the state', () => {
    const { room, ids, run } = setup();
    const { floaters } = drop(run);
    swimAt(room, ids[0]!, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    run.step(floaters[0]!.land);
    const message = run.stateMessage();
    const back = decode(encode(message)) as SmuggleStateMessage;
    expect(back.type).toBe(MessageType.SmuggleState);
    expect(back.round).toBe(message.round);
    expect(back.phase).toBe(SmugglePhase.Live);
    expect(back.buyer).toBe(message.buyer);
    expect(back.zone.x).toBeCloseTo(message.zone.x, 1);
    expect(back.pass.start).toBe(message.pass.start);
    expect(back.pass.yaw).toBeCloseTo(message.pass.yaw, 3);
    expect(back.carriers).toEqual([{ id: ids[0], count: 1 }]);
    expect(back.packages).toHaveLength(message.packages.length);
    for (let i = 0; i < back.packages.length; i++) {
      const p = back.packages[i]!;
      const q = message.packages[i]!;
      expect(p.id).toBe(q.id);
      expect(p.x).toBeCloseTo(q.x, 1);
      expect(p.y).toBeCloseTo(q.y, 1);
      expect(p.release).toBe(q.release);
      expect(p.land).toBe(q.land);
      expect(p.sinker).toBe(q.sinker);
    }
    const sent: number[] = [];
    run.flush(ids, (id) => sent.push(id));
    expect(sent).toEqual(ids);
    sent.length = 0;
    run.flush(ids, (id) => sent.push(id));
    expect(sent).toEqual([]);
    const late = room.addPlayer().id;
    run.flush([...ids, late], (id) => sent.push(id));
    expect(sent).toEqual([late]);
  });

  it('ignores the police switch while a carrier holds packages', () => {
    const { room, ids, run } = setup();
    const { floaters } = drop(run);
    const id = ids[0]!;
    swimAt(room, id, floaters[0]!.x, WATER_LEVEL, floaters[0]!.z);
    run.step(floaters[0]!.land);
    expect(room.police.sessions.get(id)!.enabled).toBe(true);
    room.receiveInputs(id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Police }]);
    room.step();
    expect(run.holdsPolice(id)).toBe(true);
    expect(room.police.sessions.get(id)!.enabled).toBe(true);
  });
});

describe('swamp drops and the smuggler\'s camp', () => {
  /** A room whose run plans drops (none come on their own for a long while). */
  function live(players = 1) {
    const room = new Room(CITY, { police: true, policeOn: false, traffic: 0, peds: 0 });
    const ids = Array.from({ length: players }, () => room.addPlayer().id);
    for (const id of ids) room.sim.setPlayer(id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    return { room, ids, run: room.smuggling };
  }

  it('brings every third drop in over the swamp, with the buyer at the camp, and only then', () => {
    const { run } = live();
    const camp = buyerSpots(CITY.lands).findIndex((s) => s.swamp);
    const swamp: boolean[] = [];
    for (let k = 0; k < 2 * GLADE_DROP_EVERY; k++) {
      expect(run.start(k * 100000)).toBe(true);
      swamp.push(run.overSwamp);
      const m = run.stateMessage();
      expect(m.buyer === camp).toBe(run.overSwamp);
      expect(inGladeBox(m.zone.x, m.zone.z)).toBe(run.overSwamp);
    }
    expect(swamp).toEqual([false, false, true, false, false, true]);
  });

  it('lands the swamp\'s packages on the marsh: floaters at the surface, sinkers on the bed of deep water', () => {
    const { run } = live();
    expect(run.start(0, undefined, true)).toBe(true);
    const packages = run.list();
    expect(packages).toHaveLength(SMUGGLE_PACKAGES);
    for (const p of packages) {
      expect(gladeDropSpot(CITY.lands, p.x, p.z)).toBe(true);
      if (p.sinker) {
        expect(p.y).toBeCloseTo(gladesBedY(p.x, p.z) + 0.2, 5);
        expect(WATER_LEVEL - gladesBedY(p.x, p.z)).toBeGreaterThanOrEqual(0.9);
      } else expect(p.y).toBe(WATER_LEVEL);
    }
  });

  it('sends no police boats to a swamp drop: they can\'t follow into the flats', () => {
    const { room, ids, run } = live();
    const guarded: number[] = [];
    (run as unknown as { hooks: { guard: (...a: number[]) => void } }).hooks.guard = (x) => guarded.push(x);
    expect(run.start(0, undefined, true)).toBe(true);
    const p = run.list()[0]!;
    Object.assign(room.sim.players.get(ids[0]!)!, { x: 0, z: 0 });
    for (let t = 0; t <= p.land + POLICE_DELAY_TICKS + 10; t += 15) run.step(t);
    expect(guarded).toEqual([]);
  });

  it('pays the stash at once from the footlocker, then it\'s empty for twenty minutes', () => {
    const { room, ids, run } = live(2);
    const [a, b] = ids as [number, number];
    const at = { x: CAMP_STASH.x + 0.7, y: CAMP_SHACK.floor, z: CAMP_STASH.z };
    // Not from across the shack.
    room.sim.setPlayer(a, { ...at, x: at.x + 4, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    expect(run.use(a, 10)).toBe(false);
    room.sim.setPlayer(a, { ...at, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    expect(run.use(a, 10)).toBe(true);
    expect(room.economy.cash(a)).toBe(CAMP_STASH.cash);
    expect(run.stateMessage().stash).toBe(10 + CAMP_STASH.refillSeconds * TICK_HZ);
    // Holding the key, or the next player in, finds it empty.
    expect(run.use(a, 11)).toBe(false);
    room.sim.setPlayer(b, { ...at, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    expect(run.use(b, 12)).toBe(false);
    const full = 10 + CAMP_STASH.refillSeconds * TICK_HZ;
    run.step(full);
    expect(run.stateMessage().stash).toBe(0);
    expect(run.use(b, full + 1)).toBe(true);
    expect(room.economy.cash(b)).toBe(CAMP_STASH.cash);
    // It round-trips the wire.
    const back = decode(encode(run.stateMessage())) as SmuggleStateMessage;
    expect(back.stash).toBe(run.stateMessage().stash);
  });

  it('has no stash or drops in zombie rooms', () => {
    const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    const id = room.addPlayer().id;
    room.sim.setPlayer(id, { x: CAMP_STASH.x + 0.7, y: CAMP_SHACK.floor, z: CAMP_STASH.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    expect(room.smuggling.use(id, 10)).toBe(false);
  });
});
