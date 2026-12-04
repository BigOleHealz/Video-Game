import { sampleCoast, type CoastPolygon } from './coast-polygon';

export interface RoutePoint { x: number; z: number }

export interface CoastRouteStats {
  length: number;
  /** Minimum radius of dry ground around the sampled route; negative means it leaves the island. */
  minInland: number;
  maxGrade: number;
  minHeight: number;
  maxHeight: number;
}

/** Sample a walking route against the same coast and height used by its visual and physical ground. */
export function coastRouteStats(
  coast: CoastPolygon, heightAt: (x: number, z: number) => number,
  route: readonly RoutePoint[], step = 1,
): CoastRouteStats {
  if (route.length < 2) throw new Error('coast route needs at least two points');
  if (!(step > 0) || !Number.isFinite(step)) throw new Error('coast route step must be finite and positive');
  let length = 0;
  let minInland = Infinity;
  let maxGrade = 0;
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  let previous: { x: number; z: number; y: number } | undefined;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const segment = Math.hypot(b.x - a.x, b.z - a.z);
    if (segment < 1e-6) throw new Error(`coast route segment ${i} has no length`);
    length += segment;
    const samples = Math.ceil(segment / step);
    for (let j = i === 0 ? 0 : 1; j <= samples; j++) {
      const t = j / samples;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const y = heightAt(x, z);
      if (!Number.isFinite(y)) throw new Error(`non-finite route height at ${x},${z}`);
      minInland = Math.min(minInland, -sampleCoast(coast, x, z).distance);
      minHeight = Math.min(minHeight, y);
      maxHeight = Math.max(maxHeight, y);
      if (previous) maxGrade = Math.max(maxGrade, Math.abs(y - previous.y) / Math.hypot(x - previous.x, z - previous.z));
      previous = { x, z, y };
    }
  }
  return { length, minInland, maxGrade, minHeight, maxHeight };
}
