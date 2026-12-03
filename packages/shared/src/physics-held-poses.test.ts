import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { isAircraft } from './aircraft';
import { isBoat } from './boat';
import { CITY_WITH_BASE } from './world/military';

beforeAll(() => initPhysics());

/**
 * Rapier answers a moved disabled collider with a pass over the whole world at the next refresh (about half a
 * millisecond at 11,000 colliders). An aircraft's bounding box is always disabled (its hull is what everything meets),
 * so a flying aircraft paid that every tick, and a sinking boat (its box out of collision) the same.
 */
describe('poses of boxes out of collision', () => {
  const proto = RAPIER.Collider.prototype;
  const setTranslation = proto.setTranslation;
  const setRotation = proto.setRotation;
  let disabledMoves = 0;
  const watch = () => {
    disabledMoves = 0;
    proto.setTranslation = function (this: RAPIER.Collider, t) {
      if (!this.isEnabled()) disabledMoves++;
      setTranslation.call(this, t);
    };
    proto.setRotation = function (this: RAPIER.Collider, q) {
      if (!this.isEnabled()) disabledMoves++;
      setRotation.call(this, q);
    };
  };
  afterEach(() => {
    proto.setTranslation = setTranslation;
    proto.setRotation = setRotation;
  });

  function setup() {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.spawnVehicles();
    const aircraft = [...sim.vehicles.values()].find((v) => isAircraft(v))!;
    const boat = [...sim.vehicles.values()].find((v) => isBoat(v))!;
    return { sim, aircraft, boat };
  }

  it('flying or taxiing an aircraft never moves a disabled collider, and it is met where it flew', () => {
    const { sim, aircraft } = setup();
    watch();
    for (let i = 0; i < 20; i++) sim.physics.placeBoxAt(aircraft.id, aircraft.x, 30 + i, aircraft.z, { x: 0, y: 0, z: 0, w: 1 });
    for (let i = 0; i < 20; i++) sim.physics.placeBox(aircraft.id, aircraft.x + i * 0.1, aircraft.z, aircraft.yaw);
    sim.physics.placeBoxAt(aircraft.id, aircraft.x, 40, aircraft.z, { x: 0, y: 0, z: 0, w: 1 });
    expect(disabledMoves).toBe(0);
    // A shot straight down from above meets the hull up at 40 m, not the apron.
    const hit = sim.physics.raycast(aircraft.x, 80, aircraft.z, 0, -1, 0, 100, undefined, true);
    expect(hit?.vehicle).toBe(aircraft.id);
    expect(hit!.t).toBeLessThan(45);
  });

  it('a box moved while out of collision comes back in where it was last put', () => {
    const { sim, boat } = setup();
    sim.physics.setBoxEnabled(boat.id, false);
    watch();
    const x = boat.x + 4;
    sim.physics.placeBox(boat.id, x, boat.z, boat.yaw);
    expect(disabledMoves).toBe(0);
    // Out of collision: a shot down onto its new spot passes it.
    const down = () => sim.physics.raycast(x, 20, boat.z, 0, -1, 0, 40)?.vehicle;
    expect(down()).not.toBe(boat.id);
    sim.physics.setBoxEnabled(boat.id, true);
    expect(down()).toBe(boat.id);
  });

  it('an aircraft ditched (hull out of collision) and brought back is met where it was last put', () => {
    const { sim, aircraft } = setup();
    sim.physics.setBoxEnabled(aircraft.id, false);
    watch();
    sim.physics.placeBoxAt(aircraft.id, aircraft.x, 40, aircraft.z, { x: 0, y: 0, z: 0, w: 1 });
    expect(disabledMoves).toBe(0);
    sim.physics.setBoxEnabled(aircraft.id, true);
    const hit = sim.physics.raycast(aircraft.x, 80, aircraft.z, 0, -1, 0, 100, undefined, true);
    expect(hit?.vehicle).toBe(aircraft.id);
    expect(hit!.t).toBeLessThan(45);
  });
});
