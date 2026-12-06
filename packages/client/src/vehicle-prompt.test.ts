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
    expect(aboardPrompt(boat(VehicleModel.JetSki, 7), true, true, false)).toBe('Tap right-click to toggle aim (or hold it), click to shoot');
    expect(aboardPrompt(boat(VehicleModel.JetSki, 7), false, true, false)).toBe('Tap right-click to toggle aim (or hold it), click to shoot · E to get out');
    expect(aboardPrompt(boat(VehicleModel.Speedboat, 7), false, true, true)).toBe('Hold SHOOT to shoot · EXIT to get out');
    expect(aboardPrompt(car(7), true, true, true)).toBe('Hold SHOOT to shoot');
    // Unarmed: a passenger still hears how to get out; a driver hears nothing.
    expect(aboardPrompt(boat(VehicleModel.Speedboat, 7), false, false, true)).toBe('Tap EXIT to get out');
    expect(aboardPrompt(car(7), true, false, false)).toBeNull();
    // Every vehicle with a window gun gets the same line (boats, the jet ski and the sub included), and the phone
    // line names the button the phone shows in a vehicle (SHOOT), never a mouse button.
    for (const model of [VehicleModel.Speedboat, VehicleModel.JetSki, VehicleModel.Rib, VehicleModel.Sub, VehicleModel.Cheetah, VehicleModel.Humvee]) {
      expect(aboardPrompt(boat(model, 7), true, true, false)).toBe('Tap right-click to toggle aim (or hold it), click to shoot');
      expect(aboardPrompt(boat(model, 7), true, true, true)).toBe('Hold SHOOT to shoot');
    }
    // No window gun for a pilot, a tank's commander or a Black Hawk's cabin.
    expect(aboardPrompt(boat(VehicleModel.Tank, 7), true, true, false)).toBeNull();
    expect(aboardPrompt(boat(VehicleModel.Apache, 7), true, true, false)).toBeNull();
    expect(aboardPrompt(boat(VehicleModel.BlackHawk, 7), false, true, true)).toBe('Tap EXIT to get out');
  });
});

describe('boardPrompt on the destroyer\'s deck', () => {
  it('offers the nearest station, not her helm', () => {
    const ship = { id: 96, model: VehicleModel.Destroyer, driver: 0 };
    expect(boardPrompt(ship, 0, false, true)).toBe('Press E to take a station');
    expect(boardPrompt(ship, 0, false)).toContain('helm');
  });

  it('offers a free battery gun to man, says how to fire it and step off, and nothing once it is manned', () => {
    const gun = { id: 94, model: VehicleModel.CoastalGun, police: false, driver: 0, occupant: 0 };
    expect(boardPrompt(gun, 0, false)).toBe('Press E to man the gun');
    expect(boardPrompt(gun, 0, true)).toBe('Tap ENTER to man the gun');
    expect(boardPrompt({ ...gun, driver: 2 }, 0, false)).toBeNull();
    const aboard = aboardPrompt(gun, true, true, true)!;
    expect(aboard).toContain('to fire');
    expect(aboard).toContain('to step off');
  });

  it('gives the destroyer\'s helmsman no drive-by hint (#895)', () => {
    const ship = boat(VehicleModel.Destroyer, 1);
    expect(aboardPrompt(ship, true, true, false)).toBeNull();
  });
});
