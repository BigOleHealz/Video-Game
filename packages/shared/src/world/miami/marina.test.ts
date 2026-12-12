import { beforeAll, describe, expect, it } from 'vitest';
import { CROSSING_BOX } from '../../physics';
import { WATER_LEVEL, coastWalls } from '../../water';
import { PALOMA, SPEEDBOAT, VehicleModel } from '../../boat';
import { insideLand } from '../block';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { miamiToLocal, miamiToWorld } from './frame';
import { MIAMI_BEACH, MIAMI_LANDS } from './lands';
import { slabDistance, MIAMI_BOAT_IDS, MIAMI_BOAT_MODELS, PIECE_BOXES, LANDING_REACH, DECK_TOP, FINGER_WIDTH, GANGWAY_TOP, MARINA_SLIPS_MAX, MOORED_HULLS, marinaLandings, marinaLayout, marinaOutline, marinaPieces, nearMarina, southPointeBoats, type MarinaBoat } from './marina';
import { MARINA_PIER_LINES } from './marina-data';

beforeAll(() => provideMiamiCoast(COAST_PIECES, COAST_LANDINGS));

/** Distance from (x, z) to the polyline. */
function lineDistance(pts: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}

/** The polyline with its first and last segments run on LANDING_REACH past its ends. */
function extended(pts: readonly (readonly [number, number])[]): [number, number][] {
  const out = pts.map((p) => [p[0], p[1]] as [number, number]);
  const push = (a: [number, number], b: [number, number]): [number, number] => {
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    return [a[0] + ((a[0] - b[0]) / d) * LANDING_REACH, a[1] + ((a[1] - b[1]) / d) * LANDING_REACH];
  };
  out[0] = push(out[0]!, out[1]!);
  out[out.length - 1] = push(out[out.length - 1]!, out[out.length - 2]!);
  return out;
}

/** A hull's footprint as a rectangle's corners (world), bow -Z turned by yaw. */
function hullCorners(b: MarinaBoat): [number, number][] {
  const h = MOORED_HULLS[b.model];
  const [l, w] = [h.halfLength * b.scale, h.halfBeam * b.scale];
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return [[-w, -l], [w, -l], [w, l], [-w, l]].map(([x, z]) => [b.x + x! * c + z! * s, b.z - x! * s + z! * c]);
}

/** Whether two convex polygons overlap (separating axes). */
function overlap(a: [number, number][], b: [number, number][]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [p, q] = [poly[i]!, poly[(i + 1) % poly.length]!];
      const [nx, nz] = [q[1] - p[1], p[0] - q[0]];
      const span = (r: [number, number][]) => r.map(([x, z]) => x * nx + z * nz);
      const [sa, sb] = [span(a), span(b)];
      if (Math.max(...sa) < Math.min(...sb) || Math.max(...sb) < Math.min(...sa)) return false;
    }
  }
  return true;
}

/** A slab's footprint corners (world). */
function slabCorners(s: { x0: number; z0: number; x1: number; z1: number; width: number }): [number, number][] {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
  const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
  const [nx, nz] = [-uz * (s.width / 2), ux * (s.width / 2)];
  return [[s.x0 + nx, s.z0 + nz], [s.x1 + nx, s.z1 + nz], [s.x1 - nx, s.z1 - nz], [s.x0 - nx, s.z0 - nz]];
}

