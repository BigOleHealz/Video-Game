import { coastApronAtDistance, coastApronForLand, coastBounds, sampleCoast, type CoastPolygon, type Land } from '@game/shared';

/** RGBA: shore distance, bottom depth, shore substrate, windward exposure. Generated on island approach. */
export interface LocalCoastField {
  x0: number;
  z0: number;
  size: number;
  res: number;
  range: number;
  data: Uint8Array;
}

export const SHORE_SUBSTRATE = { sand: 0, limestone: 128, mangrove: 255 } as const;

/** A local field resolves irregular coves that the whole-world 512² shore texture cannot. */
export function bakeLocalCoastField(
  coast: CoastPolygon, res: number, range: number, waterLevel: number, ordinaryBedY: number,
  wind: { x: number; z: number }, land?: Land,
): LocalCoastField {
  if (!Number.isInteger(res) || res < 16) throw new Error('local shore resolution must be an integer at least 16');
  if (!(range > 0)) throw new Error('local shore range must be positive');
  const b = coastBounds(coast);
  const margin = range * 1.25;
  const size = Math.max(b.east - b.west, b.south - b.north) + margin * 2;
  const x0 = (b.west + b.east - size) / 2;
  const z0 = (b.north + b.south - size) / 2;
  const data = new Uint8Array(res * res * 4);
  const windLength = Math.hypot(wind.x, wind.z) || 1;
  for (let j = 0; j < res; j++) {
    const z = z0 + ((j + 0.5) / res) * size;
    for (let i = 0; i < res; i++) {
      const x = x0 + ((i + 0.5) / res) * size;
      const shore = sampleCoast(coast, x, z);
      const y = land ? coastApronForLand(land, x, z, waterLevel, ordinaryBedY) : coastApronAtDistance(shore.edge, shore.distance, waterLevel, ordinaryBedY);
      const depth = Math.max(0, Math.min(15, waterLevel - (y ?? waterLevel)));
      const exposure = Math.max(0, (shore.nx * wind.x + shore.nz * wind.z) / windLength);
      const k = (j * res + i) * 4;
      data[k] = Math.round((Math.min(range, Math.max(0, shore.distance)) / range) * 255);
      data[k + 1] = Math.round((depth / 15) * 255);
      data[k + 2] = SHORE_SUBSTRATE[shore.edge];
      data[k + 3] = Math.round(exposure * 255);
    }
  }
  return { x0, z0, size, res, range, data };
}

/** Nearest texel readback for coast/foam alignment checks; shader filtering can refine this further. */
export function localCoastDistance(field: LocalCoastField, x: number, z: number): number {
  const i = Math.floor(((x - field.x0) / field.size) * field.res);
  const j = Math.floor(((z - field.z0) / field.size) * field.res);
  if (i < 0 || j < 0 || i >= field.res || j >= field.res) return field.range;
  return (field.data[(j * field.res + i) * 4]! / 255) * field.range;
}
