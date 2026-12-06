import { describe, expect, it } from 'vitest';
import {
  beltDamage,
  beltStep,
  BELT_TICKS,
  ejectAirTicks,
  ejectGlassDamage,
  EJECT_STRUCK_MIN,
  npcUnbelted,
  NPC_UNBELTED_SHARE,
  ejection,
  ejectSlideDamage,
  ejectsOccupants,
  EJECT_MAX_SPEED,
  EJECT_SPEED,
  headOn,
} from './eject';
import { carCabin, carSeatHip } from './car-glass';
import { CAR_CLASSES, carClassIndex, createVehicle, type VehicleState } from './vehicle';
import { VehicleModel } from './boat';
import { ARMORED_TRUCK_ID_BASE } from './vehicle';

/** A car facing `yaw` that has just stopped dead against something ahead of it (its velocity is spent). */
const stopped = (id: number, yaw = 0): VehicleState => ({ ...createVehicle(id, 10, 20, yaw), speed: 0, lateral: 0 });
/** The contact normal of a wall square ahead of a car facing `yaw` (it points back at the car). */
const wallAhead = (yaw: number, off = 0) => ({ nx: Math.sin(yaw + off), nz: Math.cos(yaw + off) });

const idOf = (cls: string) => {
  for (let id = 500; id < 2000; id++) if (CAR_CLASSES[carClassIndex(id)]!.id === cls) return id;
  throw new Error(cls);
};

describe('ejection rule', () => {
  it('needs a head-on hit: within about 40 degrees of the nose', () => {
    expect(headOn({ yaw: 0.3 }, ...Object.values(wallAhead(0.3)) as [number, number])).toBe(true);
    const n35 = wallAhead(0, (35 * Math.PI) / 180);
    expect(headOn({ yaw: 0 }, n35.nx, n35.nz)).toBe(true);
    const n45 = wallAhead(0, (45 * Math.PI) / 180);
    expect(headOn({ yaw: 0 }, n45.nx, n45.nz)).toBe(false);
    // Reversing into a wall: the hit comes from behind.
    expect(headOn({ yaw: 0 }, -n35.nx, -n35.nz)).toBe(false);
  });

  it('starts at 45 mph of impact', () => {
    const v = stopped(1);
    const { nx, nz } = wallAhead(0);
    expect(ejection(v, EJECT_SPEED - 0.1, nx, nz, 0)).toBeNull();
    expect(ejection(v, EJECT_SPEED, nx, nz, 0)).not.toBeNull();
  });

  it('throws only the front seats', () => {
    const v = stopped(idOf('sedan'));
    const { nx, nz } = wallAhead(0);
    expect(ejection(v, 25, nx, nz, 1)).not.toBeNull();
    expect(ejection(v, 25, nx, nz, 2)).toBeNull();
    expect(ejection(v, 25, nx, nz, 3)).toBeNull();
  });

  it('carries three quarters of the speed the car hit at, up a 15 degree ramp, capped', () => {
    const yaw = 0.7;
    const v = stopped(1, yaw);
    const { nx, nz } = wallAhead(yaw);
    const e = ejection(v, 24, nx, nz, 0)!;
    const across = Math.hypot(e.vx, e.vz);
    expect(across).toBeCloseTo(18, 1);
    expect(e.vy).toBeCloseTo(18 * 0.27 + 1, 1);
    // Forward: along the car's nose (-sin yaw, -cos yaw).
    expect((e.vx * -Math.sin(yaw) + e.vz * -Math.cos(yaw)) / across).toBeGreaterThan(0.99);
    const fast = ejection(v, 80, nx, nz, 0)!;
    expect(Math.hypot(fast.vx, fast.vz)).toBeCloseTo(EJECT_MAX_SPEED, 1);
  });

  it('starts just outside the windscreen, over the bonnet, on the seat side, for every car class', () => {
    const ids = CAR_CLASSES.map((c) => idOf(c.id));
    for (const id of [...ids, 1]) {
      for (const police of [false, true]) {
        const v = { ...stopped(id), police };
        const c = carCabin(v);
        for (const seat of [0, 1]) {
          const e = ejection(v, 25, 0, 1, seat)!;
          // In the car's frame (yaw 0: x right, z back): ahead of the windscreen's foot, at the bonnet's height.
          const lz = e.z - v.z;
          const lx = e.x - v.x;
          expect(lz).toBeLessThan(c.frontLow);
          expect(e.y - v.y).toBeCloseTo(c.belt, 3);
          expect(lx).toBeCloseTo(carSeatHip(c.seat, seat, c.rearRow)[0], 3);
        }
      }
    }
  });

  it('spares armor, the cash van, boats and aircraft', () => {
    expect(ejectsOccupants({ id: 1 })).toBe(true);
    for (const model of [VehicleModel.Humvee, VehicleModel.Tank, VehicleModel.Himars, VehicleModel.JetSki, VehicleModel.Apache]) expect(ejectsOccupants({ id: 1, model })).toBe(false);
    expect(ejectsOccupants({ id: ARMORED_TRUCK_ID_BASE })).toBe(false);
  });

  it('matches the damage table: live from 45 mph, dead from 67 mph', () => {
    const total = (impact: number) => ejectGlassDamage(impact) + ejectSlideDamage(impact * 0.75);
    expect(total(20)).toBeCloseTo(57, 0);
    expect(total(25)).toBeGreaterThan(75);
    expect(total(25)).toBeLessThan(85);
    expect(total(28)).toBeLessThan(100);
    expect(total(30)).toBeGreaterThanOrEqual(100);
  });

  it('hurts a belted occupant 2 per m/s over 45 mph: 10 at 25 m/s, lethal at 70', () => {
    expect(beltDamage(19)).toBe(0);
    expect(beltDamage(25)).toBe(10);
    expect(beltDamage(70)).toBe(100);
  });

  it('buckles after 1.5 s in a car that is nearly still, and not while it moves', () => {
    let still = 0;
    for (let t = 0; t < BELT_TICKS - 1; t++) still = beltStep(still, { speed: 1, lateral: 0 });
    expect(still).toBe(BELT_TICKS - 1);
    expect(beltStep(still, { speed: 5, lateral: 0 })).toBe(0);
    expect(beltStep(still, { speed: 0, lateral: 0 })).toBe(BELT_TICKS);
  });
});

