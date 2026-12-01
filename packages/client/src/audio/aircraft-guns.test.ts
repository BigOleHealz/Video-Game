import { aircraftGun, TICK_HZ, VehicleModel } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { gunVoices } from './aircraft-guns';
import { BURST_GAP, burstOver, CHAIN_LOOP } from './gun-bursts';

/** The recorded M230 fires about 10.19 rounds a second (build_apache_m230.py measures it from the audio). */
const RECORDED_ROUNDS_PER_SECOND = 10.19;

describe('aircraft guns', () => {
  it('the Apache fires at the real chain gun rate, about 600 rounds a minute', () => {
    const gun = aircraftGun({ model: VehicleModel.Apache })!;
    expect((60 * TICK_HZ) / gun.weapon.interval).toBeCloseTo(600, -1);
  });

  it('the chain gun loop is a whole number of recorded rounds, so the cadence holds across the seam', () => {
    const rounds = (CHAIN_LOOP.end - CHAIN_LOOP.start) * RECORDED_ROUNDS_PER_SECOND;
    expect(Math.abs(rounds - Math.round(rounds))).toBeLessThan(0.1);
    expect(Math.round(rounds)).toBe(20);
  });

  it('the recording matches the game rate within a few percent, so the loop needs no retiming', () => {
    const gun = aircraftGun({ model: VehicleModel.Apache })!;
    const gameRate = TICK_HZ / gun.weapon.interval;
    expect(Math.abs(gameRate - RECORDED_ROUNDS_PER_SECOND) / gameRate).toBeLessThan(0.03);
  });

  it('a burst ends only after a gap longer than a round, and snapshot batching gets more slack than our own gun', () => {
    const interval = 1 / 10;
    expect(burstOver(1.0 + interval, 1.0, true)).toBe(false);
    expect(burstOver(1.0 + BURST_GAP.own + 0.01, 1.0, true)).toBe(true);
    expect(burstOver(1.0 + BURST_GAP.own + 0.01, 1.0, false)).toBe(false);
    expect(burstOver(1.0 + BURST_GAP.other + 0.01, 1.0, false)).toBe(true);
    expect(BURST_GAP.own).toBeGreaterThan(interval);
  });

  it('the chain gun has no per-round voices: it is a burst recording', () => {
    expect(gunVoices('chain', 20, 0, 1)).toEqual([]);
    expect(gunVoices('chain', 600, 0, 3)).toEqual([]);
  });

  it('the cannon plays its own recording, unlayered', () => {
    expect(gunVoices('cannon', 10, 0, 1).map((x) => x.name)).toEqual(['cannon']);
    // The door minigun plays the Gatling burst, a touch quieter than the cannon's.
    expect(gunVoices('minigun', 10, 0, 1).map((x) => x.name)).toEqual(['cannon']);
    expect(gunVoices('minigun', 10, 0, 1)[0]!.level).toBeLessThan(gunVoices('cannon', 10, 0, 1)[0]!.level);
  });

  it('gives way to the distant take with range, one round in three', () => {
    expect(gunVoices('cannon', 600, 0, 3).map((x) => x.name)).toEqual(['cannon-far']);
    expect(gunVoices('cannon', 600, 0, 1)).toEqual([]);
    const mid = gunVoices('cannon', 150, 0, 3);
    expect(mid.some((x) => x.name === 'cannon')).toBe(true);
    expect(mid.some((x) => x.name === 'cannon-far')).toBe(true);
  });

  it('shifts pitch up as the aircraft closes and down as it recedes', () => {
    const toward = gunVoices('cannon', 40, 60, 1)[0]!.rate;
    const away = gunVoices('cannon', 40, -60, 1)[0]!.rate;
    const still = gunVoices('cannon', 40, 0, 1)[0]!.rate;
    expect(toward).toBeGreaterThan(still);
    expect(away).toBeLessThan(still);
  });
});
