import { describe, expect, it } from 'vitest';
import { formatRaceTime, RACE_FINISH_PAY, RACE_PURSE, RACE_TRIAL_PAY, racePay, raceClassOf } from './race';
import { VehicleModel } from './boat';

describe('race pay', () => {
  it('pays the purse by place, and a finisher outside it a little', () => {
    expect(racePay(1, 4, 50, 60)).toBe(RACE_PURSE[0]);
    expect(racePay(3, 4, 50, 60)).toBe(RACE_PURSE[2]);
    expect(racePay(4, 4, 50, 60)).toBe(RACE_FINISH_PAY);
  });

  it('pays a time trial only inside the target time, however long it took otherwise', () => {
    expect(racePay(1, 1, 59, 60)).toBe(RACE_TRIAL_PAY);
    expect(racePay(1, 1, 61, 60)).toBe(0);
  });

  it('reads a time as m:ss.t and sorts the vehicle into its class', () => {
    expect(formatRaceTime(30 * 75 + 9)).toBe('1:15.3');
    expect(raceClassOf({})).toBe('car');
    expect(raceClassOf({ model: VehicleModel.JetSki })).toBe('boat');
    expect(raceClassOf({ model: VehicleModel.F35B })).toBe('air');
    expect(raceClassOf({ model: VehicleModel.Tank })).toBe('car');
  });
});
