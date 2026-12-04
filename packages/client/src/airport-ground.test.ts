import { describe, expect, it } from 'vitest';
import { AIRPORT_ISLAND, AIRPORT_RUNWAY } from '@game/shared';
import { airportApron, airportGrass, airportMarkings, airportPavement } from './block-view';

type Rect = [number, number, number, number];
const area = ([w, e, n, s]: Rect) => (e - w) * (s - n);
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[2], b[2]));

describe('the airport island ground', () => {
  it('is grass and apron side by side, covering the island once, so the two never flicker over one another', () => {
    const pieces = [...airportGrass(), ...airportApron()];
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) expect(overlap(pieces[i]!, pieces[j]!)).toBe(0);
    const L = AIRPORT_ISLAND;
    expect(pieces.reduce((t, r) => t + area(r), 0)).toBeCloseTo((L.east - L.west) * (L.south - L.north), 3);
  });

  it('paints the runway inside its own pavement, and keeps the runway and taxiways on the island', () => {
    const R = AIRPORT_RUNWAY;
    for (const [w, e, n, s] of airportMarkings()) {
      expect(w).toBeGreaterThanOrEqual(R.west);
      expect(e).toBeLessThanOrEqual(R.east);
      expect(n).toBeGreaterThanOrEqual(R.z - R.width / 2);
      expect(s).toBeLessThanOrEqual(R.z + R.width / 2);
    }
    for (const [w, e, n, s] of airportPavement()) {
      expect(w).toBeGreaterThanOrEqual(AIRPORT_ISLAND.west);
      expect(e).toBeLessThanOrEqual(AIRPORT_ISLAND.east);
      expect(n).toBeGreaterThanOrEqual(AIRPORT_ISLAND.north);
      expect(s).toBeLessThanOrEqual(AIRPORT_ISLAND.south);
    }
  });
});
