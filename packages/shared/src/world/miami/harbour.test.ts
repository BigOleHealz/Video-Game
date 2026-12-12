import { beforeAll, describe, expect, it } from 'vitest';
import { WATER_LEVEL, coastWalls } from '../../water';
import { insideLand, polygonInside } from '../block';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { miamiToWorld } from './frame';
import { harbourLayout, hullCorners, miamiMoorings, mooringPieces, quadsOverlap, RIVER_LANE, deckLandings, deckTriangles } from './harbour';
import { BRICKELL, DOWNTOWN_MIAMI, MIAMI_LANDS } from './lands';
import { DECK_TOP, GANGWAY_TOP, MOORED_HULLS, marinaLayout, type MarinaSlab } from './marina';
import { MIAMARINA_OUTLINE, MIAMARINA_PIERS, RIVER_BOX, RIVER_PIERS } from './marina-data';

beforeAll(() => provideMiamiCoast(COAST_PIECES, COAST_LANDINGS));

const world = (p: readonly [number, number]): [number, number] => {
  const w = miamiToWorld(p[0], p[1]);
  return [w.x, w.z];
};
const onLand = (x: number, z: number): boolean => MIAMI_LANDS.some((l) => insideLand(l, x, z));
const isRiver = (id: string): boolean => id.startsWith('river:') || id.startsWith('freighter:') || RIVER_PIERS.some(([osm]) => id.startsWith(`${osm}:`));

/** Distance from (x, z) to a closed ring's edges. */
function ringDistance(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}

function slabCorners(s: MarinaSlab): [number, number][] {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
  const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
  const [nx, nz] = [-uz * (s.width / 2), ux * (s.width / 2)];
  return [[s.x0 + nx, s.z0 + nz], [s.x1 + nx, s.z1 + nz], [s.x1 - nx, s.z1 - nz], [s.x0 - nx, s.z0 - nz]];
}

