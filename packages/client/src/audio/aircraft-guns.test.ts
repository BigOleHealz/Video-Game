import { aircraftGun, TICK_HZ, VehicleModel } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { gunVoices } from './aircraft-guns';

describe('aircraft guns', () => {
  it('the Apache fires at the real chain gun rate, about 600 rounds a minute', () => {
    const gun = aircraftGun({ model: VehicleModel.Apache })!;
    expect((60 * TICK_HZ) / gun.weapon.interval).toBeCloseTo(600, -1);
  });

  it('a close round is two layers of the heavy report, pitched down, with no distant take', () => {
    const v = gunVoices('chain', 20, 0, 1);
    expect(v.map((x) => x.name)).toEqual(['turret', 'turret']);
    expect(v.every((x) => x.rate < 0.8)).toBe(true);
    expect(v[1]!.rate).toBeLessThan(v[0]!.rate);
  });

  it('the cannon is lighter than the chain gun', () => {
    expect(gunVoices('cannon', 10, 0, 1)[0]!.rate).toBeGreaterThan(gunVoices('chain', 10, 0, 1)[0]!.rate);
  });

  it('gives way to the distant take with range, one round in three', () => {
    expect(gunVoices('chain', 600, 0, 3).map((x) => x.name)).toEqual(['turret-far']);
    expect(gunVoices('chain', 600, 0, 1)).toEqual([]);
    const mid = gunVoices('chain', 150, 0, 3);
    expect(mid.some((x) => x.name === 'turret')).toBe(true);
    expect(mid.some((x) => x.name === 'turret-far')).toBe(true);
  });

  it('shifts pitch up as the aircraft closes and down as it recedes', () => {
    const toward = gunVoices('chain', 40, 60, 1)[0]!.rate;
    const away = gunVoices('chain', 40, -60, 1)[0]!.rate;
    const still = gunVoices('chain', 40, 0, 1)[0]!.rate;
    expect(toward).toBeGreaterThan(still);
    expect(away).toBeLessThan(still);
  });
});
