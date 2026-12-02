import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { crewOf, seatFree, seatRows } from './seat-hud';

const hawk = { id: 81, model: VehicleModel.BlackHawk, police: false, driver: 7 };

describe('seat panel', () => {
  it('lists every Black Hawk seat by number key, with the pilot and passengers where they sit', () => {
    const crew = crewOf(hawk, [
      { id: 3, vehicle: 81, seat: 2 },
      { id: 4, vehicle: 81, seat: 5 },
      { id: 5, vehicle: 12, seat: 1 },
      { id: 6, vehicle: 0 },
    ]);
    expect([...crew.entries()].sort((x, y) => x[0] - y[0])).toEqual([[0, 7], [2, 3], [5, 4]]);
    const rows = seatRows(hawk, crew, 3)!;
    expect(rows.map((r) => r.key)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(rows.slice(0, 4).map((r) => r.name)).toEqual(['Pilot', 'Left gunner', 'Right gunner', 'Co-pilot']);
    expect(rows[0]).toMatchObject({ who: 7, you: false });
    expect(rows[2]).toMatchObject({ who: 3, you: true });
    expect(rows[1]).toMatchObject({ who: 0, you: false });
  });

  it('shows nothing in a one-seat aircraft or a car', () => {
    expect(seatRows({ id: 80, model: VehicleModel.Apache, police: false, driver: 1 }, new Map(), 1)).toBeNull();
    expect(seatRows({ id: 1, police: false, driver: 1 }, new Map(), 1)).toBeNull();
  });

  it('asks the server only for a seat nobody else holds', () => {
    const crew = crewOf(hawk, [{ id: 3, vehicle: 81, seat: 2 }]);
    expect(seatFree(crew, 0, 3)).toBe(false);
    expect(seatFree(crew, 2, 3)).toBe(true);
    expect(seatFree(crew, 1, 3)).toBe(true);
    expect(seatFree(crewOf({ ...hawk, driver: 0 }, []), 0, 3)).toBe(true);
  });
});