describe('Miami Beach Marina (#1510)', () => {
  it('lays every dock deck along its OSM pier line (within 1 m) and nothing past the marina plus 40 m', () => {
    const lines = new Map(MARINA_PIER_LINES.map(([osm, pts]) => [osm, pts.map((p) => { const w = miamiToWorld(p[0], p[1]); return [w.x, w.z] as const; })]));
    const all = [...lines.values()];
    const layout = marinaLayout();
    const docks = layout.slabs.filter((s) => s.kind === 'dock');
    expect(docks.length).toBeGreaterThan(20);
    for (const s of docks) {
      for (const t of [0, 0.5, 1]) {
        const [x, z] = [s.x0 + (s.x1 - s.x0) * t, s.z0 + (s.z1 - s.z0) * t];
        // On a pier's line (or its run on to the wall where OSM stops short of it, at most LANDING_REACH).
        const near = all.filter((l) => lineDistance(l, x, z) < LANDING_REACH && lineDistance(extended(l), x, z) < 1);
        expect(near.length, `${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(0);
      }
    }
    const outline = marinaOutline();
    for (const s of layout.slabs) for (const [x, z] of [[s.x0, s.z0], [s.x1, s.z1]] as const) expect(nearMarina(x, z, outline)).toBe(true);
    for (const b of layout.boats.filter((k) => !k.id.startsWith('south-pointe'))) expect(nearMarina(b.x, b.z, outline)).toBe(true);
  });

  it('has finger slips, no more than the real 400, about three in four with a boat', () => {
    const { slips, slabs } = marinaLayout();
    expect(slips.length).toBeGreaterThan(200);
    expect(slips.length).toBeLessThanOrEqual(MARINA_SLIPS_MAX);
    const full = slips.filter((s) => s.boat).length / slips.length;
    expect(full).toBeGreaterThan(0.65);
    expect(full).toBeLessThan(0.85);
    expect(slabs.filter((s) => s.kind === 'finger').every((s) => s.width === FINGER_WIDTH)).toBe(true);
  });

  it('floats every boat at the waterline and keeps hulls off the docks, fingers, land and each other', () => {
    const { boats, slabs } = marinaLayout();
    const decks = slabs.map(slabCorners);
    const hulls = boats.map(hullCorners);
    const misses: string[] = [];
    boats.forEach((b, i) => {
      // The keel sits its draft (scaled) under the sea: the waterline on the surface.
      const waterline = b.y + MOORED_HULLS[b.model].draft * b.scale;
      if (Math.abs(waterline - WATER_LEVEL) > 0.1) misses.push(`${b.id} waterline ${waterline}`);
      const hull = hulls[i]!;
      if (hull.some(([x, z]) => MIAMI_LANDS.some((l) => insideLand(l, x, z)))) misses.push(`${b.id} on land`);
      for (let k = 0; k < decks.length; k++) if (overlap(hull, decks[k]!)) misses.push(`${b.id} on a deck`);
      for (let j = i + 1; j < boats.length; j++) if (overlap(hull, hulls[j]!)) misses.push(`${b.id} hits ${boats[j]!.id}`);
    });
    expect(misses).toEqual([]);
  });

  it('berths the two boats players can take in large slips on the basin side, clear of the docks, fingers and moored hulls', () => {
    const { berths, slips, slabs, boats } = marinaLayout();
    expect(berths.map((b) => b.id)).toEqual([...MIAMI_BOAT_IDS]);
    expect(berths.map((b) => b.model)).toEqual([...MIAMI_BOAT_MODELS]);
    const decks = slabs.map(slabCorners);
    const hulls = boats.map(hullCorners);
    const sizes: Record<number, [number, number]> = { [VehicleModel.Paloma]: [PALOMA.halfLength, PALOMA.halfWidth], [VehicleModel.Speedboat]: [SPEEDBOAT.halfLength, SPEEDBOAT.halfWidth] };
    const footprints = berths.map((b) => {
      const [hl, hb] = sizes[b.model]!;
      // Her box, a little proud (the sweep's skin), bow -Z turned by yaw.
      const [c, sn] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      const [l, w] = [hl + 0.1, hb + 0.1];
      return ([[-w, -l], [w, -l], [w, l], [-w, l]] as const).map(([x, z]): [number, number] => [b.x + x * c + z * sn, b.z - x * sn + z * c]);
    });
    berths.forEach((b, i) => {
      const slip = slips.find((s) => s.id === b.slip)!;
      expect(slip.cls).toBe('large');
      expect(slip.berth).toBe(true);
      // No instanced boat in her slip.
      expect(slip.boat).toBeNull();
      // Bow out across the slip, toward the fairway.
      expect(-Math.sin(b.yaw) * slip.nx - Math.cos(b.yaw) * slip.nz).toBeCloseTo(1, 6);
      for (const d of decks) expect(overlap(footprints[i]!, d)).toBe(false);
      for (const h of hulls) expect(overlap(footprints[i]!, h)).toBe(false);
      expect(footprints[i]!.some(([x, z]) => MIAMI_LANDS.some((l) => insideLand(l, x, z)))).toBe(false);
    });
    expect(overlap(footprints[0]!, footprints[1]!)).toBe(false);
  });

  it('hangs ladders out of the water at the docks’ open ends, the fuel head and finger tips, on a deck’s edge over open water', () => {
    const { ladders, slabs, fuel } = marinaLayout();
    expect(ladders.length).toBeGreaterThan(40);
    const decks = slabs.filter((s) => s.kind !== 'gangway');
    const dist = slabDistance;
    for (const l of ladders) {
      expect(l.top).toBe(DECK_TOP);
      expect(Math.hypot(l.nx, l.nz)).toBeCloseTo(1, 6);
      // Its foot of the deck's edge: on a deck a hand's width in, over the water a stride out (no deck, no land).
      expect(decks.some((s) => dist(s, l.x - l.nx * 0.2, l.z - l.nz * 0.2) === 0)).toBe(true);
      const [ox, oz] = [l.x + l.nx * 1.5, l.z + l.nz * 1.5];
      expect(decks.every((s) => dist(s, ox, oz) > 0.3)).toBe(true);
      expect(MIAMI_LANDS.some((k) => k.kind !== 'bridge' && insideLand(k, ox, oz))).toBe(false);
      // Ladders far enough apart that a climber is only ever on one.
      for (const o of ladders) if (o !== l) expect(Math.hypot(o.x - l.x, o.z - l.z)).toBeGreaterThan(2);
    }
    // One at the fuel dock.
    expect(ladders.some((l) => Math.hypot(l.x - fuel!.x, l.z - fuel!.z) < 2)).toBe(true);
  });

  it('is the same on every machine: laid out twice from scratch, identical', () => {
    const a = JSON.stringify(marinaLayout());
    // A second build from the same constants (a new ring array identity forces it).
    const again = JSON.stringify({ ...marinaLayout() });
    expect(again).toBe(a);
    expect(JSON.stringify(southPointeBoats())).toBe(JSON.stringify(southPointeBoats()));
  });

  it('lands docks on the bay wall with its rail opened there, and gangways that climb over the parapet', () => {
    const ring = MIAMI_BEACH.outline!;
    const landings = marinaLandings(ring);
    expect(landings.length).toBeGreaterThanOrEqual(8);
    const walls = coastWalls(MIAMI_LANDS, MIAMI_BEACH);
    for (const l of landings) expect(walls[l.edge], `edge ${l.edge}`).not.toBe(1);
    const gangways = marinaLayout().slabs.filter((s) => s.kind === 'gangway');
    expect(gangways.length).toBe(landings.length * 2);
    // The first of each pair rises from the street to over the parapet (0.55): 0.62.
    for (let i = 0; i < gangways.length; i += 2) {
      expect(gangways[i]!.top).toBe(GANGWAY_TOP);
      expect(gangways[i + 1]!.top).toBe(DECK_TOP);
    }
  });

  it('makes a ground box for every deck, finger and gangway, a vehicles-only box under each deck, and a hull per moored boat, by tile', () => {
    const pieces = marinaPieces();
    const layout = marinaLayout();
    let [ground, hulls, vehicle] = [0, 0, 0];
    for (const p of pieces) {
      expect(p.tile).toBeTypeOf('number');
      // Small enough that a fill call's budget is never overrun by much (crossings.test: 80 a call).
      expect(p.cost).toBeLessThanOrEqual(PIECE_BOXES);
      for (const b of [p.boxes, p.vehicleBoxes]) {
        for (let k = 0; b && k < b.length; k += CROSSING_BOX) {
          const [qx, qy, qz, qw] = [b[k + 6]!, b[k + 7]!, b[k + 8]!, b[k + 9]!];
          expect(Math.hypot(qx, qy, qz, qw)).toBeCloseTo(1, 4);
        }
      }
      for (let k = 0; p.boxes && k < p.boxes.length; k += CROSSING_BOX) {
        if (p.boxes[k + 10] === 1) ground++;
        else {
          hulls++;
          // A hull: keel under the water, gunwale over it.
          expect(p.boxes[k + 1]! - p.boxes[k + 4]!).toBeLessThan(WATER_LEVEL);
          expect(p.boxes[k + 1]! + p.boxes[k + 4]!).toBeGreaterThan(WATER_LEVEL);
        }
      }
      for (let k = 0; p.vehicleBoxes && k < p.vehicleBoxes.length; k += CROSSING_BOX) {
        vehicle++;
        // From under a keel up to the deck's bottom: under the deck, never over it.
        expect(p.vehicleBoxes[k + 1]! - p.vehicleBoxes[k + 4]!).toBeLessThan(WATER_LEVEL - 1);
        expect(p.vehicleBoxes[k + 1]! + p.vehicleBoxes[k + 4]!).toBeCloseTo(DECK_TOP - 0.4, 4);
      }
    }
    expect(ground).toBe(layout.slabs.length);
    expect(vehicle).toBe(layout.slabs.filter((s) => s.kind !== 'gangway').length);
    expect(hulls).toBe(layout.boats.length);
  });

  it('anchors boats off South Pointe Park, in the water south of it', () => {
    const boats = southPointeBoats();
    expect(boats.length).toBeGreaterThanOrEqual(6);
    for (const b of boats) {
      expect(MIAMI_LANDS.some((l) => insideLand(l, b.x, b.z))).toBe(false);
      // Within the park's x and south of Ocean Drive and 5th (Government Cut side).
      expect(miamiToLocal(b.x, b.z).z).toBeGreaterThan(850);
    }
  });

});
