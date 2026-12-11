import { CASINO_GARDEN } from '../casino/geometry';
import { TERRACE_PALMS } from '../casino/terrace';
import { PALMA_QUAY } from './resort';
import { bridgesOf, overBridge } from '../bridge';
import { createRng } from '../rng';
import { onLand, type BlockLayout, type Road } from './block';
import { CAYO_PILAR_ROADS } from './cayo-pilar';
import { PILAR_RAMP_ROADS } from './airport-interchange';

/** Cayo Pilar's streets, its ramp streets among them: they came last, so they space only the palms they actually cross. */
const PILAR_ROADS: ReadonlySet<Road> = new Set([...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS]);
import { HARBOR_BEACH, LANTERN_POINT } from './city';
import { parkPalmPoses } from './lantern-park';
import { MARE_PALMS } from '../estates/palazzo-mare';
import { groundPalmPoses } from './ground-zones';
import { onBase } from './military';
import { highwayMouth } from './isla-highway';
import { hasTunnel, nearTunnelTaper } from './mudshark-tunnel';
import { CASA_PALMS } from '../estates/casa-luma';

/**
 * The street's fixed furniture that the client draws and cars meet: the traffic signals at every junction and the
 * palms (along the curbs, on Harbor Key's beach, in the lawns and along the seawalls, and in the casino garden).
 * Shared so the server's colliders and the client's drawing come from one list.
 */

/** Where a tree or signal stands and which way it's turned. */
export interface StandPose {
  x: number;
  z: number;
  yaw: number;
}

/** True when a point is inside (or within `margin` of) any building footprint. */
function inBuilding(layout: BlockLayout, x: number, z: number, margin: number): boolean {
  return layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin);
}

export interface SignalPose extends StandPose {
  /** 0 controls traffic on north-south roads, 1 on east-west roads. */
  group: 0 | 1;
}

/**
 * A mast-arm signal on each corner of every intersection, arm over the road. Corners (+x,+z)
 * and (-x,-z) reach over the east-west road and face its traffic; the other two over the
 * north-south road. Derived from the roads, so any layout gets them.
 */
export function signalPoses(layout: BlockLayout): SignalPose[] {
  const out: SignalPose[] = [];
  const ns = layout.roads.filter((r) => r.axis === 'ns');
  const ew = layout.roads.filter((r) => r.axis === 'ew');
  const mouths = (layout.highways ?? []).map(highwayMouth);
  for (const a of ns) {
    for (const b of ew) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = a.at + sx * (a.width / 2 + 0.7);
          // Only where both roads actually reach the crossing.
          if (b.at < a.from || b.at > a.to || a.at < b.from || a.at > b.to) continue;
          // A highway that starts at this junction, on the street's line where the street ends (avenue 32 and the Isla
          // Larga highway's mouth): the junction's east arm, as wide as the highway.
          const mouth = mouths.find((m) => m.at === b.at && m.from <= a.at + a.width / 2 && m.to > a.at + a.width / 2 + 0.01);
          const half = sx > 0 && mouth ? mouth.width / 2 : b.width / 2;
          const z = b.at + sz * (half + 0.7);
          if (!onLand(layout, x, z) || inBuilding(layout, x, z, 0.3)) continue;
          // Which arms the junction has: a road that ends at the other's far kerb has none past it (a T or a corner).
          const arms = { n: a.from < b.at - half - 0.01, s: a.to > b.at + half + 0.01, w: b.from < a.at - a.width / 2 - 0.01, e: b.to > a.at + a.width / 2 + 0.01 || !!mouth };
          // A bend (two arms) needs no signals.
          if (+arms.n + +arms.s + +arms.w + +arms.e < 3) continue;
          const overEw = sx === sz;
          // The mast's arm reaches over the road on this corner's side; not where that road doesn't carry on.
          if (overEw ? !(sx < 0 ? arms.w : arms.e) : !(sz < 0 ? arms.n : arms.s)) continue;
          // Arm direction (local +x): towards the road it spans.
          const dx = overEw ? 0 : -sx;
          const dz = overEw ? -sz : 0;
          out.push({ x, z, yaw: Math.atan2(-dz, dx), group: overEw ? 1 : 0 });
        }
      }
    }
  }
  return out;
}

