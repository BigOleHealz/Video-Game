/**
 * Layout types shared by the simulation and the views. Metres, +Y up, x east, z south
 * (north is -Z). Ground is flat at y = 0; sidewalk curbs are visual only until terrain arrives.
 */
export type FootprintKind = 'tower' | 'hero' | 'bank' | 'club' | 'casino' | 'garage' | 'storefront' | 'cafe' | 'apartments';

export interface Footprint {
  id: string;
  /** Centre. */
  x: number;
  z: number;
  /** Size along X and Z. */
  w: number;
  d: number;
  /** Roof height. */
  h: number;
  /** What the building is, for the kit's facade style and for gameplay (bank, garage). */
  kind: FootprintKind;
  /** Signage name for landmarks. */
  name?: string;
  /** Pre-fractured into chunks that vehicles (and later weapons) can break. */
  destructible?: boolean;
}

export interface Road {
  /** 'ns' runs along Z, 'ew' along X. */
  axis: 'ns' | 'ew';
  /** Centre line offset (x for ns, z for ew). */
  at: number;
  width: number;
  /** Where it runs along its axis (z for ns, x for ew). */
  from: number;
  to: number;
}

/** Axis-aligned playable area. An invisible wall stands at each edge. */
export interface Bounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export interface BlockLayout {
  bounds: Bounds;
  roads: Road[];
  sidewalk: number;
  buildings: Footprint[];
  spawn: Pose;
  vehicles: Pose[];
  /** Street lamps on the curbs; yaw points the arm over the road. Visual only until props get collision. */
  lamps: Pose[];
}

const LAMP_SPACING = 20;

/** Lamps along both curbs of every road, kept clear of intersections and buildings. */
export function curbLamps(roads: Road[], buildings: Footprint[]): Pose[] {
  const lamps: Pose[] = [];
  for (const road of roads) {
    const crossings = roads.filter((r) => r.axis !== road.axis).map((r) => [r.at - r.width / 2 - 2, r.at + r.width / 2 + 2] as const);
    for (const side of [-1, 1]) {
      const offset = road.at + side * (road.width / 2 + 0.6);
      for (let t = road.from + 10; t <= road.to - 6; t += LAMP_SPACING) {
        if (crossings.some(([a, b]) => t > a && t < b)) continue;
        const x = road.axis === 'ns' ? offset : t;
        const z = road.axis === 'ns' ? t : offset;
        if (buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.5 && Math.abs(z - b.z) < b.d / 2 + 0.5)) continue;
        // Yaw turns the arm (local -Z) towards the road centre.
        if (road.axis === 'ns') lamps.push({ x, z, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 });
        else lamps.push({ x, z, yaw: side > 0 ? 0 : Math.PI });
      }
    }
  }
  return lamps;
}
