import type { DryCache, Land } from './block';
import { coastBounds, coastProblems, sampleCoast, type CoastPolygon } from './coast-polygon';
import { coastRouteStats, type RoutePoint } from './coast-route';
import type { CoastLanding } from './coast-landing';

export interface StaticTriangleMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

export interface IslandPoi extends RoutePoint {
  id: string;
  label: string;
  kind: 'landing' | 'viewpoint' | 'cave-dry' | 'cave-sea' | 'overlook' | 'snorkel';
}

/** Island modules author this in their own local metres. Placement waits for committed bridge geometry. */
export interface TropicalIslandPlan {
  land: Land;
  apronReach: number;
  landing: CoastLanding;
  walkRoute: readonly RoutePoint[];
  pois: readonly IslandPoi[];
  cache?: DryCache;
}

const movePoint = <T extends RoutePoint>(p: T, dx: number, dz: number): T => ({ ...p, x: p.x + dx, z: p.z + dz });
const moveCoast = (coast: CoastPolygon, dx: number, dz: number): CoastPolygon => ({
  vertices: coast.vertices.map((v) => ({ ...v, x: v.x + dx, z: v.z + dz })),
});
const moveMesh = (mesh: StaticTriangleMesh, dx: number, dz: number): StaticTriangleMesh => {
  const positions = mesh.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i]! += dx;
    positions[i + 2]! += dz;
  }
  return { positions, indices: mesh.indices.slice() };
};

/** Applies one world offset to coast, cave cutouts, collision, landing, route, POIs and terrain query. */
export function placeTropicalIsland(local: TropicalIslandPlan, dx: number, dz: number): TropicalIslandPlan {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) throw new Error('island placement needs finite coordinates');
  const land = local.land;
  const height = land.terrainHeight;
  return {
    ...local,
    land: {
      ...land,
      west: land.west + dx, east: land.east + dx, north: land.north + dz, south: land.south + dz,
      ...(land.coast ? { coast: moveCoast(land.coast, dx, dz) } : {}),
      ...(land.terrainCutouts ? { terrainCutouts: land.terrainCutouts.map((c) => moveCoast(c, dx, dz)) } : {}),
      ...(land.interiorCollision ? { interiorCollision: land.interiorCollision.map((m) => moveMesh(m, dx, dz)) } : {}),
      ...(height ? { terrainHeight: (x: number, z: number) => height(x - dx, z - dz) } : {}),
    },
    landing: {
      approach: local.landing.approach.map((p) => movePoint(p, dx, dz)),
      turn: movePoint(local.landing.turn, dx, dz),
      exit: movePoint(local.landing.exit, dx, dz),
    },
    walkRoute: local.walkRoute.map((p) => movePoint(p, dx, dz)),
    pois: local.pois.map((p) => movePoint(p, dx, dz)),
    ...(local.cache ? { cache: { ...local.cache, x: local.cache.x + dx, z: local.cache.z + dz } } : {}),
  };
}

/** Geometry and route checks that do not depend on final world placement. */
export function localIslandProblems(plan: TropicalIslandPlan): string[] {
  const { land, apronReach } = plan;
  if (!land.coast || !land.terrainHeight) return [`${land.name} needs coast and terrain height`];
  const problems = coastProblems(land.coast);
  if (problems.length) return problems;
  const b = coastBounds(land.coast);
  if (b.west < land.west || b.east > land.east || b.north < land.north || b.south > land.south)
    problems.push('land bounds must contain the coast');
  if (!(apronReach > 12 && apronReach <= 45)) problems.push('apron reach must be above 12 m and at most 45 m');
  for (const v of land.coast.vertices) if (Math.abs(land.terrainHeight(v.x, v.z)) > 0.05) {
    problems.push('terrain height must reach sea level at the coast');
    break;
  }
  const route = coastRouteStats(land.coast, land.terrainHeight, plan.walkRoute);
  let crossesCutout = false;
  routeCheck: for (let i = 1; i < plan.walkRoute.length; i++) {
    const a = plan.walkRoute[i - 1]!;
    const b = plan.walkRoute[i]!;
    const samples = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    for (let j = 0; j <= samples; j++) {
      const t = j / samples;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (land.terrainCutouts?.some((cutout) => sampleCoast(cutout, x, z).distance <= 0)) {
        crossesCutout = true;
        break routeCheck;
      }
    }
  }
  if (crossesCutout) problems.push('surface walking route crosses a cave cutout');
  if (route.minInland < 1.1) problems.push(`walking route leaves its safe dry inset: ${route.minInland.toFixed(2)} m`);
  if (route.maxGrade > 0.2) problems.push(`walking route exceeds 1:5 grade: ${route.maxGrade.toFixed(3)}`);
  if (route.minHeight < -0.05 || route.maxHeight > 4.05) problems.push('walking route leaves the 0..4 m island height band');
  return problems;
}
