import { describe, expect, it } from 'vitest';
import { facadeLayout, heroColliderMesh, HERO_POOL_STEP, heroColliders, insideRing, layoutRing, placeFacade, placeFootprint, recordRoofM, type FacadeRecord, type HeroSolidKind } from '@game/shared/miami-heroes';
import { buildDeco, type DecoSlot } from './deco-kit';
import { loadFacadeRecords, loadHeroFootprints, type HeroFootprint } from './deco-heroes-view';

/**
 * The hero hotels' colliders against what the Deco kit draws (issue #1573, acceptance 3): vertical rays on a 0.5 m grid
 * over each hero's footprint, its site and a margin round them, through the drawn geometry and through the collider
 * mesh, must find the same height within 0.3 m. Inside the footprint the rays come from the sky (roofs, parapets,
 * blocks, towers, crowns, bulkheads); outside it from 2 m up, under the overhead things the colliders leave out
 * (canopies, awnings, eyebrows, signs: a player can't reach them), down to the ground: porches, steps, decks, pools,
 * bars, walls, bays and pylons standing on the sidewalk.
 *
 * What is too thin to be on the grid's scale is left out on both sides: the drawn furniture (café tables and chairs,
 * umbrellas), rails and their posts, mullions, sills and window frames (a point within 0.3 m of a rail or post line, or
 * of a café table, isn't compared), and the city's palm model isn't in the kit's buffers (its planter is).
 */

/** Slots that are solid surfaces (glass sits in the wall's reveals; neon, halos and water aren't solid). */
const SOLID: readonly DecoSlot[] = ['wall', 'tile', 'metal', 'paint'];
const TOL = 0.3;
const STEP = 0.5;
/** Rays outside the footprint start here: under every canopy and awning, over porches, rails, bars and walls. */
const LOW_RAY = 2.0;

