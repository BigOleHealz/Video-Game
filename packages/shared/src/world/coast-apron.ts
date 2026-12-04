import { sampleCoast, type CoastPolygon, type CoastVertex } from './coast-polygon';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** The dry coast is y=0. Return the local seabed outside it, or undefined on dry land. */
export function coastApronY(
  coast: CoastPolygon, x: number, z: number, waterLevel: number, ordinaryBedY: number, reach = 45,
): number | undefined {
  const sample = sampleCoast(coast, x, z);
  return coastApronAtDistance(sample.edge, sample.distance, waterLevel, ordinaryBedY, reach);
}

/** Profile from an already sampled coast point, avoiding another polygon scan when baking a local field. */
export function coastApronAtDistance(
  edge: CoastVertex['edge'], distance: number, waterLevel: number, ordinaryBedY: number, reach = 45,
): number | undefined {
  if (!(reach > 12 && reach <= 45)) throw new Error('coast apron reach must be above 12 m and at most 45 m');
  if (distance < 0) return undefined;
  const d = distance;
  if (d >= reach) return ordinaryBedY;
  const section = shoreSection(edge, waterLevel);
  if (d <= section.waterline) return lerp(0, section.atWaterline, d / section.waterline);
  if (d <= 12) return lerp(section.atWaterline, section.atTwelve, (d - section.waterline) / (12 - section.waterline));
  return lerp(section.atTwelve, ordinaryBedY, smooth((d - 12) / (reach - 12)));
}

interface ShoreSection { waterline: number; atWaterline: number; atTwelve: number }

function shoreSection(edge: CoastVertex['edge'], waterLevel: number): ShoreSection {
  switch (edge) {
    case 'sand': return { waterline: 5, atWaterline: waterLevel, atTwelve: waterLevel - 2.1 };
    case 'limestone': return { waterline: 2, atWaterline: waterLevel - 1.5, atTwelve: waterLevel - 2.7 };
    case 'mangrove': return { waterline: 3, atWaterline: waterLevel, atTwelve: waterLevel - 1.62 };
  }
}
