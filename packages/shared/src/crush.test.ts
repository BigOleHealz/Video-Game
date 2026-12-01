import { describe, expect, it } from 'vitest';
import { TANK } from './armor';
import { carCabin, PANES, Pane, paneLevel, SHATTERED } from './car-glass';
import { cellCentre, cellIndex, Crush, CRUSH_CELLS, CRUSH_COLS, CRUSH_ROWS, crushBytes, crushedGlass, crushedTyres, crushFromBytes, crushLevel, stampCrush, TRACK_INNER, withCrush } from './crush';
import { Wheel } from './tyres';
import { CHEETAH } from './vehicle';

const levels = (crush: number): number[][] => Array.from({ length: CRUSH_ROWS }, (_, r) => Array.from({ length: CRUSH_COLS }, (_, c) => crushLevel(crush, cellIndex(c, r))));

describe('where a tank crushes a car', () => {
  it('keeps two bits a cell in 48 bits, never springing back, and round-trips them as bytes', () => {
    let crush = 0;
    for (let i = 0; i < CRUSH_CELLS; i++) crush = withCrush(crush, i, (i % 3) as 0 | 1 | 2);
    for (let i = 0; i < CRUSH_CELLS; i++) expect(crushLevel(crush, i)).toBe(i % 3);
    expect(withCrush(crush, 2, Crush.Belly)).toBe(crush);
    expect(crushFromBytes(crushBytes(crush))).toBe(crush);
  });

  it('mashes two track-wide strips across a car the tank crosses side on, and caves the middle in under its belly', () => {
    // The car faces -Z (yaw 0); the tank crosses it from the side (yaw pi/2), centred on it.
    const crush = stampCrush(0, { x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: Math.PI / 2 });
    const grid = levels(crush);
    // Each row is one level all the way across (the tank spans the car's width): front and back rows under the tracks,
    // the middle rows under the belly.
    for (const row of grid) expect(new Set(row).size).toBe(1);
    const byRow = grid.map((row) => row[0]);
    expect(byRow[0]).toBe(Crush.Track);
    expect(byRow[CRUSH_ROWS - 1]).toBe(Crush.Track);
    expect(byRow.slice(2, 4)).toEqual([Crush.Belly, Crush.Belly]);
    // The wheels sit in the track strips: all four tyres burst.
    expect(crushedTyres(crush)).toBe(Wheel.FrontLeft | Wheel.FrontRight | Wheel.RearLeft | Wheel.RearRight);
  });

  it('crushes only what the tank has reached: a tank stopped on the back half leaves the bonnet whole', () => {
    // Facing the car's tail from behind, the tank's front just past the car's middle.
    const tank = { x: 0, z: TANK.halfLength - 0.2, yaw: 0 };
    const crush = stampCrush(0, { x: 0, z: 0, yaw: 0 }, tank);
    for (let r = 0; r < CRUSH_ROWS; r++) {
      const [, z] = cellCentre(0, r);
      const row = levels(crush)[r]!;
      if (z < -0.6) expect(row.every((l) => l === Crush.None)).toBe(true);
      if (z > 0.6) expect(row.some((l) => l > Crush.None)).toBe(true);
    }
    // Lengthwise the car fits between the tracks: the belly caves it in, and no track bursts a tyre.
    expect(levels(crush)[CRUSH_ROWS - 1]).toEqual([Crush.Belly, Crush.Belly, Crush.Belly, Crush.Belly]);
    expect(crushedTyres(crush)).toBe(0);
    // Off to one side, the left track runs up the car's left half and bursts the rear left tyre only.
    const offset = stampCrush(0, { x: 0, z: 0, yaw: 0 }, { ...tank, x: -CHEETAH.halfWidth * 0.75 + (TANK.halfWidth + TRACK_INNER) / 2 });
    expect(levels(offset)[CRUSH_ROWS - 1]![0]).toBe(Crush.Track);
    expect(crushedTyres(offset)).toBe(Wheel.RearLeft);
  });

  it('leaves the car alone where one track only clips its corner', () => {
    // A tank passing beside the car, its right track over the car's left edge at the front.
    const tank = { x: -CHEETAH.halfWidth - TANK.halfWidth + 0.5, z: -CHEETAH.halfLength - TANK.halfLength + 1.2, yaw: 0 };
    const grid = levels(stampCrush(0, { x: 0, z: 0, yaw: 0 }, tank));
    expect(grid[0]![0]).toBe(Crush.Track);
    expect(grid[0]![CRUSH_COLS - 1]).toBe(Crush.None);
    expect(grid[CRUSH_ROWS - 1]!.every((l) => l === Crush.None)).toBe(true);
  });

  it('shatters the glass over the rows the tank crushed and leaves the rest', () => {
    const v = { id: 2, police: false, glass: 0 };
    // Only the row under the rear window crushed: it goes, the windscreen holds.
    const cab = carCabin(v);
    const row = Math.floor((((cab.rearLow + cab.rearHigh) / 2 + CHEETAH.halfLength) / (CHEETAH.halfLength * 2)) * CRUSH_ROWS);
    const back = withCrush(0, cellIndex(1, row), Crush.Track);
    const after = crushedGlass({ ...v, crush: back });
    expect(paneLevel(after, Pane.Rear)).toBe(SHATTERED);
    expect(paneLevel(after, Pane.Windscreen)).toBe(0);
    // Crushed across the middle: every pane goes.
    let all = 0;
    for (let c = 0; c < CRUSH_COLS; c++) for (let r = 0; r < CRUSH_ROWS; r++) all = withCrush(all, cellIndex(c, r), Crush.Belly);
    const everything = crushedGlass({ ...v, crush: all });
    for (let p = 0; p < PANES; p++) expect(paneLevel(everything, p)).toBe(SHATTERED);
  });
});
