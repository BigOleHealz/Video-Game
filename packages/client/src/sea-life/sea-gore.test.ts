import { describe, expect, it } from 'vitest';
import { MarinePhase, Species, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import { Gibs } from '../shark-kill';
import { BURST_RANGE, drawBurst, drawTear, SeaGore, type BurstEvent, type SeaGoreSinks } from './sea-gore';

const animal = (over: Partial<MarineSnapshot> = {}): MarineSnapshot => ({ id: 4, species: Species.Dolphin, phase: MarinePhase.Cruise, x: 0, y: WATER_LEVEL - 1.5, z: -20, yaw: 0, pitch: 0, target: 0, ...over });

function record() {
  const out = { blood: 0, chunks: 0, splash: 0, floating: true };
  const sinks: SeaGoreSinks = {
    blood: () => out.blood++,
    chunks: (_x, _y, _z, count, _size, look) => {
      out.chunks += count;
      if (!look.float) out.floating = false;
    },
    splash: () => out.splash++,
  };
  return { out, sinks };
}

describe('SeaGore', () => {
  it('blows each animal apart once, when it first comes through as burst', () => {
    const gore = new SeaGore();
    expect(gore.step([animal()], 0, 0, 0)).toEqual([]);
    const burst = animal({ phase: MarinePhase.Burst });
    expect(gore.step([burst], 0, 0, 0).map((e) => e.id)).toEqual([4]);
    // Still sent as burst for a while: nothing more.
    expect(gore.step([burst], 0, 0, 0)).toEqual([]);
    // Gone, then back alive (the same id respawns), then blown apart again.
    expect(gore.step([], 0, 0, 0)).toEqual([]);
    gore.step([animal()], 0, 0, 0);
    expect(gore.step([burst], 0, 0, 0)).toHaveLength(1);
  });

  it('leaves out one blowing apart too far off to see', () => {
    const gore = new SeaGore();
    expect(gore.step([animal({ phase: MarinePhase.Burst, z: -BURST_RANGE - 5 })], 0, 0, 0)).toEqual([]);
  });

  it('throws guts that float up with full gore, only blood when reduced, a splash alone with gore off', () => {
    const e: BurstEvent = { id: 4, species: Species.Manatee, x: 0, y: WATER_LEVEL - 1, z: 0, yaw: 0, pitch: 0 };
    const full = record();
    drawBurst(e, full.sinks, 'full', 22, 1);
    expect(full.out.chunks).toBeGreaterThanOrEqual(22);
    expect(full.out.floating).toBe(true);
    expect(full.out.blood).toBeGreaterThanOrEqual(3);
    expect(full.out.splash).toBe(1);
    const reduced = record();
    drawBurst(e, reduced.sinks, 'reduced', 0, 0.6);
    expect(reduced.out.chunks).toBe(0);
    expect(reduced.out.blood).toBeGreaterThan(0);
    const off = record();
    drawBurst(e, off.sinks, null, 0, 0);
    expect(off.out).toEqual({ blood: 0, chunks: 0, splash: 1, floating: true });
    // Deep down, no splash at the surface.
    const deep = record();
    drawBurst({ ...e, y: WATER_LEVEL - 6 }, deep.sinks, 'full', 22, 1);
    expect(deep.out.splash).toBe(0);
  });

  it('tears a few floating scraps and a gout of blood off a body each bite, more on the last, blood only when reduced', () => {
    const e = { id: 4, species: Species.Dolphin, x: 0, y: WATER_LEVEL - 0.3, z: 0, count: 1, last: false };
    const bite = record();
    drawTear(e, bite.sinks, 'full', 22, 1);
    expect(bite.out.chunks).toBeGreaterThanOrEqual(3);
    expect(bite.out.floating).toBe(true);
    expect(bite.out.blood).toBe(2);
    expect(bite.out.splash).toBe(0);
    const last = record();
    drawTear({ ...e, last: true }, last.sinks, 'full', 22, 1);
    expect(last.out.chunks).toBeGreaterThan(bite.out.chunks);
    const reduced = record();
    drawTear(e, reduced.sinks, 'reduced', 0, 0.6);
    expect(reduced.out.chunks).toBe(0);
    expect(reduced.out.blood).toBe(2);
    const off = record();
    drawTear(e, off.sinks, null, 0, 0);
    expect(off.out).toEqual({ blood: 0, chunks: 0, splash: 1, floating: true });
  });
});

describe('Gibs', () => {
  it('floats guts up to lie at the surface, sinks flesh, and lets a shark take what floats', () => {
    const bleeds: number[] = [];
    const gibs = new Gibs(40, (_x, y) => bleeds.push(y));
    gibs.burst(0, WATER_LEVEL - 3, 0, 5, 1, { float: true, life: 20 });
    gibs.burst(0, WATER_LEVEL - 3, 0, 5, 1);
    for (let i = 0; i < 60 * 5; i++) gibs.update(1 / 60);
    expect(gibs.mesh.visible).toBe(true);
    const ys: number[] = [];
    const m = new (gibs.mesh.instanceMatrix.array.constructor as Float32ArrayConstructor)(16);
    for (let i = 0; i < gibs.mesh.count; i++) {
      m.set(gibs.mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16));
      ys.push(m[13]!);
    }
    const floating = ys.filter((y) => y > WATER_LEVEL - 0.3);
    expect(floating).toHaveLength(5);
    for (const y of ys) expect(y).toBeLessThan(WATER_LEVEL);
    expect(bleeds.length).toBeGreaterThan(5);
    // A shark's mouth through the middle takes the floating ones.
    expect(gibs.eat(0.5, WATER_LEVEL - 0.1, 0.5, 4)).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < 60 * 10; i++) gibs.update(1 / 60);
    expect(gibs.active).toBe(0);
    expect(gibs.mesh.visible).toBe(false);
    gibs.dispose();
  });
});