describe('Miamarina and the Miami River (#1511)', () => {
  it('draws every deck as its OSM pier polygon, exactly', () => {
    const { decks } = harbourLayout();
    const osm = [...MIAMARINA_PIERS.filter((p) => p[1] === 'deck').map((p) => [p[0], p[2]] as const), ...RIVER_PIERS];
    expect(decks.map((d) => d.id)).toEqual(osm.map(([id]) => id));
    decks.forEach((d, i) => expect(d.ring).toEqual(osm[i]![1].map(world)));
    // Miamarina's four piers are big polygons with their fingers drawn in.
    expect(decks.filter((d) => d.ring.length >= 30).length).toBe(4);
  });

  it('moors Miamarina\'s boats within its polygon plus 40 m, and the river\'s inside its stretch', () => {
    const { boats } = harbourLayout();
    const marina = MIAMARINA_OUTLINE.map(world);
    const bayside = boats.filter((b) => !isRiver(b.id));
    const river = boats.filter((b) => isRiver(b.id));
    expect(bayside.length).toBeGreaterThan(50);
    expect(river.length).toBeGreaterThan(60);
    for (const b of bayside) expect(polygonInside(marina, b.x, b.z) || ringDistance(marina, b.x, b.z) <= 40, b.id).toBe(true);
    const [w, n] = world([RIVER_BOX.west, RIVER_BOX.north]);
    const [e, s] = world([RIVER_BOX.east, RIVER_BOX.south]);
    // River pier boats may lie just past the box's east edge (the pier by the Brickell Avenue bridge).
    for (const b of river) expect(b.x > w - 1 && b.x < e + 60 && b.z > n - 1 && b.z < s + 1, `${b.id} ${b.x - w} ${b.z - n}`).toBe(true);
  });

  it('floats every boat at the waterline, off land, decks, slabs and other hulls', () => {
    const { boats, decks, slabs } = miamiMoorings();
    const harbour = new Set(harbourLayout().boats.map((b) => b.id));
    const slabQuads = slabs.filter((s) => Math.hypot(s.x1 - s.x0, s.z1 - s.z0) > 0.05).map(slabCorners);
    const hulls = boats.map((b) => hullCorners(b));
    const misses: string[] = [];
    boats.forEach((b, i) => {
      if (!harbour.has(b.id)) return;
      const waterline = b.y + MOORED_HULLS[b.model].draft * b.scale;
      if (Math.abs(waterline - WATER_LEVEL) > 0.1) misses.push(`${b.id} waterline ${waterline}`);
      const hull = hulls[i]!;
      if (hull.some(([x, z]) => onLand(x, z))) misses.push(`${b.id} on land`);
      for (const d of decks) {
        if (hull.some(([x, z]) => polygonInside(d.ring, x, z)) || d.ring.some(([x, z]) => polygonInside(hull, x, z))) misses.push(`${b.id} on deck ${d.id}`);
      }
      for (const q of slabQuads) if (quadsOverlap(hull, q)) misses.push(`${b.id} on a slab`);
      for (let j = i + 1; j < boats.length; j++) if (quadsOverlap(hull, hulls[j]!)) misses.push(`${b.id} hits ${boats[j]!.id}`);
    });
    expect(misses).toEqual([]);
  });

  it(`keeps the river's ${RIVER_LANE} m lane clear past every river boat's outer side`, () => {
    const misses: string[] = [];
    for (const b of harbourLayout().boats.filter((k) => isRiver(k.id))) {
      const beam = MOORED_HULLS[b.model].halfBeam * b.scale;
      // The beam's direction (bow along -Z turned by yaw): one side is the quay, the other the open river.
      const [bx, bz] = [Math.cos(b.yaw), -Math.sin(b.yaw)];
      const clear = [1, -1].some((side) => {
        for (let t = 1; t <= RIVER_LANE; t += 2) if (onLand(b.x + bx * side * (beam + t), b.z + bz * side * (beam + t))) return false;
        return true;
      });
      if (!clear) misses.push(b.id);
    }
    expect(misses).toEqual([]);
  });

  it('is the same on every machine', () => {
    expect(JSON.stringify({ ...harbourLayout() })).toBe(JSON.stringify(harbourLayout()));
  });

  it('opens the wall rail where a deck lands, with a gangway pair over the parapet', () => {
    const { landings, slabs } = harbourLayout();
    expect(landings.length).toBeGreaterThanOrEqual(5);
    for (const land of [DOWNTOWN_MIAMI, BRICKELL]) {
      const walls = coastWalls(MIAMI_LANDS, land);
      const decks = [...MIAMARINA_PIERS.filter((p) => p[1] === 'deck').map((p) => [p[0], p[2]] as const), ...RIVER_PIERS];
      for (const l of deckLandings(land.outline!, decks)) expect(walls[l.edge], `${land.name} edge ${l.edge}`).not.toBe(1);
    }
    const gangways = slabs.filter((s) => s.kind === 'gangway');
    expect(gangways.length).toBe(landings.length * 2);
    for (let i = 0; i < gangways.length; i += 2) {
      expect(gangways[i]!.top).toBe(GANGWAY_TOP);
      expect(gangways[i + 1]!.top).toBe(DECK_TOP);
    }
  });

  it('gives each deck over the water a flat ground mesh at deck height, and keeps Miami Beach Marina\'s boxes', () => {
    const pieces = mooringPieces();
    const grounds = pieces.filter((p) => p.ground);
    const wet = harbourLayout().decks.filter((d) => deckTriangles(d.ring).length > 0);
    expect(grounds.length).toBe(wet.length);
    for (const p of grounds) {
      const v = p.ground!.vertices;
      for (let i = 1; i < v.length; i += 3) expect(v[i]).toBe(Math.fround(DECK_TOP));
      expect(p.tile).toBeTypeOf('number');
      expect(p.ground!.indices.length % 3).toBe(0);
    }
    const boxes = pieces.filter((p) => p.boxes).reduce((t, p) => t + p.cost, 0);
    expect(boxes).toBe(miamiMoorings().slabs.filter((s) => Math.hypot(s.x1 - s.x0, s.z1 - s.z0) >= 0.05).length);
    expect(marinaLayout().decks).toEqual([]);
  });
});
