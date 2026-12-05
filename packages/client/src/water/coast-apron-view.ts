import { coastApronAtDistance, coastApronForLand, coastBounds, deepSeabedY, sampleCoast, type CoastPolygon, type Land } from '@game/shared';

/** Local apron triangles sampled from the same seabed profile used by gameplay and boat draft. */
export function coastApronGeometryData(coast: CoastPolygon, waterLevel: number, step = 4, land?: Land): { positions: number[]; indices: number[] } {
  if (!(step > 0 && step <= 4)) throw new Error('coast apron mesh step must be between 0 and 4 m');
  const b = coastBounds(coast);
  const margin = 45 + step;
  const x0 = b.west - margin;
  const z0 = b.north - margin;
  const nx = Math.ceil((b.east - b.west + margin * 2) / step);
  const nz = Math.ceil((b.south - b.north + margin * 2) / step);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * step;
    const z = z0 + j * step;
    const s = sampleCoast(coast, x, z);
    const y = land && s.distance >= 0 ? coastApronForLand(land, x, z, waterLevel, deepSeabedY(x, z)) :
      coastApronAtDistance(s.edge, Math.max(0, s.distance), waterLevel, deepSeabedY(x, z));
    positions.push(x, (y ?? deepSeabedY(x, z)) - 0.005, z);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = x0 + (i + 0.5) * step;
    const cz = z0 + (j + 0.5) * step;
    const distance = sampleCoast(coast, cx, cz).distance;
    if (distance < -step || distance > 45) continue;
    const a = j * (nx + 1) + i;
    const b = a + 1;
    const c = a + nx + 1;
    const d = c + 1;
    indices.push(a, c, b, b, c, d);
  }
  return { positions, indices };
}
