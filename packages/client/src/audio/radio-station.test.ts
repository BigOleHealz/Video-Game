import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { nextStation, pressRadio, RADIO_BY_DEFAULT, RADIO_OFF, RADIO_STATIONS, radioLabel, radioOnByDefault, rideStartStation } from './game-audio';

describe('car radio stations', () => {
  it('cycles through every station, then off, then back to the first', () => {
    let s = 0;
    const seen: number[] = [s];
    for (let i = 0; i < RADIO_STATIONS.length + 1; i++) seen.push((s = nextStation(s)));
    expect(seen.slice(0, RADIO_STATIONS.length)).toEqual(RADIO_STATIONS.map((_, i) => i));
    expect(seen[RADIO_STATIONS.length]).toBe(RADIO_OFF);
    expect(seen[RADIO_STATIONS.length + 1]).toBe(0);
    expect(nextStation(1, 3)).toBe(2);
    expect(nextStation(2, 3)).toBe(RADIO_OFF);
    expect(nextStation(RADIO_OFF, 0)).toBe(RADIO_OFF);
  });

  it('labels the station or off, with the key on desktop only', () => {
    expect(radioLabel(0, false)).toBe(`RADIO: ${RADIO_STATIONS[0]} · O`);
    expect(radioLabel(RADIO_OFF, true)).toBe('RADIO OFF');
  });
});

describe('radio on by default only where a vehicle would have one', () => {
  it('covers every vehicle model', () => {
    expect(Object.keys(RADIO_BY_DEFAULT).sort()).toEqual(Object.keys(VehicleModel).sort());
  });

  it('plays in cars, the cruiser and the speedboat, and not in the jet ski, RIB, military vehicles, aircraft or sub', () => {
    for (const m of [undefined, VehicleModel.Cheetah, VehicleModel.Paloma, VehicleModel.Speedboat]) expect(radioOnByDefault(m)).toBe(true);
    for (const m of [VehicleModel.JetSki, VehicleModel.Rib, VehicleModel.Humvee, VehicleModel.Tank, VehicleModel.Himars, VehicleModel.Apache, VehicleModel.BlackHawk, VehicleModel.F35B, VehicleModel.Sub, VehicleModel.Destroyer]) {
      expect(radioOnByDefault(m)).toBe(false);
      expect(rideStartStation(0, m)).toBe(RADIO_OFF);
    }
    expect(rideStartStation(0, VehicleModel.Cheetah)).toBe(0);
    // Turned off by the player: a car starts quiet too.
    expect(rideStartStation(RADIO_OFF, VehicleModel.Cheetah)).toBe(RADIO_OFF);
  });

  it('turns on with O in a vehicle without one, for that ride only', () => {
    const on = pressRadio(RADIO_OFF, 0, VehicleModel.F35B);
    expect(on).toEqual({ ride: 0, saved: 0 });
    // Even when the player switched music off in a car, O in the jet plays the first station, and remembers nothing.
    expect(pressRadio(RADIO_OFF, RADIO_OFF, VehicleModel.Apache)).toEqual({ ride: 0, saved: RADIO_OFF });
    // And off again past the last station, without touching the saved choice.
    expect(pressRadio(RADIO_STATIONS.length - 1, 0, VehicleModel.Apache)).toEqual({ ride: RADIO_OFF, saved: 0 });
  });

  it('remembers a choice made in a car for the next car', () => {
    expect(pressRadio(RADIO_STATIONS.length - 1, RADIO_STATIONS.length - 1, VehicleModel.Cheetah)).toEqual({ ride: RADIO_OFF, saved: RADIO_OFF });
    expect(pressRadio(RADIO_OFF, RADIO_OFF, VehicleModel.Speedboat)).toEqual({ ride: 0, saved: 0 });
  });
});
