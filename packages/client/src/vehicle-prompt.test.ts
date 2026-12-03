import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { aboardPrompt, boardPrompt } from './vehicle-prompt';

const boat = (model: number, driver = 0, extra: object = {}) => ({ id: 50, model, police: false, driver, occupant: 0, ...extra });
const car = (driver = 0) => ({ id: 3, model: VehicleModel.Cheetah, police: false, driver, occupant: 0 });

describe('vehicle prompts', () => {
  it('offers a free boat helm, and nothing for a parked car', () => {
    expect(boardPrompt(boat(VehicleModel.Speedboat), 0, false)).toBe('Press E to take the helm');
    expect(boardPrompt(boat(VehicleModel.JetSki), 0, true)).toBe('Tap ENTER to ride the jet ski');
    expect(boardPrompt(car(), 0, false)).toBeNull();
    expect(boardPrompt(null, 0, false)).toBeNull();
    // A police boat's crew is aboard: not ours to take.
    expect(boardPrompt(boat(VehicleModel.Rib, 0, { occupant: 9 }), 0, false)).toBeNull();
  });

  it('offers a ride along beside a player at the wheel while seats are free', () => {
    // The speedboat seats four: the helm and three passengers.
    expect(boardPrompt(boat(VehicleModel.Speedboat, 7), 0, false)).toBe('Press E to ride along · 3 seats free');
    expect(boardPrompt(boat(VehicleModel.Speedboat, 7), 2, true)).toBe('Tap ENTER to ride along · 1 seat free');
    expect(boardPrompt(boat(VehicleModel.Speedboat, 7), 3, false)).toBeNull();
    expect(boardPrompt(boat(VehicleModel.JetSki, 7), 0, false)).toBe('Press E to ride along · 1 seat free');
    expect(boardPrompt(car(7), 0, false)).toBe('Press E to ride along · 1 seat free');
  });

  it('says how to shoot out once aboard, and how a passenger gets out', () => {
    expect(aboardPrompt(boat(VehicleModel.JetSki, 7), true, true, false)).toBe('Hold right-click to aim, click to shoot');
    expect(aboardPrompt(boat(VehicleModel.JetSki, 7), false, true, false)).toBe('Hold right-click to aim, click to shoot · E to get out');
    expect(aboardPrompt(boat(VehicleModel.Speedboat, 7), false, true, true)).toBe('Hold FIRE to shoot · EXIT to get out');
    expect(aboardPrompt(car(7), true, true, true)).toBe('Hold FIRE to shoot');
    // Unarmed: a passenger still hears how to get out; a driver hears nothing.
    expect(aboardPrompt(boat(VehicleModel.Speedboat, 7), false, false, true)).toBe('Tap EXIT to get out');
    expect(aboardPrompt(car(7), true, false, false)).toBeNull();
    // No window gun for a pilot, a tank's commander or a Black Hawk's cabin.
    expect(aboardPrompt(boat(VehicleModel.Tank, 7), true, true, false)).toBeNull();
    expect(aboardPrompt(boat(VehicleModel.Apache, 7), true, true, false)).toBeNull();
    expect(aboardPrompt(boat(VehicleModel.BlackHawk, 7), false, true, true)).toBe('Tap EXIT to get out');
  });
});
