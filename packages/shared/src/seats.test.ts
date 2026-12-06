import { describe, expect, it } from 'vitest';
import { aircraftSpec, isAircraft } from './aircraft';
import { BOAT_RIDERS, cabinHead, carCabin, fromCarFrame, SEATED_HEAD, SEATED_TORSO, toCarFrame, traceCar, traceRider } from './car-glass';
import { boatSpec, isBoat, VehicleModel } from './boat';
import { BLACK_HAWK_COPILOT, hullCover, preferredSeat, seatCount, seatExit, seatPoint, seatWorld } from './seats';
import { doorGun } from './door-guns';
import { CAR_CLASSES, createVehicle, landShape, type VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';
import type { Ray } from './combat';
import { MK38_PORT, MK38_STARBOARD } from './warship-mounts';
import { deckTop } from './warship-deck';

const ray = (from: readonly number[], to: readonly number[]): Ray => {
  const dx = to[0]! - from[0]!;
  const dy = to[1]! - from[1]!;
  const dz = to[2]! - from[2]!;
  const l = Math.hypot(dx, dy, dz);
  return { ox: from[0]!, oy: from[1]!, oz: from[2]!, dx: dx / l, dy: dy / l, dz: dz / l };
};

/** A car of each class, by trying ids until each class turns up. */
function carsByClass(): VehicleState[] {
  const out: VehicleState[] = [];
  for (let id = 100; id < 400 && out.length < CAR_CLASSES.length; id++) {
    const v = createVehicle(id, 5, -3, 0.7);
    const cabin = carCabin(v);
    if (!out.some((u) => carCabin(u) === cabin)) out.push(v);
  }
  return out;
}

const boat = (model: number): VehicleState => ({ ...createVehicle(60, 10, 20, -0.4), model, y: WATER_LEVEL });
const armor = (model: number): VehicleState => ({ ...createVehicle(70, -4, 12, 1.1), model });

describe('seats', () => {
  it('seat 0 is where the driver already sits: the cabin\'s hip point, the helm the server traces', () => {
    for (const v of carsByClass()) expect(seatPoint(v, 0).at).toEqual(carCabin(v).seat);
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib]) {
      expect(seatPoint(boat(model), 0)).toEqual(BOAT_RIDERS[model]);
    }
  });

  it('every passenger seat is inside its vehicle, apart from the others, and its exit is outside on its own side', () => {
    const all = [...carsByClass(), armor(VehicleModel.Humvee), armor(VehicleModel.BlackHawk), ...[VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib].map(boat)];
    for (const v of all) {
      const n = seatCount(v);
      expect(n).toBeGreaterThanOrEqual(2);
      const box = isBoat(v) ? boatSpec(v) : isAircraft(v) ? aircraftSpec(v) : landShape(v);
      const half = { w: box.halfWidth, l: box.halfLength };
      for (let s = 0; s < n; s++) {
        const [x, , z] = seatPoint(v, s).at;
        expect(Math.abs(x)).toBeLessThan(half.w);
        expect(Math.abs(z)).toBeLessThan(half.l);
        for (let o = 0; o < s; o++) {
          const [ox, , oz] = seatPoint(v, o).at;
          expect(Math.hypot(x - ox, z - oz)).toBeGreaterThan(0.4);
        }
        if (s === 0) continue;
        const out = seatExit(v, s);
        const [lx] = toCarFrame(v, out.x, 0, out.z);
        expect(Math.abs(lx)).toBeGreaterThan(half.w);
        expect(Math.sign(lx)).toBe(x > 0 ? 1 : -1);
        // seatWorld is the seat on the ground.
        const at = seatWorld(v, s);
        const [wx, , wz] = fromCarFrame(v, x, 0, z);
        expect(at.x).toBeCloseTo(wx, 6);
        expect(at.z).toBeCloseTo(wz, 6);
      }
    }
  });

  it('the supercar, the coupe and the pickup seat two, the four-doors four; a police boat carries only its helmsman', () => {
    const counts = carsByClass().map((v) => seatCount(v));
    expect(counts.filter((n) => n === 2)).toHaveLength(3);
    expect(counts.filter((n) => n === 4)).toHaveLength(CAR_CLASSES.length - 3);
    expect(seatCount({ ...boat(VehicleModel.Rib), police: true })).toBe(1);
  });

  it('a Humvee seats four in its bucket seats, a row of two behind the front pair; a tank takes nobody but its commander', () => {
    const h = armor(VehicleModel.Humvee);
    expect(seatCount(h)).toBe(4);
    expect(seatPoint(h, 0).at).toEqual([-0.77, 1.28, -0.15]);
    expect(seatPoint(h, 1).at).toEqual([0.77, 1.28, -0.15]);
    expect(seatPoint(h, 2).at[2]).toBeCloseTo(0.77, 6);
    expect(seatCount(armor(VehicleModel.Tank))).toBe(1);
  });

  it('a Black Hawk carries two door gunners, a co-pilot and four on its rear bench; the Apache and the F-35B only their pilot', () => {
    const hawk = armor(VehicleModel.BlackHawk);
    expect(seatCount(hawk)).toBe(8);
    // The gunners in the left and right doorways, by their guns; the co-pilot beside the pilot; the bench behind.
    expect(seatPoint(hawk, 1).at[0]).toBeLessThan(0);
    expect(seatPoint(hawk, 2).at[0]).toBeGreaterThan(0);
    for (const s of [1, 2]) {
      const gun = doorGun(hawk, s)!;
      expect(Math.sign(gun.pivot.right)).toBe(Math.sign(seatPoint(hawk, s).at[0]));
      expect(seatPoint(hawk, s).at[2]).toBeCloseTo(-gun.pivot.forward, 6);
      expect(preferredSeat(hawk, s)).toBe(true);
    }
    expect(seatPoint(hawk, BLACK_HAWK_COPILOT).at[2]).toBe(seatPoint(hawk, 0).at[2]);
    for (let s = 4; s < 8; s++) {
      expect(seatPoint(hawk, s).at[2]).toBeGreaterThan(seatPoint(hawk, 1).at[2] + 1);
      expect(Math.abs(seatPoint(hawk, s).at[0])).toBeLessThan(1.1);
      expect(preferredSeat(hawk, s)).toBe(false);
    }
    expect(seatCount(armor(VehicleModel.Apache))).toBe(1);
    expect(seatCount(armor(VehicleModel.F35B))).toBe(1);
  });
});