/** Palms along the curbs, halfway between street lamps, clear of intersections, signals and buildings. */
export function palmPoses(layout: BlockLayout, spacing = 20): (StandPose & { scale: number })[] {
  const out: (StandPose & { scale: number })[] = [];
  const rng = createRng(0x9a1e);
  const bridges = bridgesOf(layout.lands);
  const tunnel = hasTunnel(layout.lands);
  for (const road of layout.roads) {
    // Every road across this one's line counts, wherever it runs (the city's palms were spaced so, and moving them would
    // move every knockable prop's id), except Cayo Pilar's: one of those counts only where it reaches this road, so a
    // street out on the island takes no palm off the mainland's avenues.
    const crossings = layout.roads
      .filter((r) => r.axis !== road.axis && (!PILAR_ROADS.has(r) || (road.at >= r.from - 5 && road.at <= r.to + 5)))
      .map((r) => [r.at - r.width / 2 - 5, r.at + r.width / 2 + 5] as const);
    for (const side of [-1, 1]) {
      const offset = road.at + side * (road.width / 2 + 1.6);
      for (let t = road.from + 20; t <= road.to - 10; t += spacing) {
        if (crossings.some(([a, b]) => t > a && t < b)) continue;
        const x = road.axis === 'ns' ? offset : t;
        const z = road.axis === 'ns' ? t : offset;
        if (inBuilding(layout, x, z, 1.2)) continue;
        const yaw = rng.next() * Math.PI * 2;
        const scale = 1.1 + rng.next() * 0.45;
        // No palms on a bridge's deck (drawn after the dice, so every other palm keeps its looks).
        // Nor on the military island, which base-view.ts dresses.
        // Nor where the Mudshark Tunnel's bores taper into the airport's kerb road (cars come out of it there).
        if (bridges.some((b) => overBridge(b, x, z)) || onBase(x, z) || (tunnel && nearTunnelTaper(x, z))) continue;
        out.push({ x, z, yaw, scale });
      }
    }
  }
  // The casino gardens' palms, along both long edges of the block (fixed poses: they don't disturb the dice above).
  for (let i = 0; i < GARDEN_PALM_X.length; i++) {
    for (const z of [CASINO_GARDEN.north + 0.7, CASINO_GARDEN.south - 0.7]) out.push({ x: GARDEN_PALM_X[i]!, z, yaw: (i * 1.7 + z) % (Math.PI * 2), scale: 1.05 + (i % 3) * 0.1 });
  }
  // The resort terrace's palms, each in its marble planter (client casino-terrace.ts).
  if (layout.lands.some((l) => l.name === PALMA_QUAY.name)) TERRACE_PALMS.forEach((p, i) => out.push({ x: p.x, z: p.z, yaw: (i * 2.3) % (Math.PI * 2), scale: 1.1 + (i % 4) * 0.08 }));
  return out;
}

const GARDEN_PALM_X = [-71, -61, -51] as const;

/**
 * Palms on Harbor Key's beach, in loose groups: along the inland side of the sunbed rows, at the north end
 * behind the basketball court and round the skate park's seaward side. Clear of the courts, the club deck and the rows.
 */
const BEACH_PALMS: readonly [x: number, z: number][] = [
  [64.6, -268.5], [66.1, -263.2], [63.9, -247.4], [65.4, -244.8], [64.4, -215.6], [63.6, -190.4], [66.0, -185.1],
  [63.9, -170.2], [65.7, -164.6], [44.2, -275.4], [51.3, -276.6], [57.8, -171.0], [60.4, -158.8],
];

export function beachPalmPoses(layout: BlockLayout): (StandPose & { scale: number })[] {
  if (!layout.lands.some((l) => l.name === HARBOR_BEACH.name)) return [];
  const rng = createRng(0xb7a1);
  return BEACH_PALMS.map(([x, z]) => ({ x, z, yaw: rng.next() * Math.PI * 2, scale: 1.2 + rng.next() * 0.5 }));
}

/** Palazzo Mare's royal palms, where the layout has the house. */
export function palazzoPalmPoses(layout: BlockLayout): (StandPose & { scale: number })[] {
  if (!layout.buildings.some((b) => b.id === 'estate-palazzo-mare')) return [];
  return MARE_PALMS.map(([x, z, scale], i) => ({ x, z, yaw: (i * 2.39996) % (Math.PI * 2), scale }));
}

/** Every palm on the layout, in a fixed order (the prop ids follow it): curbs, the beach, the lawns and seawalls, Lantern Park, then Palazzo Mare and Casa Luma. */
export function palmTrees(layout: BlockLayout): (StandPose & { scale: number })[] {
  const park = layout.lands.some((l) => l.name === LANTERN_POINT.name) ? parkPalmPoses() : [];
  return [...palmPoses(layout), ...beachPalmPoses(layout), ...groundPalmPoses(layout), ...park, ...palazzoPalmPoses(layout), ...casaPalmPoses(layout)];
}

/** Casa Luma's palms round its lawns and pool terrace, where the layout has the house. */
export function casaPalmPoses(layout: BlockLayout): (StandPose & { scale: number })[] {
  if (!layout.buildings.some((b) => b.id === 'estate-casa-luma')) return [];
  return CASA_PALMS.map((p, i) => ({ x: p.x, z: p.z, yaw: (i * 2.3) % (Math.PI * 2), scale: 1.1 + (i % 4) * 0.08 }));
}
