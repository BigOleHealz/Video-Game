import { aircraftGun, TICK_HZ, VehicleModel } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { gunVoices } from './aircraft-guns';

describe('aircraft guns', () => {
  it('the Apache fires at the real chain gun rate, about 600 rounds a minute', () => {
    const gun = aircraftGun({ model: VehicleModel.Apache })!;
    expect((60 * TICK_HZ) / gun.weapon.interval).toBeCloseTo(600, -1);
  });

  it('a close chain gun round is the recording plus a quiet lower copy, with no distant take', () => {
    const v = gunVoices('chain', 20, 0, 1);
    expect(v.map((x) => x.name)).toEqual(['chain', 'chain']);
    expect(v[0]!.rate).toBe(1);
    expect(v[1]!.rate).toBeLessThan(1);
    expect(v[1]!.level).toBeLessThan(v[0]!.level);
  });

  it('the cannon plays its own recording, unlayered', () => {
    expect(gunVoices('cannon', 10, 0, 1).map((x) => x.name)).toEqual(['cannon']);
    // The door minigun plays the Gatling burst, a touch quieter than the cannon's.
    expect(gunVoices('minigun', 10, 0, 1).map((x) => x.name)).toEqual(['cannon']);
    expect(gunVoices('minigun', 10, 0, 1)[0]!.level).toBeLessThan(gunVoices('cannon', 10, 0, 1)[0]!.level);
  });

  it('gives way to the distant take with range, one round in three', () => {
    expect(gunVoices('chain', 600, 0, 3).map((x) => x.name)).toEqual(['chain-far']);
    expect(gunVoices('cannon', 600, 0, 3).map((x) => x.name)).toEqual(['cannon-far']);
    expect(gunVoices('chain', 600, 0, 1)).toEqual([]);
    const mid = gunVoices('chain', 150, 0, 3);
    expect(mid.some((x) => x.name === 'chain')).toBe(true);
    expect(mid.some((x) => x.name === 'chain-far')).toBe(true);
  });

  it('shifts pitch up as the aircraft closes and down as it recedes', () => {
    const toward = gunVoices('chain', 40, 60, 1)[0]!.rate;
    const away = gunVoices('chain', 40, -60, 1)[0]!.rate;
    const still = gunVoices('chain', 40, 0, 1)[0]!.rate;
    expect(toward).toBeGreaterThan(still);
    expect(away).toBeLessThan(still);
  });
});
