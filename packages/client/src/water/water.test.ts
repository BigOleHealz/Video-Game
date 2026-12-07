import { describe, expect, it } from 'vitest';
import { bakeWaveFrames, heightFieldAt, type SpectrumOptions } from './spectrum';
import { bakeShoreField, rectDistance, shoreDistance } from './shore';
import { heightAt, maxSwellHeight, SWELLS } from './waves';
import { bayLands } from './lands';
import { PROFILES } from '../quality';
import { mangroveTint } from './water';
import { MANGROVE_KEY, mangroveStands } from '@game/shared';

const OPTIONS: SpectrumOptions = { size: 32, frames: 16, loop: 8, patch: 24, wind: 6.5, windAngle: 2.3, rmsSlope: 0.11, seed: 7 };

describe('baked chop', () => {
  it('is the same for the same seed and different for another', () => {
    const a = bakeWaveFrames(OPTIONS).data;
    expect(bakeWaveFrames(OPTIONS).data).toEqual(a);
    expect(bakeWaveFrames({ ...OPTIONS, seed: 8 }).data).not.toEqual(a);
  });

  it('loops in time: one loop later the surface is back where it started', () => {
    const start = heightFieldAt(OPTIONS, 0);
    const later = heightFieldAt(OPTIONS, OPTIONS.loop);
    const peak = Math.max(...start.map(Math.abs));
    for (let i = 0; i < start.length; i++) expect(Math.abs(later[i]! - start[i]!)).toBeLessThan(peak * 1e-6);
    // And it does move in between.
    const mid = heightFieldAt(OPTIONS, OPTIONS.loop / 3);
    expect(mid.some((h, i) => Math.abs(h - start[i]!) > peak * 0.1)).toBe(true);
  });

  it('encodes slopes centred on 128 with the asked-for steepness', () => {
    const { data, slopeRange, size, frames } = bakeWaveFrames(OPTIONS);
    let sum = 0;
    let sq = 0;
    const count = size * size * frames;
    for (let i = 0; i < count; i++) {
      const sx = ((data[i * 4]! - 127.5) / 127.5) * slopeRange;
      sum += sx;
      sq += sx * sx;
      expect(data[i * 4 + 3]).toBe(255);
    }
    expect(Math.abs(sum / count)).toBeLessThan(0.01);
    // RMS of one slope axis; both axes together give rmsSlope, wind and spreading split it unevenly.
    const rms = Math.sqrt(sq / count);
    expect(rms).toBeGreaterThan(0.04);
    expect(rms).toBeLessThan(0.11);
  });

  it('bakes the sizes the tiers ask for quickly enough to do at load', () => {
    const started = performance.now();
    const frames = bakeWaveFrames({ ...OPTIONS, size: 128, frames: 32 });
    expect(frames.data.length).toBe(128 * 128 * 4 * 32);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('shore distance field', () => {
  const land = { x0: -10, x1: 10, z0: -5, z1: 5 };

  it('measures distance to a rectangle, zero inside', () => {
    expect(rectDistance(land, 0, 0)).toBe(0);
    expect(rectDistance(land, 13, 0)).toBe(3);
    expect(rectDistance(land, 13, 9)).toBeCloseTo(5);
  });

  it('reads back near the true distance and open water past the range', () => {
    const field = bakeShoreField([land], 256, 40);
    for (const [x, z] of [[12, 0], [0, 20], [-25, -15], [10.5, 5.5]] as const) {
      expect(Math.abs(shoreDistance(field, x, z) - Math.min(40, rectDistance(land, x, z)))).toBeLessThan(0.6);
    }
    expect(shoreDistance(field, 500, 500)).toBe(40);
    // The texture's own edge must read as open water, since the GPU clamps to it.
    const edge = field.data.slice(0, field.res);
    expect(Math.min(...edge)).toBe(255);
  });

  it('bakes exactly what asking every rect at every texel gives (each rect visits only the texels in its range)', () => {
    const rects = [land, { x0: 30, x1: 34, z0: -50, z1: 60 }, { x0: -80, x1: -20, z0: 25, z1: 27 }, { x0: -5, x1: -4.9, z0: -70, z1: -69 }];
    const field = bakeShoreField(rects, 200, 40);
    const texel = field.size / field.res;
    for (let j = 0; j < field.res; j++) {
      for (let i = 0; i < field.res; i++) {
        const [x, z] = [field.x0 + (i + 0.5) * texel, field.z0 + (j + 0.5) * texel];
        let d = 40;
        for (const r of rects) d = Math.min(d, rectDistance(r, x, z));
        if (field.data[j * field.res + i] !== Math.round((d / 40) * 255)) throw new Error(`texel ${i},${j}: ${field.data[j * field.res + i]} vs ${Math.round((d / 40) * 255)}`);
      }
    }
  });

  it('covers the mainland seawall with its foam line', () => {
    const mainland = { name: 'Mainland', kind: 'land' as const, west: -76, east: 43, north: -60, south: 76 };
    const { lands } = bayLands([mainland], 0.5);
    const field = bakeShoreField(lands, 512, 40);
    expect(shoreDistance(field, 44, 0)).toBeLessThan(1);
    expect(shoreDistance(field, 0, -61)).toBeLessThan(1);
    expect(shoreDistance(field, 80, 0)).toBeGreaterThan(30);
  });
});

describe('swell', () => {
  it('stays within its amplitude and moves with time', () => {
    const max = maxSwellHeight();
    expect(max).toBeLessThan(0.25);
    let moved = false;
    for (let i = 0; i < 50; i++) {
      const [x, z] = [i * 7.3, i * -3.1];
      const h = heightAt(x, z, 0);
      expect(Math.abs(h)).toBeLessThanOrEqual(max + 1e-9);
      if (Math.abs(heightAt(x, z, 1.5) - h) > 0.01) moved = true;
    }
    expect(moved).toBe(true);
    expect(SWELLS.length).toBeGreaterThan(0);
  });
});

describe('water quality', () => {
  it('keeps Low to one flat quad with no extra passes', () => {
    const low = PROFILES.low.water;
    expect(low.reflection).toBe(0);
    expect(low.refraction).toBe(false);
    expect(low.grid).toBe(0);
  });
  it('gives Medium and High the reflection and refraction, High at more resolution', () => {
    expect(PROFILES.medium.water.reflection).toBeGreaterThan(0);
    expect(PROFILES.high.water.reflection).toBeGreaterThan(PROFILES.medium.water.reflection);
    expect(PROFILES.medium.water.refraction && PROFILES.high.water.refraction).toBe(true);
  });
});

describe('far reflections', () => {
  it('streak taps keep the reflection energy (weights sum to 1)', async () => {
    const { STREAK_WEIGHTS } = await import('./water');
    const sum = STREAK_WEIGHTS.reduce((s, w, i) => s + (i === 0 ? w : 2 * w), 0);
    expect(sum).toBeCloseTo(1, 6);
    // Each pair further out weighs less: a streak fades towards its ends instead of ghosting a copy.
    for (let i = 1; i < STREAK_WEIGHTS.length; i++) expect(STREAK_WEIGHTS[i]!).toBeLessThan(STREAK_WEIGHTS[i - 1]!);
  });
});

describe('mangrove creek tint', () => {
  it('stains and calms the water among Mangrove Key\'s trees and leaves open water alone', () => {
    const trees = mangroveStands(MANGROVE_KEY);
    const t = mangroveTint(trees)!;
    const at = (x: number, z: number) => {
      const o = (Math.floor((z - t.north) / t.texel) * t.width + Math.floor((x - t.west) / t.texel)) * 4;
      return { tea: t.data[o + 1]!, calm: t.data[o + 2]! };
    };
    // The east creek, between the trees: tea-dark and still. The map's edge: open bay.
    const creek = at(1790, -352);
    expect(creek.tea).toBeGreaterThan(200);
    expect(creek.calm).toBeGreaterThan(200);
    expect(at(t.west + 1, t.north + 1)).toEqual({ tea: 0, calm: 0 });
    // The key's open south beach water, well off the trees, stays the bay's.
    expect(at(1700, -170).tea).toBeLessThan(40);
    expect(mangroveTint([])).toBeNull();
  });
});
