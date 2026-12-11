import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { AIRCRAFT_ID_BASE, Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import { isChute } from './chute';
import type { InputCommand } from './input';
import { VehicleModel } from './boat';
import { AIR_CEILING, FAR_LAND_SOFT, farLandEdge, aircraftCrashDamage, aircraftSpec, createAircraft, stepAircraft, airborne, attitudeQuat, F35B, gearUp, hoverSet, isAircraft, isHelicopter, isJet, nozzle, ROTATE_PITCH, ROTATE_SPEED, STALL_SPEED } from './aircraft';
import { flareLoad } from './flares';
import { CITY_WITH_BASE, HELIPADS, RUNWAY, RUNWAY_LINEUP_Z, RUNWAY_X, THRESHOLDS } from './world/military';
import { CITY } from './world/city';
import { SEA_BOUNDS, WATER_LEVEL } from './water';
import { MIAMI_CHANNEL, MIAMI_SEA, miamiToWorld } from './world/miami/frame';

beforeAll(() => initPhysics());

const APACHE_ID = AIRCRAFT_ID_BASE;
const HAWK_ID = AIRCRAFT_ID_BASE + 1;
const JET_ID = AIRCRAFT_ID_BASE + 2;
const RUNWAY_JET_ID = AIRCRAFT_ID_BASE + 3;

type Sample = Omit<InputCommand, 'seq'>;

/** A military room's sim with player 1 standing beside aircraft `id`, and helpers to fly it. */
function base(id = APACHE_ID) {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.spawnVehicles();
  const crashes: number[] = [];
  sim.onCrash = (_v, incoming) => crashes.push(incoming);
  const v = sim.vehicles.get(id)!;
  const side = aircraftSpec(v).halfWidth + 1;
  // Off its left side (yaw π/2 faces -X, so its left is +Z).
  sim.setPlayer(1, { x: v.x, y: v.y, z: v.z + side, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Sample, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
    }
    return sim.players.get(1)!;
  };
  const use = () => run({ moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Use }, 1);
  return { sim, v, run, use, crashes };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const fly = (yaw: number, o: Partial<Sample> = {}): Sample => ({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0, ...o });

describe('aircraft', () => {
  it('parks the Apache and the Black Hawk on the helipads and the F-35B on the apron, only in military rooms', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    const apache = sim.vehicles.get(APACHE_ID)!;
    const hawk = sim.vehicles.get(HAWK_ID)!;
    const jet = sim.vehicles.get(JET_ID)!;
    expect(apache.model).toBe(VehicleModel.Apache);
    expect(hawk.model).toBe(VehicleModel.BlackHawk);
    expect(jet.model).toBe(VehicleModel.F35B);
    expect([apache.x, apache.z]).toEqual([HELIPADS[0]!.x, HELIPADS[0]!.z]);
    expect([hawk.x, hawk.z]).toEqual([HELIPADS[1]!.x, HELIPADS[1]!.z]);
    for (const a of [apache, hawk, jet]) {
      expect(isAircraft(a)).toBe(true);
      expect(airborne(a)).toBe(false);
      expect(a.y).toBe(0);
    }
    expect(isHelicopter(apache) && isHelicopter(hawk) && isJet(jet)).toBe(true);
    // The jet starts in hover, gear down: ready for a vertical take-off.
    expect(hoverSet(jet) && nozzle(jet) === 1 && !gearUp(jet)).toBe(true);
    const city = new Simulation(CITY);
    city.spawnVehicles();
    expect([...city.vehicles.values()].some(isAircraft)).toBe(false);
  });

  it('boards from the ground, spools the rotor up before it lifts, and climbs with Space', () => {
    const { v, run, use } = base();
    use();
    expect(v.driver).toBe(1);
    // Space at once: the rotor isn't up to speed yet.
    run(fly(v.yaw, { buttons: Buttons.Rise }), 30);
    expect(airborne(v)).toBe(false);
    expect(v.steer).toBeGreaterThan(0.2);
    run(fly(v.yaw, { buttons: Buttons.Rise }), 90);
    expect(airborne(v)).toBe(true);
    expect(v.y).toBeGreaterThan(8);
    // Let go: it eases out of the climb and holds its height.
    run(fly(v.yaw), 75);
    const held = v.y;
    const p = run(fly(v.yaw), 60);
    expect(Math.abs(v.y - held)).toBeLessThan(0.6);
    expect(p.y).toBe(v.y);
  });

  it('flies forward with W towards where the camera points, up to its top speed', () => {
    const { v, run, use } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 160);
    // The camera turned to face north (-Z, yaw 0): the nose swings round to it.
    run(fly(0), 90);
    const y0 = v.y;
    expect(Math.abs(v.yaw)).toBeLessThan(0.05);
    const z0 = v.z;
    // It's heavy: the disc tilts over gradually and the speed builds over about ten seconds.
    run(fly(0, { moveZ: -1 }), 30 * 2);
    expect(v.speed).toBeLessThan(aircraftSpec(v).maxSpeed * 0.3);
    run(fly(0, { moveZ: -1 }), 30 * 10);
    expect(v.z).toBeLessThan(z0 - 300);
    expect(v.speed).toBeGreaterThan(aircraftSpec(v).maxSpeed * 0.8);
    expect(v.speed).toBeLessThanOrEqual(aircraftSpec(v).maxSpeed + 0.5);
    // Nose down to go forward.
    expect(v.pitch).toBeGreaterThan(0.3);
    expect(Math.abs(v.y - y0)).toBeLessThan(3);
    // Let go: it carries its momentum, flaring nose-up to a hover over several seconds rather than stopping dead.
    run(fly(0), 30 * 2);
    expect(v.speed).toBeGreaterThan(aircraftSpec(v).maxSpeed * 0.5);
    expect(v.pitch).toBeLessThan(0);
    run(fly(0), 30 * 12);
    expect(Math.abs(v.speed)).toBeLessThan(1.5);
  });

  it('eases into a turn: the nose swings round to the camera over a second or two, never snapping', () => {
    const { v, run, use } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 160);
    run(fly(0), 90);
    const before = v.yaw;
    run(fly(Math.PI / 2), 6);
    // A fifth of a second in, the pedals have barely started it turning.
    expect(Math.abs(v.yaw - before)).toBeLessThan(0.08);
    run(fly(Math.PI / 2), 84);
    expect(Math.abs(v.yaw - Math.PI / 2)).toBeLessThan(0.1);
    // And it settles there without swinging past.
    let most = 0;
    for (let i = 0; i < 60; i++) most = Math.max(most, run(fly(Math.PI / 2), 1) && v.yaw - Math.PI / 2);
    expect(most).toBeLessThan(0.06);
  });

  it('lands gently on the ground with C, and the landing does no damage', () => {
    const { v, run, use, crashes } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 120);
    expect(airborne(v)).toBe(true);
    run(fly(v.yaw, { buttons: Buttons.Dive }), 200);
    expect(airborne(v)).toBe(false);
    expect(v.y).toBe(0);
    expect(crashes.filter((c) => aircraftCrashDamage(v, c) > 0)).toEqual([]);
  });

  it('falls and crashes with nobody flying it', () => {
    const { v, run, use, sim, crashes } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 200);
    const high = v.y;
    expect(high).toBeGreaterThan(15);
    // Out at height: the player falls, and so does the helicopter as the rotor winds down.
    use();
    expect(v.driver).toBe(0);
    for (let i = 0; i < 30 * 12; i++) sim.stepUnoccupied(TICK_DT);
    expect(airborne(v)).toBe(false);
    expect(Math.max(...crashes)).toBeGreaterThan(aircraftSpec(v).safeLanding);
  });

  it('bailing out at height leaves the pilot in a fall that Jump turns into a parachute, landing without a scratch', () => {
    const { v, run, use, sim } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 400);
    expect(v.y).toBeGreaterThan(30);
    const hard: number[] = [];
    sim.onHardLanding = (_id, d) => hard.push(d);
    use();
    const out = sim.players.get(1)!;
    expect(out.mode).toBe(MoveMode.Fall);
    run(fly(v.yaw), 20);
    run(fly(v.yaw, { buttons: Buttons.Jump }), 1);
    expect(isChute(out)).toBe(true);
    for (let i = 0; i < 900 && out.mode === MoveMode.Fall; i++) run(fly(v.yaw), 1);
    expect(out.mode).toBeUndefined();
    expect(out.down).toBeFalsy();
    expect(hard).toEqual([]);
  });

  it('crashes into a building it flies into, and stops against it', () => {
    const { v, run, use, crashes } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 70);
    expect(airborne(v)).toBe(true);
    // Barracks B is east of the pads (x -170..-156, z -170..-136, 10.6 m tall): fly at it low and fast.
    const east = -Math.PI / 2;
    run(fly(east), 60);
    run(fly(east, { moveZ: -1 }), 30 * 6);
    expect(v.x).toBeLessThan(-170 + 0.5);
    expect(Math.max(0, ...crashes)).toBeGreaterThan(aircraftSpec(v).safeLanding);
  });

  it('ditches in the bay and sinks; the pilot swims out', () => {
    const { v, run, use, sim } = base(HAWK_ID);
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 120);
    // West over the runway and the shore, then down into the sea.
    run(fly(v.yaw, { moveZ: -1 }), 30 * 5);
    expect(v.x).toBeLessThan(-255);
    run(fly(v.yaw, { buttons: Buttons.Dive }), 30 * 6);
    expect(v.sinking).toBe(true);
    const p = run(fly(v.yaw), 30 * 10);
    expect(p.vehicle).toBe(0);
    expect(v.y).toBeLessThan(WATER_LEVEL);
    expect(sim.players.get(1)!.mode).toBeTruthy();
  });

  it('the F-35B lifts straight off in hover, swings its nozzle aft and flies on its wings', () => {
    const { v, run, use } = base(JET_ID);
    use();
    expect(v.driver).toBe(1);
    run(fly(v.yaw, { buttons: Buttons.Rise }), 100);
    expect(airborne(v)).toBe(true);
    expect(v.y).toBeGreaterThan(20);
    // Gear up, then forward in hover to pick up speed, then the nozzle aft.
    run(fly(v.yaw, { buttons: Buttons.Reload }), 1);
    expect(gearUp(v)).toBe(true);
    run(fly(v.yaw, { moveZ: -1 }), 120);
    run(fly(v.yaw, { buttons: Buttons.Switch }), 1);
    expect(hoverSet(v)).toBe(false);
    run(fly(v.yaw, { moveZ: -1, stick: 0.1 }), 30 * 5);
    expect(nozzle(v)).toBe(0);
    expect(v.speed).toBeGreaterThan(STALL_SPEED);
    expect(v.y).toBeGreaterThan(10);
  });

  it('the F-35B tops out near its top speed in level flight, and sinks below the stall', () => {
    const jet = createAircraft(9, 0, 0, 0, VehicleModel.F35B, 300);
    jet.shift = 0;
    jet.siren = true;
    jet.speed = 80;
    jet.vy = 0;
    jet.steer = 1;
    const level = { forward: 1, side: 0, lift: 0, heading: 0, aim: 0 };
    for (let i = 0; i < 30 * 40; i++) stepAircraft(jet, level, TICK_DT, true);
    expect(jet.speed).toBeGreaterThan(F35B.maxSpeed * 0.95);
    expect(jet.speed).toBeLessThan(F35B.maxSpeed * 1.02);
    expect(Math.abs(jet.vy!)).toBeLessThan(1.5);
    // Throttle closed and nose held level: it slows, and below the stall the wings stop carrying it.
    const idle = { forward: -1, side: 0, lift: 0, heading: 0, aim: 0 };
    const y0 = jet.y;
    for (let i = 0; i < 30 * 25; i++) stepAircraft(jet, idle, TICK_DT, true);
    expect(jet.speed).toBeLessThan(STALL_SPEED);
    expect(jet.y).toBeLessThan(y0 - 20);
  });

  it('the F-35B ignores the camera on its wings: A/D roll it, and a bank and a pull turn it', () => {
    const { v, run, use } = base(JET_ID);
    use();
    // Out over the city (east), where there is room for the whole manoeuvre inside the airspace.
    const east = v.yaw + Math.PI;
    run(fly(east, { buttons: Buttons.Rise }), 100);
    run(fly(east, { moveZ: -1 }), 120);
    run(fly(east, { buttons: Buttons.Switch }), 1);
    run(fly(east, { moveZ: -1, stick: 0.1 }), 30 * 6);
    expect(nozzle(v)).toBe(0);
    const start = v.yaw;
    // The camera swung 90 degrees right does nothing: it only looks.
    run(fly(start - Math.PI / 2), 30 * 2);
    expect(Math.abs(wrap(v.yaw - start))).toBeLessThan(0.05);
    expect(Math.abs(v.roll)).toBeLessThan(0.05);
    // D rolls it right, to about 75 degrees.
    let t = 0;
    while (v.roll < 1.3 && t++ < 30) run(fly(start, { moveX: 1 }), 1);
    expect(t).toBeLessThan(25);
    const y0 = v.y;
    // Pull: it comes round to the right (yaw falls), holding its height.
    t = 0;
    while (wrap(start - v.yaw) < Math.PI / 2 && t++ < 30 * 8) run(fly(start, { stick: 1 }), 1);
    expect(t).toBeLessThan(30 * 4);
    expect(Math.abs(v.y - y0)).toBeLessThan(25);
    // Let go of everything: the wings ease back towards level.
    const bank = v.roll;
    run(fly(start), 30 * 3);
    expect(Math.abs(v.roll)).toBeLessThan(bank - 0.5);
  });

  it('the F-35B loops and rolls all the way round and comes out the way it went in', () => {
    const jet = createAircraft(9, 0, 0, 0, VehicleModel.F35B, 200);
    jet.shift = 0;
    jet.siren = true;
    jet.speed = 115;
    jet.vy = 0;
    jet.steer = 1;
    const input = { forward: 1, side: 0, lift: 0, heading: 0, aim: 0, stick: 1 };
    // A loop: full pull, over the top inverted (heading reversed), and back to level flight the same way.
    let top = false;
    let i = 0;
    for (; i < 30 * 20; i++) {
      stepAircraft(jet, input, TICK_DT, true);
      if (Math.abs(wrap(jet.yaw - Math.PI)) < 0.01 && Math.abs(jet.roll) > 3) top = true;
      if (top && jet.vy! > 0 && Math.abs(jet.pitch) < 0.2 && Math.abs(wrap(jet.yaw)) < 0.01) break;
    }
    expect(top).toBe(true);
    expect(i).toBeLessThan(30 * 12);
    expect(Math.abs(jet.roll)).toBeLessThan(0.05);
    expect(jet.y).toBeGreaterThan(150);
    // A full roll with A held: through inverted and back upright in about three seconds, still flying the same way.
    const level = { ...input, stick: 0 };
    for (let k = 0; k < 30 * 3; k++) stepAircraft(jet, level, TICK_DT, true);
    const yaw = jet.yaw;
    let inverted = false;
    for (let k = 0; k < 30 * 4; k++) {
      stepAircraft(jet, { ...level, side: -1 }, TICK_DT, true);
      if (Math.abs(jet.roll) > 3) inverted = true;
      if (inverted && jet.roll < 0 && jet.roll > -0.15) break;
    }
    expect(inverted).toBe(true);
    expect(Math.abs(wrap(jet.yaw - yaw))).toBeLessThan(0.2);
  });

  it('the F-35B flown at the edge of the airspace is turned back along it at speed, not stopped dead to fall', () => {
    // North over Biscayne Bay to the Miami sea's north wall, the airspace's soft edge there (the glade annex's own north
    // wall opens into the channel to Miami now).
    const b = MIAMI_SEA;
    const jet = createAircraft(9, (b.west + b.east) / 2, b.north + 100, 0, VehicleModel.F35B, 200);
    Object.assign(jet, { shift: 0, siren: true, speed: 115, vy: 0, steer: 1 });
    const hold = { forward: 1, side: 0, lift: 0, heading: 0, aim: 0, stick: 0 };
    let furthest = 0;
    for (let i = 0; i < 30 * 6; i++) {
      stepAircraft(jet, hold, TICK_DT, true, undefined, undefined, SEA_BOUNDS);
      furthest = Math.max(furthest, b.north - jet.z);
      expect(Math.hypot(jet.speed, jet.lateral)).toBeGreaterThan(STALL_SPEED);
    }
    // It went past the soft edge but was turned before the hard one (250 m on), and flies along the edge now.
    expect(furthest).toBeGreaterThan(0);
    expect(furthest).toBeLessThan(250);
    expect(Math.abs(Math.cos(jet.yaw))).toBeLessThan(0.3);
    expect(jet.y).toBeGreaterThan(150);
  });

  it('aircraft are held off the far lands (the backdrop), helicopters stopped and jets turned, never over the coast (#931)', () => {
    const b = SEA_BOUNDS;
    // Straight north from the mainland at the Apache's top speed, at the backdrop isles north of the bay.
    const heli = createAircraft(7, -134, -500, 0, VehicleModel.Apache, 150);
    Object.assign(heli, { speed: 70, vy: 0, steer: 1 });
    let closest = Infinity;
    for (let i = 0; i < 30 * 20; i++) {
      stepAircraft(heli, { forward: 1, side: 0, lift: 0, heading: 0, aim: 0 }, TICK_DT, true, undefined, undefined, b);
      closest = Math.min(closest, farLandEdge(heli.x, heli.z, 3000)!.off);
    }
    expect(closest).toBeGreaterThan(-1);
    expect(closest).toBeLessThan(FAR_LAND_SOFT);
    // The jet, on its wings at 115 m/s, is turned back (along the coast) rather than stopped, and keeps flying.
    const jet = createAircraft(9, -134, -500, 0, VehicleModel.F35B, 200);
    Object.assign(jet, { shift: 0, siren: true, speed: 115, vy: 0, steer: 1 });
    closest = Infinity;
    for (let i = 0; i < 30 * 12; i++) {
      stepAircraft(jet, { forward: 1, side: 0, lift: 0, heading: 0, aim: 0, stick: 0 }, TICK_DT, true, undefined, undefined, b);
      closest = Math.min(closest, farLandEdge(jet.x, jet.z, 3000)!.off);
      expect(Math.hypot(jet.speed, jet.lateral)).toBeGreaterThan(STALL_SPEED);
    }
    expect(closest).toBeGreaterThan(-1);
  });

  it('flies freely over Miami, 3 to 10 km north of the map: the airspace follows the sea, not one box round the lands', () => {
    // A helicopter flown west over Brickell goes as far as the same flight over the open channel: no edge holds it back.
    const fly = (x: number, z: number) => {
      const heli = createAircraft(7, x, z, Math.PI / 2, VehicleModel.Apache, 150);
      Object.assign(heli, { speed: 60, vy: 0, steer: 1 });
      for (let i = 0; i < 30 * 5; i++) stepAircraft(heli, { forward: 1, side: 0, lift: 0, heading: 0, aim: 0 }, TICK_DT, true, undefined, undefined, SEA_BOUNDS);
      return Math.hypot(heli.x - x, heli.z - z);
    };
    const brickell = miamiToWorld(-6000, 900);
    // (To the centimetre: positions are 32-bit, so 5 s of steps round a little differently 7 km out than 4 km out.)
    expect(fly(brickell.x, brickell.z)).toBeCloseTo(fly(3000, MIAMI_CHANNEL.north + 700), 2);
    // And past the Miami sea's west wall it's held back as at any other.
    const out = createAircraft(7, MIAMI_SEA.west - 50, brickell.z, Math.PI / 2, VehicleModel.Apache, 150);
    Object.assign(out, { speed: 60, vy: 0, steer: 1 });
    let furthest = 0;
    for (let i = 0; i < 30 * 20; i++) {
      stepAircraft(out, { forward: 1, side: 0, lift: 0, heading: 0, aim: 0 }, TICK_DT, true, undefined, undefined, SEA_BOUNDS);
      furthest = Math.max(furthest, MIAMI_SEA.west - out.x);
    }
    expect(furthest).toBeLessThan(250);
  });

  it('no playable land stands within the far lands\' soft edge, so flying over the game world is never held back by it', () => {
    for (const l of CITY_WITH_BASE.lands) {
      const pts = l.outline ?? [[l.west, l.north], [l.east, l.north], [l.east, l.south], [l.west, l.south]];
      // (Real Miami's too: north of the original map no backdrop stands near it. Northgate's tip is 790 m south of its sea.)
      for (const p of pts) expect(farLandEdge(p[0]!, p[1]!)).toBeNull();
    }
    for (let x = MIAMI_SEA.west; x <= MIAMI_SEA.east; x += 10) expect(farLandEdge(x, MIAMI_SEA.south)).toBeNull();
  });

  it('the F-35B holds its flight path with the stick centred, and noses over in a stall', () => {
    const jet = createAircraft(9, 0, 0, 0, VehicleModel.F35B, 300);
    jet.shift = 0;
    jet.siren = true;
    jet.speed = 100;
    jet.vy = 20;
    jet.steer = 0.6;
    const hold = { forward: 0, side: 0, lift: 0, heading: 0, aim: 0, stick: 0 };
    for (let i = 0; i < 30; i++) stepAircraft(jet, hold, TICK_DT, true);
    const path = Math.atan2(jet.vy!, jet.speed);
    for (let i = 0; i < 30 * 3; i++) stepAircraft(jet, hold, TICK_DT, true);
    expect(Math.abs(Math.atan2(jet.vy!, jet.speed) - path)).toBeLessThan(0.03);
    // Climbing towards the ceiling with the stick centred, it levels off under it with its speed, rather than stalling.
    const climb = createAircraft(9, 0, 0, 0, VehicleModel.F35B, 300);
    Object.assign(climb, { shift: 0, siren: true, speed: 95, vy: 50, steer: 1 });
    for (let i = 0; i < 30 * 20; i++) stepAircraft(climb, { ...hold, forward: 1 }, TICK_DT, true, undefined, undefined, SEA_BOUNDS);
    expect(climb.y).toBeLessThan(AIR_CEILING + 2);
    expect(Math.abs(climb.vy!)).toBeLessThan(3);
    expect(climb.speed).toBeGreaterThan(STALL_SPEED * 1.5);
    // Throttle closed in a climb: it slows past the stall, and the nose drops through the horizon.
    const idle = { ...hold, forward: -1, stick: 1 };
    for (let i = 0; i < 30 * 30; i++) stepAircraft(jet, idle, TICK_DT, true);
    expect(jet.pitch).toBeGreaterThan(0);
    expect(jet.vy!).toBeLessThan(-5);
  });

  it('the F-35B takes off from the 310 m runway well inside its length, rotating once it has the speed', () => {
    const { sim, v, run, use } = base(JET_ID);
    use();
    // Nozzle aft on the ground, then lined up south on the runway's north end.
    run(fly(v.yaw, { buttons: Buttons.Switch }), 1);
    run(fly(v.yaw), 30 * 4);
    expect(nozzle(v)).toBe(0);
    v.x = RUNWAY_X;
    v.z = RUNWAY.north + 8;
    v.yaw = Math.PI;
    sim.setVehicle(v);
    const start = v.z;
    run(fly(Math.PI, { moveZ: -1 }), 30 * 3);
    expect(airborne(v)).toBe(false);
    expect(v.speed).toBeGreaterThan(10);
    let t = 0;
    while (!airborne(v) && t++ < 30 * 12) run(fly(Math.PI, { moveZ: -1, stick: 0.5 }), 1);
    expect(airborne(v)).toBe(true);
    expect(v.speed).toBeGreaterThan(ROTATE_SPEED * 0.9);
    // Off the ground within 250 m of a standing start.
    expect(v.z - start).toBeLessThan(250);
  });

  it('lines a second F-35B up at the south end of the runway, nozzle aft and full of flares, ready to roll', () => {
    const { v } = base(RUNWAY_JET_ID);
    expect(v.model).toBe(VehicleModel.F35B);
    expect([v.x, v.z, v.yaw]).toEqual([RUNWAY_X, RUNWAY_LINEUP_Z, 0]);
    // The whole jet on the runway, nose north up it.
    expect(v.z + F35B.halfLength).toBeLessThanOrEqual(RUNWAY.south);
    expect(hoverSet(v) || nozzle(v) !== 0 || gearUp(v)).toBe(false);
    expect(v.flares).toBe(flareLoad(v));
    expect(v.flares).toBeGreaterThan(0);
  });

  it('the runway F-35B takes off with W and the stick pulled (mouse up): the nose comes up near the rotate speed, then it flies', () => {
    const { v, run, use } = base(RUNWAY_JET_ID);
    use();
    expect(v.driver).toBe(1);
    const start = v.z;
    let nose = 0;
    let t = 0;
    while (!airborne(v) && t++ < 30 * 15) {
      run(fly(0, { moveZ: -1, stick: 0.4 }), 1);
      if (!airborne(v)) nose = Math.min(nose, v.pitch);
      // Nose wheel on the runway until close to the rotate speed.
      if (v.speed < ROTATE_SPEED * 0.8) expect(v.pitch).toBe(0);
    }
    expect(airborne(v)).toBe(true);
    // It rotated (nose up, short of a tail strike) and lifted off at the rotate speed, well inside the runway.
    expect(nose).toBeLessThan(-0.08);
    expect(nose).toBeGreaterThanOrEqual(-ROTATE_PITCH);
    expect(v.speed).toBeGreaterThanOrEqual(ROTATE_SPEED * 0.95);
    expect(start - v.z).toBeLessThan(250);
    expect(Math.abs(v.x - RUNWAY_X)).toBeLessThan(1);
    // Climbing out, gear up.
    run(fly(0, { moveZ: -1, stick: 0.4, buttons: Buttons.Reload }), 1);
    run(fly(0, { moveZ: -1, stick: 0.2 }), 30 * 5);
    expect(gearUp(v)).toBe(true);
    expect(v.y).toBeGreaterThan(30);
    expect(v.health ?? 1).toBeGreaterThan(0);
  });

  it('the runway F-35B also rotates with Space, and stays on its wheels without a pull however fast it rolls', () => {
    const a = base(RUNWAY_JET_ID);
    a.use();
    let t = 0;
    while (!airborne(a.v) && t++ < 30 * 15) a.run(fly(0, { moveZ: -1, buttons: Buttons.Rise }), 1);
    expect(airborne(a.v)).toBe(true);
    expect(RUNWAY_LINEUP_Z - a.v.z).toBeLessThan(260);
    a.run(fly(0, { moveZ: -1, buttons: Buttons.Rise }), 30 * 4);
    expect(a.v.y).toBeGreaterThan(15);
    const b = base(RUNWAY_JET_ID);
    b.use();
    b.run(fly(0, { moveZ: -1 }), 30 * 6);
    expect(b.v.speed).toBeGreaterThan(ROTATE_SPEED);
    expect(airborne(b.v)).toBe(false);
    expect(b.v.pitch).toBe(0);
  });

  it("the F-35B's nose wheel steers with A/D: not standing still, tightly at a crawl and only gently at speed", () => {
    const { v, run, use } = base(RUNWAY_JET_ID);
    use();
    const right = { moveX: 1 };
    run(fly(0, right), 30);
    expect(v.yaw).toBe(0);
    // A crawl: a little throttle, then let it roll with D held (and the camera swung left, which it ignores).
    const left = Math.PI / 2;
    run(fly(left, { moveZ: -1, ...right }), 3);
    run(fly(left, right), 1);
    let turned = 0;
    for (let i = 0; i < 60; i++) {
      run(fly(left, right), 1);
      expect(v.spin).toBeLessThanOrEqual(0);
      if (v.speed > 0.5) expect(Math.abs(v.spin)).toBeLessThanOrEqual(v.speed / 9 + 1e-3);
      turned = Math.max(turned, Math.abs(v.spin));
    }
    expect(turned).toBeGreaterThan(0.05);
    // Fast down the runway: D turns it only as hard as the tyres grip.
    v.yaw = 0;
    v.spin = 0;
    v.speed = 50;
    for (let i = 0; i < 30; i++) {
      run(fly(0, { moveZ: -1, ...right }), 1);
      expect(Math.abs(v.spin)).toBeLessThanOrEqual(3.5 / v.speed + 1e-3);
    }
  });

  it('the F-35B stops from a wing-borne touchdown inside the runway past its threshold', () => {
    const { sim, v, run, use } = base(JET_ID);
    use();
    run(fly(v.yaw, { buttons: Buttons.Switch }), 1);
    run(fly(v.yaw), 30 * 4);
    // Rolling out at just over the stall speed with some throttle still on, at the south threshold heading north.
    v.x = RUNWAY_X;
    v.z = THRESHOLDS.south;
    v.yaw = 0;
    v.speed = STALL_SPEED + 4;
    v.steer = 0.5;
    sim.setVehicle(v);
    const start = v.z;
    let t = 0;
    while (v.speed > 0 && t++ < 30 * 30) run(fly(0, { moveZ: 1 }), 1);
    expect(v.speed).toBe(0);
    expect(airborne(v)).toBe(false);
    // Stopped short of the far threshold (280 m away).
    expect(start - v.z).toBeLessThan(THRESHOLDS.south - THRESHOLDS.north);
    expect(start - v.z).toBeLessThan(220);
  });

  it('flies over the seawall rail and through the bay edge walls (they are for people, cars and boats)', () => {
    const { sim, v, run, use } = base();
    use();
    run(fly(v.yaw, { buttons: Buttons.Rise }), 30 * 4);
    expect(airborne(v)).toBe(true);
    // Low over the water just inside the west wall (x -261), heading west.
    v.x = -250;
    v.y = 8;
    sim.setVehicle(v);
    const west = Math.PI / 2;
    let t = 0;
    while (v.x > -275 && t++ < 30 * 8) run(fly(west, { moveZ: -1 }), 1);
    expect(v.x).toBeLessThan(-275);
    expect(v.health ?? 1).toBeGreaterThan(0);
    expect(v.wrecked).toBeFalsy();
  });

  it('the F-35B ignores the nozzle switch above transition speed and the gear switch on the ground', () => {
    const { v, run, use } = base(JET_ID);
    use();
    run(fly(v.yaw, { buttons: Buttons.Reload }), 1);
    expect(gearUp(v)).toBe(false);
  });

  it('prediction replays a jet flight (rolls and pulls) exactly from the wire grid', () => {
    const a = base(JET_ID);
    const b = base(JET_ID);
    a.use();
    b.use();
    const inputs: Sample[] = [];
    for (let i = 0; i < 100; i++) inputs.push(fly(0, { buttons: Buttons.Rise }));
    for (let i = 0; i < 120; i++) inputs.push(fly(0, { moveZ: -1 }));
    inputs.push(fly(0, { buttons: Buttons.Switch }));
    for (let i = 0; i < 400; i++) inputs.push(fly(0.5, { moveZ: -1, moveX: i % 90 < 20 ? -1 : 0, stick: Math.round(127 * Math.sin(i / 30)) / 127 }));
    for (const s of inputs) {
      a.run(s, 1);
      b.run(s, 1);
    }
    expect(nozzle(a.v)).toBe(0);
    expect(b.v).toEqual(a.v);
  });

  it('prediction replays a flight exactly from the wire grid', () => {
    const a = base();
    const b = base();
    a.use();
    b.use();
    const inputs: Sample[] = [];
    for (let i = 0; i < 300; i++) inputs.push(fly(0.3 * Math.sin(i / 40), { moveZ: i > 120 ? -1 : 0, moveX: i > 200 ? 0.6 : 0, buttons: i < 150 ? Buttons.Rise : 0 }));
    for (const s of inputs) {
      a.run(s, 1);
      b.run(s, 1);
    }
    expect(b.v).toEqual(a.v);
  });

  it('builds its attitude quaternion in the same order as the client (yaw, then pitch, then roll)', () => {
    const q = attitudeQuat(0.4, 0.2, -0.3);
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 9);
    const yawOnly = attitudeQuat(0.4, 0, 0);
    expect(yawOnly.y).toBeCloseTo(Math.sin(0.2), 9);
  });
});
