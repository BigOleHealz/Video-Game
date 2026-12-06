import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { VehicleModel } from './boat';
import { isBallistic, rocketLife, rocketSpeed } from './rockets';
import { WATER_LEVEL } from './water';
import { seatCount, seatKeys, seatName } from './seats';
import {
  DESTROYER_GUN_SEAT,
  isDestroyerGunner,
  isNavalShell,
  MK45_ARC,
  MK45_DRUM,
  MK45_HIGH,
  MK45_INTERVAL_TICKS,
  MK45_LOW,
  MK45_REFILL_TICKS,
  MK45_TRAVERSE_RATE,
  mk45Fall,
  mk45Fire,
  mk45Muzzle,
  mk45Ready,
  NAVAL_SHELL_KIND,
  NAVAL_SHELL_SPEED,
  newMk45Loader,
  stepMk45,
} from './warship-guns';

const ship = (yaw = Math.PI / 2) => ({ x: 3300, y: WATER_LEVEL, z: 270, yaw, turret: 0, gun: 0 });

describe('the destroyer 5-inch gun', () => {
  it('has its own station, picked by number key or SEAT', () => {
    const v = { id: 96, model: VehicleModel.Destroyer, police: false };
    expect(seatCount(v)).toBe(4);
    expect(seatKeys(v)).toBe(true);
    expect(seatName(v, DESTROYER_GUN_SEAT)).toBe('5-inch gun');
    expect(isDestroyerGunner(v, DESTROYER_GUN_SEAT)).toBe(true);
    expect(isDestroyerGunner(v, 0)).toBe(false);
    expect(isDestroyerGunner({ model: VehicleModel.Rib }, DESTROYER_GUN_SEAT)).toBe(false);
  });

  it('fires a ballistic shell of its own kind', () => {
    expect(isNavalShell(NAVAL_SHELL_KIND)).toBe(true);
    expect(isBallistic(NAVAL_SHELL_KIND)).toBe(true);
    expect(rocketSpeed({ kind: NAVAL_SHELL_KIND })).toBe(NAVAL_SHELL_SPEED);
    expect(rocketLife({ kind: NAVAL_SHELL_KIND })).toBeGreaterThan(6 / TICK_DT);
  });

  it('slews after the view at its traverse rate, and never past its arc toward the stern', () => {
    const v = ship();
    // Abeam to port (yaw + 90°): after 1 s it has turned 30°.
    stepMk45(v, v.yaw + Math.PI / 2, 0, 1);
    expect(v.turret).toBeCloseTo(MK45_TRAVERSE_RATE, 5);
    for (let i = 0; i < 300; i++) stepMk45(v, v.yaw + Math.PI / 2, 0, TICK_DT);
    expect(v.turret).toBeCloseTo(Math.PI / 2, 5);
    // Dead astern: it stops at the arc's edge on the side it was already on.
    for (let i = 0; i < 300; i++) stepMk45(v, v.yaw + Math.PI, 0, TICK_DT);
    expect(v.turret).toBeCloseTo(MK45_ARC, 5);
    // Swung over to starboard, it goes back round through the bow, not the stern.
    let crossedBow = false;
    for (let i = 0; i < 600; i++) {
      stepMk45(v, v.yaw - Math.PI / 2, 0, TICK_DT);
      if (Math.abs(v.turret!) < 0.05) crossedBow = true;
    }
    expect(crossedBow).toBe(true);
    expect(v.turret).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('holds elevation inside -15° to +65°', () => {
    const v = ship();
    for (let i = 0; i < 600; i++) stepMk45(v, v.yaw, 1.5, TICK_DT);
    expect(v.gun).toBeCloseTo(MK45_HIGH, 5);
    for (let i = 0; i < 600; i++) stepMk45(v, v.yaw, -1, TICK_DT);
    expect(v.gun).toBeCloseTo(MK45_LOW, 5);
  });

  it('puts the muzzle out over the foredeck along the barrel', () => {
    // Heading west (yaw π/2): her bow is toward -X, so the muzzle is west of her middle, about 54 m forward.
    const m = mk45Muzzle(ship());
    expect(m.x).toBeLessThan(3300 - 50);
    expect(m.x).toBeGreaterThan(3300 - 58);
    expect(Math.abs(m.z - 270)).toBeLessThan(2);
    expect(m.y).toBeGreaterThan(WATER_LEVEL + 9);
    expect(m.dx).toBeCloseTo(-1, 5);
    // Trained abeam to starboard (north, for a ship heading west), the barrel points north.
    const abeam = mk45Muzzle({ ...ship(), turret: -Math.PI / 2 });
    expect(abeam.dz).toBeCloseTo(-1, 5);
  });

  it('fires every 3 s from a 20-round drum, then refills it in 20 s', () => {
    const l = newMk45Loader();
    let tick = 0;
    let fired = 0;
    const firedAt: number[] = [];
    for (; tick < 30 * 120 && fired < MK45_DRUM + 1; tick++) {
      if (mk45Ready(l, tick)) {
        mk45Fire(l, tick);
        firedAt.push(tick);
        fired++;
      }
    }
    expect(firedAt[1]! - firedAt[0]!).toBe(MK45_INTERVAL_TICKS);
    // The 21st round waits for the drum: 20 s after the 20th.
    expect(firedAt[MK45_DRUM]! - firedAt[MK45_DRUM - 1]!).toBe(MK45_REFILL_TICKS);
  });

  it('lands a level shot close by, and reaches about 2 km at a few degrees of elevation', () => {
    const flat = mk45Fall(ship(), () => WATER_LEVEL);
    const near = Math.hypot(flat.x - 3300, flat.z - 270);
    expect(near).toBeLessThan(400);
    expect(flat.air).toBe(false);
    const lobbed = mk45Fall({ ...ship(), gun: (9 * Math.PI) / 180 }, () => WATER_LEVEL);
    const far = Math.hypot(lobbed.x - 3300, lobbed.z - 270);
    expect(far).toBeGreaterThan(1800);
    expect(far).toBeLessThan(2400);
    // High-angle fire bursts in the air when its fuse runs out, not kilometres away.
    expect(mk45Fall({ ...ship(), gun: MK45_HIGH }, () => WATER_LEVEL).air).toBe(true);
    // Something in the way stops it there.
    const wall = mk45Fall(ship(), () => WATER_LEVEL, (from) => (from.x < 3300 - 100 ? 0.5 : null));
    expect(Math.hypot(wall.x - 3300, wall.z - 270)).toBeLessThan(160);
  });
});
