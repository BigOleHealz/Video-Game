import type { Bounds, Land } from './block';
import { coastBounds, coastGap, coastGapToBounds, coastProblems } from './coast-polygon';

export interface IslandClearanceInput {
  land: Land;
  /** Maximum underwater shoal reach, measured out from the dry coast. */
  apronReach: number;
}

export interface CoastReservation {
  name: string;
  /** Physical footprint or protected corridor, including any approach reserve. */
  bounds: Bounds;
  /** Clear water required between the apron rim and this footprint. */
  gapFromApron: number;
}

export interface ClearanceIssue {
  subject: string;
  actual: number;
  required: number;
}

/** Exact polygon gaps, with the underwater aprons included in every required clearance. */
export function coastClearanceIssues(
  islands: readonly IslandClearanceInput[], shelf: Bounds,
  reservations: readonly CoastReservation[], minWaterBetweenAprons = 120,
): ClearanceIssue[] {
  const issues: ClearanceIssue[] = [];
  for (const { land, apronReach } of islands) {
    if (!land.coast) throw new Error(`${land.name} needs a coast polygon`);
    const problems = coastProblems(land.coast);
    if (problems.length) throw new Error(`${land.name}: ${problems.join('; ')}`);
    if (!(apronReach > 12 && apronReach <= 45)) throw new Error(`${land.name} apron reach must be above 12 m and at most 45 m`);
    if (!land.terrainHeight) throw new Error(`${land.name} needs a shared terrain height query`);
    const b = coastBounds(land.coast);
    const envelopeGaps = [b.west - land.west, land.east - b.east, b.north - land.north, land.south - b.south];
    if (Math.min(...envelopeGaps) < 0) issues.push({ subject: `${land.name} broad-phase bounds`, actual: Math.min(...envelopeGaps), required: 0 });
    const shelfMargins = [b.west - shelf.west, shelf.east - b.east, b.north - shelf.north, shelf.south - b.south];
    if (Math.min(...shelfMargins) < apronReach) issues.push({ subject: `${land.name} shelf`, actual: Math.min(...shelfMargins), required: apronReach });
    for (const obstacle of reservations) {
      const d = coastGapToBounds(land.coast, obstacle.bounds);
      const required = apronReach + obstacle.gapFromApron;
      if (d < required) issues.push({ subject: `${land.name} to ${obstacle.name}`, actual: d, required });
    }
  }
  for (let i = 0; i < islands.length; i++) for (let j = i + 1; j < islands.length; j++) {
    const a = islands[i]!;
    const b = islands[j]!;
    const d = coastGap(a.land.coast!, b.land.coast!);
    const required = a.apronReach + b.apronReach + minWaterBetweenAprons;
    if (d < required) issues.push({ subject: `${a.land.name} to ${b.land.name}`, actual: d, required });
  }
  return issues;
}
