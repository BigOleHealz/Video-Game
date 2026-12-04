import { onLandOrWall, seabedY, WATER_LEVEL } from '../water';
import type { Land } from './block';
import { sampleCoast } from './coast-polygon';
import type { RoutePoint } from './coast-route';

export interface CoastLanding {
  /** Boat centreline, from open water to the resting stop; final 40 m is checked at 12 m width. */
  approach: readonly RoutePoint[];
  /** Centre of a clear 20 m diameter turn area near the stop. */
  turn: RoutePoint;
  /** Dry sand point reached from the stop by swimming or wading. */
  exit: RoutePoint;
}

export interface LandingIssue { subject: string; actual: number; required: number }

/** Static landing preflight. Gameplay tests still drive both boat hulls through the route. */
export function coastLandingIssues(land: Land, allLands: readonly Land[], landing: CoastLanding): LandingIssue[] {
  if (!land.coast) throw new Error(`${land.name} landing needs a coast polygon`);
  if (landing.approach.length < 2) throw new Error(`${land.name} landing needs an approach route`);
  const issues: LandingIssue[] = [];
  const end = landing.approach[landing.approach.length - 1]!;
  const exitDistance = Math.hypot(end.x - landing.exit.x, end.z - landing.exit.z);
  if (exitDistance > 25) issues.push({ subject: 'stop to sand exit', actual: exitDistance, required: 25 });
  const exit = sampleCoast(land.coast, landing.exit.x, landing.exit.z);
  if (exit.edge !== 'sand' || exit.distance > 0 || exit.distance < -5)
    issues.push({ subject: 'sand exit shore', actual: exit.distance, required: 0 });
  const turnDistance = Math.hypot(end.x - landing.turn.x, end.z - landing.turn.z);
  if (turnDistance > 25) issues.push({ subject: 'turn area from stop', actual: turnDistance, required: 25 });

  let length = 0;
  let minDepth = Infinity;
  let blocked = 0;
  const wet = (x: number, z: number) => {
    if (onLandOrWall(allLands, x, z, 0)) blocked++;
    minDepth = Math.min(minDepth, WATER_LEVEL - seabedY(allLands, x, z));
  };
  for (let i = 1; i < landing.approach.length; i++) {
    const a = landing.approach[i - 1]!;
    const b = landing.approach[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const span = Math.hypot(dx, dz);
    if (span < 1e-6) throw new Error(`${land.name} landing has a zero-length approach segment`);
    length += span;
    const nx = -dz / span;
    const nz = dx / span;
    for (let j = 0; j <= Math.ceil(span / 2); j++) {
      const t = j / Math.ceil(span / 2);
      const x = a.x + dx * t;
      const z = a.z + dz * t;
      for (const offset of [-6, 0, 6]) wet(x + nx * offset, z + nz * offset);
    }
  }
  for (const radius of [0, 5, 10]) for (let i = 0; i < (radius ? 24 : 1); i++) {
    const angle = (i * Math.PI * 2) / 24;
    wet(landing.turn.x + Math.cos(angle) * radius, landing.turn.z + Math.sin(angle) * radius);
  }
  if (length < 40) issues.push({ subject: '12 m wide approach length', actual: length, required: 40 });
  if (blocked) issues.push({ subject: 'approach/turn blocked samples', actual: blocked, required: 0 });
  if (minDepth < 1.5) issues.push({ subject: 'approach/turn minimum depth', actual: minDepth, required: 1.5 });
  return issues;
}