describe('struck cars and traffic drivers', () => {
  it('throws a struck car\'s occupant at the speed that car was going, at least over the bonnet', () => {
    const yaw = 0.3;
    const { nx, nz } = wallAhead(yaw);
    const fwd = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    // Parked and shoved straight back 12 m/s by the hit: it was going nowhere, so its driver only tips out forward.
    const parked = { ...stopped(1, yaw), speed: -12 };
    const tip = ejection(parked, 30, nx, nz, 0, 12)!;
    expect(Math.hypot(tip.vx, tip.vz)).toBeCloseTo(EJECT_STRUCK_MIN, 1);
    expect(tip.vx * fwd.x + tip.vz * fwd.z).toBeGreaterThan(EJECT_STRUCK_MIN * 0.99);
    // Driving into it at 20 m/s and knocked back to 4 m/s by 16 of shove: thrown on at three quarters of the 20.
    const moving = { ...stopped(1, yaw), speed: 4 };
    const on = ejection(moving, 30, nx, nz, 0, 16)!;
    expect(Math.hypot(on.vx, on.vz)).toBeCloseTo(15, 1);
  });

  it('leaves a quarter of traffic drivers unbelted, fixed per car', () => {
    let unbelted = 0;
    for (let id = 100; id < 4100; id++) if (npcUnbelted(id)) unbelted++;
    expect(unbelted / 4000).toBeGreaterThan(NPC_UNBELTED_SHARE - 0.03);
    expect(unbelted / 4000).toBeLessThan(NPC_UNBELTED_SHARE + 0.03);
    expect(npcUnbelted(1234)).toBe(npcUnbelted(1234));
  });

  it('counts the ticks a throw spends in the air', () => {
    expect(ejectAirTicks(0)).toBe(0);
    // 6 m/s up: about 1.2 s up and back down.
    expect(ejectAirTicks(6)).toBe(Math.ceil((12 / 9.81) * 30));
  });
});
