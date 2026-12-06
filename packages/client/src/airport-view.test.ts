import { describe, expect, it } from 'vitest';
import { AIRPORT_ISLAND, AIRPORT_SPUR_X, CITY } from '@game/shared';
import { AIRPORT_MODEL_RANGE, airportDistance, nearAirport } from './airport-view';
import { PROFILES } from './quality';

describe('the airport view', () => {
  it("doesn't download the parked aircraft from the mainland spawn (the Medium first-download budget), but does at the drawbridge", () => {
    const { x, z } = CITY.spawn;
    expect(airportDistance(x, z)).toBeGreaterThan(AIRPORT_MODEL_RANGE + 30);
    expect(nearAirport(x, z)).toBe(false);
    // On the landing at the drawbridge's north end, arriving off the highway.
    expect(nearAirport(AIRPORT_SPUR_X, AIRPORT_ISLAND.north - 100)).toBe(true);
  });

  it('draws the far airport from the spawn on Low (past its detail range)', () => {
    const { x, z } = CITY.spawn;
    expect(airportDistance(x, z)).toBeGreaterThan(PROFILES.low.baseDetailRange);
    expect(airportDistance((AIRPORT_ISLAND.west + AIRPORT_ISLAND.east) / 2, 300)).toBe(0);
  });
});
