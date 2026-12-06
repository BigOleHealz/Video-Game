import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CAR_CLASSES, TRAFFIC_SHARES } from '@game/shared';
import { ARMORED_STYLE, policeFleetIndex, POLICE_STYLE, STYLES, styleFor, styleIndexFor, stylesFor } from './car-styles';

/** The material names inside a model file, read from the GLB's JSON chunk. */
function materialNames(model: string): string[] {
  const buf = readFileSync(join(import.meta.dirname, '../../../assets/models', `${model}.glb`));
  const len = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + len).toString('utf8')) as { materials?: { name?: string }[] };
  return (json.materials ?? []).map((m) => m.name ?? '');
}

describe('car styles', () => {
  it('names paint and glass materials that exist in each model (a stale name leaves a car unpainted or opaque)', () => {
    for (const style of [...STYLES, POLICE_STYLE, ARMORED_STYLE]) {
      const names = materialNames(style.model);
      for (const name of [...style.body, ...style.glass]) expect(names, `${style.id}: ${name}`).toContain(name);
    }
  });

  it('draws the layout\'s own car as the Cheetah and every police cruiser as the patrol sedan, on every tier', () => {
    expect(STYLES[styleIndexFor(1)]!.id).toBe('cheetah');
    for (const count of [1, 2, 3, 6, 99]) {
      const fleets = stylesFor(count);
      expect(fleets[policeFleetIndex(count)]).toBe(POLICE_STYLE);
      // The cash truck draws as itself on every tier, police flag or not.
      expect(fleets[styleIndexFor(0xec01, false, count)]).toBe(ARMORED_STYLE);
      expect(styleFor(1, false, count).id).toBe('cheetah');
      for (let id = 1; id < 200; id++) expect(styleFor(id, true, count)).toBe(POLICE_STYLE);
    }
  });

  it('draws every car as its class in the shared physics (a supercar looks like one), in the same traffic shares', () => {
    expect(STYLES.map((s) => s.id)).toEqual(CAR_CLASSES.map((c) => c.id));
    expect(STYLES.map((s) => s.share)).toEqual([...TRAFFIC_SHARES]);
  });

  it('keeps a car in one style, whatever the call order', () => {
    const forward = Array.from({ length: 300 }, (_, i) => styleIndexFor(i + 2));
    const backward = Array.from({ length: 300 }, (_, i) => styleIndexFor(301 - i)).reverse();
    expect(backward).toEqual(forward);
  });

  it('spreads traffic over every style roughly by share, and neighbouring ids differ', () => {
    const counts = STYLES.map(() => 0);
    const n = 6000;
    for (let id = 2; id < n + 2; id++) counts[styleIndexFor(id)]!++;
    const total = STYLES.reduce((s, st) => s + st.share, 0);
    STYLES.forEach((style, i) => {
      const expected = (n * style.share) / total;
      expect(counts[i]!, style.id).toBeGreaterThan(expected * 0.8);
      expect(counts[i]!, style.id).toBeLessThan(expected * 1.2);
    });
    let runs = 0;
    for (let id = 2; id < 500; id++) if (styleIndexFor(id) === styleIndexFor(id + 1)) runs++;
    expect(runs).toBeLessThan(250);
  });

  it('seats every driver on the left, inside the cabin and ahead of the rear axle', () => {
    for (const style of [...STYLES, POLICE_STYLE]) {
      expect(Math.abs(style.seat.x), style.id).toBeGreaterThan(0.2);
      expect(style.seat.y, style.id).toBeGreaterThan(0.15);
      // A full-size pickup's hip is high (0.86 m drawn at its 5.2 m), a car's 0.3 to 0.7.
      expect(style.seat.y, style.id).toBeLessThan(style.id === 'pickup' ? 0.95 : 0.8);
      expect(Math.abs(style.seat.z), style.id).toBeLessThan(0.6);
    }
  });

  it('keeps to the first `count` styles when a tier carries fewer', () => {
    for (let id = 2; id < 400; id++) {
      expect(styleIndexFor(id, false, 3)).toBeLessThan(3);
      expect(styleIndexFor(id, false, 1)).toBe(0);
    }
    const seen = new Set<number>();
    for (let id = 2; id < 400; id++) seen.add(styleIndexFor(id, false, 3));
    expect(seen.size).toBe(3);
  });
});