describe('passengers behind glass and hulls', () => {
  it('a round through a rear side window meets the rear passenger only when that seat is taken', () => {
    const v = carsByClass().find((u) => seatCount(u) === 4)!;
    const c = carCabin(v);
    const [hx, hy, hz] = cabinHead(c, 2);
    const head = fromCarFrame(v, hx, hy, hz);
    const from = fromCarFrame(v, -8, hy, hz);
    const r = ray(from, head);
    expect(traceCar(r, v, c, 100, true)!.occupant).toBeUndefined();
    const hit = traceCar(r, v, c, 100, [0, 2])!;
    expect(hit.occupant).toMatchObject({ seat: 2, head: true });
  });

  it('a hull stops a round through her side before it reaches a seated passenger\'s chest; over the gunwale it doesn\'t', () => {
    const v = boat(VehicleModel.Speedboat);
    const seat = seatPoint(v, 2);
    const cover = hullCover(v);
    const [x, y, z] = seat.at;
    const chest = fromCarFrame(v, x + SEATED_TORSO[0]![0], y + SEATED_TORSO[0]![1], z + SEATED_TORSO[0]![2]);
    const head = fromCarFrame(v, x + SEATED_HEAD[0], y + SEATED_HEAD[1], z + SEATED_HEAD[2]);
    // Level from off the port side: through the hull into the chest.
    const side = ray(fromCarFrame(v, -8, y + SEATED_TORSO[0]![1], z), chest);
    expect(traceRider(side, v, seat, 100)).not.toBeNull();
    expect(traceRider(side, v, seat, 100, cover)).toBeNull();
    // The head shows over the gunwale.
    const high = ray(fromCarFrame(v, -8, y + SEATED_HEAD[1], z + SEATED_HEAD[2]), head);
    expect(traceRider(high, v, seat, 100, cover)).toMatchObject({ head: true });
    // From above (a bridge, a helicopter): down into the cockpit, the chest is open.
    const above = ray(fromCarFrame(v, -2, y + 8, z), chest);
    expect(traceRider(above, v, seat, 100, cover)).not.toBeNull();
    // Fired from aboard (inside the hull): nothing in the way.
    const aboard = ray(fromCarFrame(v, 0.5, y + 0.4, z), chest);
    expect(traceRider(aboard, v, seat, 100, cover)).not.toBeNull();
  });

  it('a jet ski\'s deck hides almost nothing: a pillion\'s chest is hit from the side', () => {
    const v = boat(VehicleModel.JetSki);
    const seat = seatPoint(v, 1);
    const [x, y, z] = seat.at;
    const chest = fromCarFrame(v, x, y + 0.3, z);
    expect(traceRider(ray(fromCarFrame(v, -8, y + 0.3, z), chest), v, seat, 100, hullCover(v))).not.toBeNull();
  });
});

describe("the destroyer's 25 mm gunners", () => {
  it('stand on the deck beside their mounts, not on the deckhouse ledge above them', () => {
    for (const m of [MK38_PORT, MK38_STARBOARD]) {
      const [x, y, z] = seatPoint({ id: 0, model: VehicleModel.Destroyer, police: false }, m.seat).at;
      const [px, , pz] = m.pivot;
      expect(Math.hypot(x - px, z - pz)).toBeLessThan(2);
      // The point is the hip: about a metre over the deck the mount stands on.
      expect(y - deckTop(px, pz)).toBeGreaterThan(0.7);
      expect(y - deckTop(px, pz)).toBeLessThan(1.3);
    }
  });
});
