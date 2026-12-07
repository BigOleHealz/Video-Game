import { describe, expect, it } from 'vitest';
import { CarDoorWatch } from './car-doors';

const cars = (id: number) => id >= 100;

describe('car doors', () => {
  it('opens and shuts the door as someone gets in, and again as they get out', () => {
    const w = new CarDoorWatch();
    expect(w.update([{ id: 1, vehicle: 0 }], new Map(), cars, 0)).toEqual([]);
    const enter = w.update([{ id: 1, vehicle: 100 }], new Map(), cars, 1);
    expect(enter.map((e) => [e.car, e.kind])).toEqual([[100, 'open'], [100, 'close']]);
    expect(enter[1]!.after).toBeGreaterThan(0.3);
    expect(w.update([{ id: 1, vehicle: 100 }], new Map(), cars, 2)).toEqual([]);
    const exit = w.update([{ id: 1, vehicle: 0 }], new Map(), cars, 3);
    expect(exit.map((e) => [e.car, e.kind])).toEqual([[100, 'open'], [100, 'close']]);
  });

  it('is quiet for someone first seen already seated, and for boats and aircraft', () => {
    const w = new CarDoorWatch();
    expect(w.update([{ id: 1, vehicle: 100 }], new Map(), cars, 0)).toEqual([]);
    w.update([{ id: 2, vehicle: 0 }], new Map(), cars, 0);
    expect(w.update([{ id: 2, vehicle: 5 }], new Map(), cars, 1)).toEqual([]);
  });

  it('wrenches a carjacked door open, slams it once the thief is in, and adds no getting-in or thrown-out doors of its own', () => {
    const w = new CarDoorWatch();
    w.update([{ id: 1, vehicle: 0 }, { id: 2, vehicle: 100 }], new Map(), cars, 0);
    expect(w.update([{ id: 1, vehicle: 0 }, { id: 2, vehicle: 100 }], new Map([[100, 0.05]]), cars, 0.1)).toEqual([]);
    expect(w.update([{ id: 1, vehicle: 0 }, { id: 2, vehicle: 100 }], new Map([[100, 0.4]]), cars, 0.2)).toEqual([{ car: 100, kind: 'open', after: 0 }]);
    // The driver is thrown out and the thief gets in: no extra doors.
    expect(w.update([{ id: 1, vehicle: 100 }, { id: 2, vehicle: 0 }], new Map([[100, 1]]), cars, 1)).toEqual([]);
    expect(w.update([{ id: 1, vehicle: 100 }, { id: 2, vehicle: 0 }], new Map([[100, 0]]), cars, 2)).toEqual([{ car: 100, kind: 'close', after: 0 }]);
  });

  it('shuts a carjack door that was let go', () => {
    const w = new CarDoorWatch();
    w.update([], new Map([[100, 0.5]]), cars, 0);
    expect(w.update([], new Map(), cars, 0.5)).toEqual([{ car: 100, kind: 'close', after: 0 }]);
  });
});
