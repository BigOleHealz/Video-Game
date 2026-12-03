import { describe, expect, it } from 'vitest';
import { CRUSH_LIMBS, crushGore, crushPlan, splatGore } from './crush-gore';

describe('crush gore', () => {
  it('bursts the head, tears off three limbs, and is the same mess for one body on every client', () => {
    const plan = crushPlan('n42');
    expect(plan.parts[0]).toBe('head');
    expect(plan.parts.length).toBe(1 + CRUSH_LIMBS);
    expect(new Set(plan.parts).size).toBe(plan.parts.length);
    expect(crushPlan('n42')).toEqual(plan);
    expect(crushPlan('n43').parts).not.toEqual(plan.parts);
    // Low makes fewer bursts and splats, but takes the same parts.
    const low = crushPlan('n42', true);
    expect(low.parts).toEqual(plan.parts);
    expect(low.sprays.length).toBeLessThan(plan.sprays.length);
  });

  it('cuts the parts before the blood, blows blood out all round, pools it and scatters chunks', () => {
    const calls: string[] = [];
    const bursts: number[] = [];
    crushGore('p3', 5, 0.2, -4, 0, {
      cut: (part) => { calls.push(`cut ${part}`); return true; },
      burst: (_x, y, _z, dx, dz, _a, floor) => { calls.push('burst'); bursts.push(Math.atan2(dz, dx)); expect(floor).toBe(0); expect(y).toBeGreaterThanOrEqual(0.25); },
      splat: (x, y, z, size) => { calls.push('splat'); expect(y).toBe(0); expect(Math.hypot(x - 5, z + 4)).toBeLessThan(2.5); expect(size).toBeGreaterThan(0); },
      bleedOut: () => calls.push('pool'),
      chunks: (_x, _y, _z, count) => { calls.push('chunks'); expect(count).toBeGreaterThan(10); },
    });
    expect(calls.slice(0, 4).every((c) => c.startsWith('cut'))).toBe(true);
    expect(calls).toContain('pool');
    expect(calls).toContain('chunks');
    // The bursts go every way, not one.
    const spread = Math.max(...bursts) - Math.min(...bursts);
    expect(spread).toBeGreaterThan(Math.PI);
  });

  it('with reduced gore (no limbs, no chunks) it still bleeds', () => {
    let splats = 0;
    crushGore('p3', 0, 0, 0, 0, { burst: () => {}, splat: () => splats++, bleedOut: () => {} }, true);
    expect(splats).toBeGreaterThan(3);
  });
});

describe('fall splat gore', () => {
  it('bursts blood all round, splats and pools it, and takes nothing off the body', () => {
    const calls: string[] = [];
    let cut = 0;
    splatGore('p3', 5, 0.2, -4, 0, {
      cut: () => { cut++; return true; },
      burst: () => calls.push('burst'),
      splat: (_x, y) => { calls.push('splat'); expect(y).toBe(0); },
      bleedOut: () => calls.push('pool'),
    });
    expect(calls.filter((c) => c === 'burst').length).toBeGreaterThanOrEqual(4);
    expect(calls.filter((c) => c === 'splat').length).toBeGreaterThan(3);
    expect(calls).toContain('pool');
    expect(cut).toBe(0);
  });
});