/** Triangles bucketed on a 1 m grid in x/z, for vertical rays. */
class Columns {
  private readonly cells = new Map<number, number[]>();
  constructor(
    private readonly pos: Float32Array,
    private readonly tris: ArrayLike<number>,
    private readonly ox = 0,
    private readonly oz = 0,
  ) {
    for (let t = 0; t < tris.length; t += 3) {
      const xs = [0, 1, 2].map((k) => pos[tris[t + k]! * 3]! + ox);
      const zs = [0, 1, 2].map((k) => pos[tris[t + k]! * 3 + 2]! + oz);
      for (let cx = Math.floor(Math.min(...xs)); cx <= Math.floor(Math.max(...xs)); cx++)
        for (let cz = Math.floor(Math.min(...zs)); cz <= Math.floor(Math.max(...zs)); cz++) {
          const k = cx * 100003 + cz;
          (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(t);
        }
    }
  }

  /** The first surface a ray straight down from (x, from, z) meets, or 0 (the ground) if none. */
  top(x: number, z: number, from: number): number {
    let best = 0;
    for (const t of this.cells.get(Math.floor(x) * 100003 + Math.floor(z)) ?? []) {
      const p = [0, 1, 2].map((k) => {
        const i = this.tris[t + k]! * 3;
        return [this.pos[i]! + this.ox, this.pos[i + 1]!, this.pos[i + 2]! + this.oz] as const;
      });
      const [a, b, c] = p as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d;
      const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (y <= from + 1e-6 && y > best) best = y;
    }
    return best;
  }
}

/** Every solid slot's triangles in one position array (indices rebased). */
function drawn(r: FacadeRecord, outline: [number, number][]): Columns {
  const parts = buildDeco(r, outline);
  const pos: number[] = [];
  const idx: number[] = [];
  for (const slot of SOLID) {
    const p = parts.get(slot);
    if (!p) continue;
    const base = pos.length / 3;
    for (const v of p.position) pos.push(v);
    for (const i of p.index) idx.push(base + i);
  }
  return new Columns(Float32Array.from(pos), idx);
}

/** Distance from (x, z) to segment a-b. */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

interface Compared {
  points: number;
  inside: number;
  outside: number;
  bad: { x: number; z: number; drawn: number; collider: number }[];
}

async function compare(r: FacadeRecord, fp: HeroFootprint, drop: readonly HeroSolidKind[] = []): Promise<Compared> {
  const solids = heroColliders(r, fp).filter((s) => !drop.includes(s.kind));
  const mesh = heroColliderMesh(solids, -1, 0, 0);
  const coll = new Columns(mesh.vertices, mesh.indices);
  const draw = drawn(r, fp.outline);
  // Thin things, compared on neither side: rails and posts (their lines), palms' trunks, the site's café furniture.
  const thin: ((x: number, z: number) => boolean)[] = [];
  const ringNear = (ring: [number, number][], d: number) => (x: number, z: number) => ring.some((p, i) => segDist(x, z, ...p, ...ring[(i + 1) % ring.length]!) < d);
  for (const s of solids) if (s.kind === 'rail' || s.kind === 'post' || s.kind === 'column') thin.push(ringNear(s.rings[0]!, 0.3));
  for (const it of r.site ?? []) {
    if (it.type === 'umbrella') thin.push((x, z) => Math.hypot(x - it.x, z - it.z) < (it.table ? 1.3 : 0.35));
    if (it.type === 'palm') thin.push((x, z) => Math.hypot(x - it.x, z - it.z) < 0.7);
  }
  // The porch's café tables: in its own frame, so leave out the porch's middle band (where the kit sets them) only where
  // a ray from LOW_RAY meets furniture rather than the porch: found by the drawn hit being 0.6 to 1.1 m over the collider's.
  const xs = [...fp.outline.map((p) => p[0]), ...(r.site ?? []).flatMap((it) => ('outline' in it ? it.outline.map((p) => p[0]) : 'points' in it ? it.points.map((p) => p[0]) : 'x' in it ? [it.x] : []))];
  const zs = [...fp.outline.map((p) => p[1]), ...(r.site ?? []).flatMap((it) => ('outline' in it ? it.outline.map((p) => p[1]) : 'points' in it ? it.points.map((p) => p[1]) : 'z' in it ? [it.z] : []))];
  const pad = 6;
  const out: Compared = { points: 0, inside: 0, outside: 0, bad: [] };
  const roof = recordRoofM(r) + 20;
  // The drawn outline: rounded corners swept (a point outside the arc but inside the sharp footprint is outside).
  const ring = layoutRing(facadeLayout(r, fp.outline), fp.outline);
  for (let x = Math.min(...xs) - pad + STEP / 2; x < Math.max(...xs) + pad; x += STEP)
    for (let z = Math.min(...zs) - pad + STEP / 2; z < Math.max(...zs) + pad; z += STEP) {
      if (thin.some((f) => f(x, z))) continue;
      // Within 0.3 m of the footprint's outline the wall's reveals, sills and plinth are finer than the grid.
      if (ring.some((p, i) => segDist(x, z, ...p, ...ring[(i + 1) % ring.length]!) < 0.3)) continue;
      const inside = insideRing(ring, x, z);
      const from = inside ? roof : LOW_RAY;
      const a = draw.top(x, z, from);
      const b = coll.top(x, z, from);
      out.points++;
      if (inside) out.inside++;
      else out.outside++;
      if (Math.abs(a - b) <= TOL) continue;
      // Café furniture on a porch: a chair seat (0.46 m), table top (0.77 m) or chair back (0.92 m) over the porch floor
      // the collider has (only where it has one: a missing porch is no excuse).
      if (!inside && b >= 0.3 && a - b > 0.4 && a - b < 1.0) continue;
      out.bad.push({ x: +x.toFixed(2), z: +z.toFixed(2), drawn: +a.toFixed(2), collider: +b.toFixed(2) });
    }
  return out;
}

// Placed in the world as the hero view places them (records and footprints are packet-local as shipped).
const records = loadFacadeRecords().map((r) => placeFacade(r));
const footprints = new Map([...(await loadHeroFootprints(records.map((r) => r.buildingId)))].map(([id, fp]) => [id, placeFootprint(fp)]));

describe("Miami's hero colliders match what is drawn (issue #1573)", () => {
  for (const r of records) {
    it(`${r.key}: a 0.5 m grid of rays over its footprint and site meets the collider where it meets the drawn hotel`, async () => {
      const fp = footprints.get(r.buildingId)!;
      const c = await compare(r, fp);
      expect(c.inside).toBeGreaterThan(200);
      expect(c.outside).toBeGreaterThan(400);
      expect(c.bad, `${c.bad.length} of ${c.points} rays disagree by more than ${TOL} m`).toEqual([]);
    });
  }

  it('catches a collider that leaves out what is drawn (the comparison is not blind)', async () => {
    for (const [key, drop] of [['colony', ['porch']], ['clevelander', ['deck']], ['breakwater', ['bay', 'pylon']], ['cardozo', ['roofbox']]] as const) {
      const r = records.find((x) => x.key === key)!;
      const c = await compare(r, footprints.get(r.buildingId)!, drop);
      expect(c.bad.length, `${key} without ${drop.join(', ')}`).toBeGreaterThan(10);
    }
  });

  it('makes every hero solid: walls to the roof, its porch or deck stood on at its drawn height', () => {
    for (const r of records) {
      const fp = footprints.get(r.buildingId)!;
      const solids = heroColliders(r, fp);
      const kinds = new Set<HeroSolidKind>(solids.map((s) => s.kind));
      expect(kinds.has('mass'), r.key).toBe(true);
      expect(kinds.has('parapet'), r.key).toBe(true);
      expect(kinds.has('porch') || kinds.has('deck'), r.key).toBe(true);
      // Every riser a walker meets on the way up is one the controller climbs (autostep 0.3 m).
      for (const s of solids.filter((x) => x.kind === 'step')) expect(s.y1, r.key).toBeLessThan(0.45);
    }
    // The Brooklyner's pool: its floor within a step of the deck, so a player walks back out.
    const brook = records.find((r) => r.key === 'clevelander')!;
    const solids = heroColliders(brook, footprints.get(brook.buildingId)!);
    const deck = solids.find((s) => s.kind === 'deck')!;
    const pool = solids.find((s) => s.kind === 'pool')!;
    expect(deck.rings.length).toBe(2);
    expect(deck.y1 - pool.y1).toBeLessThanOrEqual(HERO_POOL_STEP + 1e-9);
  });
});
