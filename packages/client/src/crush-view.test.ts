import { describe, expect, it } from 'vitest';
import { cellIndex, Crush, CRUSH_CELLS, VehicleModel, withCrush } from '@game/shared';
import { COLLAPSE_TIME, CrushView, sampleCrush } from './crush-view';
import { crushedHeight, CRUSH_SHAPE, packCrush } from './car-fleet';

type Car = { id: number; x: number; z: number; yaw: number; crushed: boolean; crush: number; crushCells?: ArrayLike<number> };

describe('drawing a crushed car', () => {
  it('blends the crush between cell centres', () => {
    const cells = new Array(CRUSH_CELLS).fill(0);
    cells[cellIndex(0, 0)] = 1;
    expect(sampleCrush(cells, -1, -1)).toBe(1);
    expect(sampleCrush(cells, 1, 1)).toBe(0);
    const between = sampleCrush(cells, -0.5, -1);
    expect(between).toBeGreaterThan(0);
    expect(between).toBeLessThan(1);
  });

  it('caves a car in over a moment where it was crushed in view, and draws a joiner\'s crushed car caved in at once', () => {
    const view = new CrushView();
    const grid = withCrush(0, cellIndex(1, 2), Crush.Track);
    const car: Car = { id: 5, x: 0, z: 30, yaw: 0, crushed: false, crush: 0 };
    view.update([car], [], 1 / 60);
    car.crushed = true;
    car.crush = grid;
    view.update([car], [], 1 / 60);
    const first = car.crushCells![cellIndex(1, 2)]!;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);
    for (let t = 0; t < COLLAPSE_TIME * 60 + 2; t++) view.update([car], [], 1 / 60);
    expect(car.crushCells![cellIndex(1, 2)]).toBe(1);
    expect(car.crushCells![cellIndex(1, 4)]).toBe(0);
    // Another client joining finds it crushed already.
    const joiner = new CrushView();
    const seen: Car = { id: car.id, x: car.x, z: car.z, yaw: car.yaw, crushed: true, crush: grid };
    joiner.update([seen], [], 1 / 60);
    expect(seen.crushCells![cellIndex(1, 2)]).toBe(1);
  });

  it('stamps the cells under a tank drawn over the car before the server says so', () => {
    const view = new CrushView();
    const car: Car = { id: 6, x: 0, z: 0, yaw: 0, crushed: true, crush: 0 };
    view.update([car], [], 1 / 60);
    for (let t = 0; t < 30; t++) view.update([car], [{ model: VehicleModel.Tank, x: 0, z: 0, yaw: Math.PI / 2 }], 1 / 60);
    expect(Math.max(...Array.from(car.crushCells!))).toBe(1);
  });

  it('keeps the doors and floor under the belly and mashes the body to the floor pan under a track', () => {
    const tall = 1.4;
    // Untouched: nothing moves.
    expect(crushedHeight(0, 1.2, tall).y).toBeCloseTo(1.2, 9);
    // Under the belly: the roof comes down to the beltline, the doors below it stay where they were.
    const belly = crushedHeight(0.5, tall, tall, 1);
    expect(belly.ceiling).toBeCloseTo(CRUSH_SHAPE.BELLY_TOP, 5);
    expect(belly.y).toBeCloseTo(CRUSH_SHAPE.BELLY_TOP, 5);
    expect(crushedHeight(0.5, 0.5, tall).y).toBe(0.5);
    // The roof dishes in more at the middle than at the edges.
    expect(crushedHeight(0.5, tall, tall, 0).y).toBeLessThan(belly.y);
    // Under a track: down to the floor pan, the sills left low.
    expect(crushedHeight(1, tall, tall).y).toBeCloseTo(CRUSH_SHAPE.FLOOR_TOP, 5);
    expect(crushedHeight(1, 0.1, tall).y).toBe(0.1);
  });

  it('packs 24 crush levels into four floats the GPU reads exactly', () => {
    const cells = Array.from({ length: CRUSH_CELLS }, (_, i) => (i % 16) / 15);
    const out = packCrush(cells, [0, 0, 0, 0]);
    for (const f of out) expect(f).toBeLessThan(2 ** 24);
    for (let i = 0; i < CRUSH_CELLS; i++) expect(Math.floor(Math.fround(out[Math.floor(i / 6)]!) / 16 ** (i % 6)) % 16).toBe(i % 16);
  });
});
