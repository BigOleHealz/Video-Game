import { describe, expect, it } from 'vitest';
import { CITY, EAST_QUAY } from '@game/shared';
import { DECK_TOP, FASCIA_THICKNESS, PILE_RADIUS, PLANK_GAP, planDock } from './dock-plan';

const plan = planDock(CITY.lands, EAST_QUAY);
const inLand = (x: number, z: number, tol = 0) => CITY.lands.some((l) => x > l.west - tol && x < l.east + tol && z > l.north - tol && z < l.south + tol);

describe('timber dock plan', () => {
  it('is deterministic', () => {
    expect(planDock(CITY.lands, EAST_QUAY)).toEqual(plan);
  });

  it('keeps every board on the quay, so the walking surface is the collider', () => {
    expect(plan.planks.length).toBeGreaterThan(500);
    for (const p of plan.planks) {
      expect(EAST_QUAY.some((l) => p.x0 >= l.west - 1e-6 && p.x1 <= l.east + 1e-6 && p.z0 >= l.north - 1e-6 && p.z1 <= l.south + 1e-6)).toBe(true);
    }
  });

  it('leaves a gap between neighbouring boards', () => {
    const rows = new Map<string, number[][]>();
    for (const p of plan.planks) {
      const key = `${p.along}:${p.along === 'z' ? p.z0.toFixed(2) : p.x0.toFixed(2)}`;
      rows.set(key, [...(rows.get(key) ?? []), p.along === 'z' ? [p.x0, p.x1] : [p.z0, p.z1]]);
    }
    for (const spans of rows.values()) {
      spans.sort((a, b) => a[0]! - b[0]!);
      for (let i = 1; i < spans.length; i++) expect(spans[i]![0]! - spans[i - 1]![1]!).toBeGreaterThanOrEqual(PLANK_GAP - 1e-6);
    }
  });

  it('stands pilings and fascia outside the deck, within the seawall collider', () => {
    expect(plan.piles.length).toBeGreaterThan(40);
    for (const p of plan.piles) expect(inLand(p.x, p.z, 0.05)).toBe(false);
    expect(FASCIA_THICKNESS + PILE_RADIUS * 2).toBeLessThan(0.5);
    expect(DECK_TOP).toBe(0.01);
  });

  it('puts a ladder on the open tips and cleats with fenders along the berths', () => {
    expect(plan.ladders.length).toBeGreaterThanOrEqual(4);
    expect(plan.cleats.length).toBeGreaterThan(10);
    expect(plan.bumpers).toHaveLength(plan.cleats.length);
  });
});
