import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { MoveMode } from '../movement';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { poolAt, poolFloorAt, poolSurfaceAt } from '../pools';
import { SWIM_DRAFT } from '../swim';
import { CITY } from './city';
import { STRIP_POOLS, stripPoolBands, stripPoolFloors } from './strip-pools';
import { STRIP_BEACHWALK, STRIP_BLOCKS, STRIP_TOWERS, STRIP_X, towerEast } from './the-strip';

beforeAll(() => initPhysics());

describe('the Strip pool decks', () => {
  it('gives every tower a pool on its ocean side, inside one block, clear of the beachwalk and the tower and its podium', () => {
    expect(STRIP_POOLS.length).toBe(STRIP_TOWERS.length);
    for (const p of STRIP_POOLS) {
      const t = CITY.buildings.find((b) => b.id === p.tower)!;
      expect(p.deck.west).toBeGreaterThan(towerEast(t));
      expect(p.deck.east).toBeLessThan(STRIP_X.dune - STRIP_BEACHWALK);
      // In one block (the pit is cut from that block's slab).
      expect(STRIP_BLOCKS.some((l) => p.deck.north > l.north && p.deck.south < l.south)).toBe(true);
      expect(p.pit.west).toBeGreaterThan(p.deck.west + 3);
      expect(p.pit.east).toBeLessThan(p.deck.east - 3);
      expect(p.pit.north).toBeGreaterThan(p.deck.north + 5);
      expect(p.pit.south).toBeLessThan(p.deck.south - 5);
    }
    for (let i = 1; i < STRIP_POOLS.length; i++) expect(STRIP_POOLS[i]!.deck.south).toBeLessThan(STRIP_POOLS[i - 1]!.deck.north);
  });

  it('walks in down treads to a waist-deep shallow end, then steps down to a deep end you swim in', () => {
    for (const p of STRIP_POOLS) {
      const bands = stripPoolBands(p);
      expect(bands[0]!.west).toBe(p.pit.west);
      expect(bands[bands.length - 1]!.east).toBeCloseTo(p.pit.east, 6);
      for (let i = 1; i < bands.length; i++) {
        expect(bands[i]!.top).toBeLessThan(bands[i - 1]!.top);
        expect(bands[i - 1]!.top - bands[i]!.top).toBeLessThanOrEqual(0.4);
      }
      expect(p.surface - bands[0]!.top).toBeLessThan(0.4);
      expect(p.surface - bands[bands.length - 1]!.top).toBeGreaterThan(SWIM_DRAFT);
      expect(stripPoolFloors(p).length).toBe(bands.length);
    }
  });

  it('is a swimming pool to the swim code', () => {
    const p = STRIP_POOLS[4]!;
    const [x, z] = [p.pit.east - 1, (p.pit.north + p.pit.south) / 2];
    expect(poolAt(x, z)?.pit).toBe(p.pit);
    expect(poolSurfaceAt(x, z)).toBe(p.surface);
    expect(poolFloorAt(x, z)).toBe(p.pit.floor);
    expect(poolSurfaceAt(p.deck.west + 1, z)).toBeUndefined();
  });

  it('walks you in from the deck, down the treads, and has you swimming in the deep end', () => {
    const pool = STRIP_POOLS[4]!;
    const z = (pool.pit.north + pool.pit.south) / 2;
    const sim = new Simulation(CITY);
    const start = pool.pit.west - 2;
    sim.setPlayer(1, { x: start, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.physics.placeCharacter(1, start, 0, z);
    let seq = 0;
    const towards = (tx: number, seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        const p = sim.players.get(1)!;
        if (Math.abs(tx - p.x) < 0.35) break;
        sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(tx - p.x), 0), buttons: 0 }, TICK_DT);
      }
      return sim.players.get(1)!;
    };
    // Down the treads into the shallow end: standing, waist deep.
    const shallow = towards(pool.pit.west + 3.5, 8);
    expect(shallow.x).toBeGreaterThan(pool.pit.west + 2.5);
    expect(shallow.y).toBeLessThan(pool.surface - 0.6);
    expect(shallow.mode ?? MoveMode.Walk).not.toBe(MoveMode.Swim);
    // On to the deep end: swimming.
    const deep = towards(pool.pit.east - 1.5, 12);
    expect(deep.x).toBeGreaterThan(pool.pit.east - 4);
    expect(deep.mode).toBe(MoveMode.Swim);
    sim.dispose();
  });
});
