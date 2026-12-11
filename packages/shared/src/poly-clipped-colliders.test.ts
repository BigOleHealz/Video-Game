import { beforeAll, describe, expect, it } from 'vitest';
import type { Chunk } from './destruction';
import { initPhysics, PhysicsWorld, prismMesh } from './physics';
import { CITY_WITH_BASE } from './world/military';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { polySource } from './world/miami/poly-source';

/**
 * A clipped floor or roof tile of a Miami polygon building collides as its convex pieces, each given to Rapier as the
 * prism's own triangles instead of a hull to search for (F6 #1574, physics.ts prismMesh). The collider must be exactly
 * the piece: solid over all of it, as thick as the tile, and nothing past its edges. On real tiles.
 */
beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);

type Ring = readonly (readonly [number, number])[];
const inRing = (ring: Ring, x: number, z: number, pad: number): boolean => {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const cross = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / (Math.hypot(bx - ax, bz - az) || 1);
    if (Math.abs(cross) <= pad) continue;
    if (sign !== 0 && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
};

describe('prismMesh', () => {
  const normalsOut = (ring: Ring, faces: Uint32Array): boolean => {
    const at = (v: number): [number, number, number] => [ring[v >> 1]![0], v & 1 ? 1 : -1, ring[v >> 1]![1]];
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    for (let k = 0; k < faces.length; k += 3) {
      const a = at(faces[k]!), b = at(faces[k + 1]!), c = at(faces[k + 2]!);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
      const mid = [(a[0] + b[0] + c[0]) / 3 - cx, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3 - cz] as const;
      if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] <= 0) return false;
    }
    return true;
  };

  it('winds every face outward, whichever way the ring goes', () => {
    const ring: Ring = [[0, 0], [4, 0], [5, 3], [2, 5], [-1, 2]];
    const back = [...ring].reverse();
    for (const r of [ring, back]) {
      const faces = prismMesh(r)!;
      // A closed prism: two caps of n - 2 triangles, n sides of two.
      expect(faces.length).toBe(((r.length - 2) * 2 + r.length * 2) * 3);
      expect(normalsOut(r, faces)).toBe(true);
    }
  });

  it('leaves a ring that is not strictly convex to the hull', () => {
    expect(prismMesh([[0, 0], [2, 0], [4, 0], [4, 4], [0, 4]])).toBeNull(); // three corners in a line
    expect(prismMesh([[0, 0], [4, 0], [1, 1], [0, 4]])).toBeNull(); // a reflex corner
    expect(prismMesh([[0, 0], [4, 0], [4, 0], [0, 4]])).toBeNull(); // a repeated corner
    expect(prismMesh([[0, 0], [4, 0]])).toBeNull();
    expect(prismMesh([[0, 0], [4, 0], [8, 0]])).toBeNull();
  });
});

describe("a clipped tile's colliders are its pieces, on real tiles", () => {
  it('solid over each piece from every side, as thick as the tile, and nothing 5 cm past an edge', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    let pieces = 0;
    let meshes = 0;
    let edges = 0;
    let vertical = 0;
    let open = 0;
    let buildings = 0;
    for (let b = 3; b < source.count && pieces < 2500; b += 41) {
      if (!source.destructible[b]) continue;
      const f = source.fracture(b, 0);
      const tiles: Chunk[] = [];
      f.chunks.forEach((c, i) => {
        if (!f.pieces[i]) return;
        // (Ids of its own, so tiles of different buildings don't collide in the world's tables.)
        tiles.push({ ...c, id: 1_000_000 + buildings * 5000 + i, pieces: f.pieces[i]! });
      });
      if (!tiles.length) continue;
      buildings++;
      for (const t of tiles) physics.addChunk(t);
      for (const t of tiles) {
        // The tiles of this level, whose pieces may lie against this one's.
        const level = tiles.filter((o) => Math.abs(o.y - t.y) < t.hy + o.hy + 0.1);
        for (const piece of t.pieces!) {
          pieces++;
          if (prismMesh(piece)) meshes++;
          const cx = piece.reduce((s, p) => s + p[0], 0) / piece.length;
          const cz = piece.reduce((s, p) => s + p[1], 0) / piece.length;
          // From above and from below at its middle: its top and its underside.
          // (From 5 cm off: a roof tile lies a metre over the top floor's.)
          // (...and not where another part of the building's tile lies across the ray's start: a podium's roof in a tower's floor.)
          const inAnother = (y: number): boolean => level.some((o) => o !== t && Math.abs(y - o.y) <= o.hy + 0.1 && o.pieces!.some((r) => inRing(r, cx, cz, 0.05)));
          if (!inAnother(t.y + t.hy + 0.05)) {
            const down = physics.raycast(cx, t.y + t.hy + 0.05, cz, 0, -1, 0, 1);
            expect(down?.chunk, `${source.ids[b]} tile ${t.id}`).toBe(t.id);
            expect(down?.t, `${source.ids[b]} tile ${t.id}`).toBeCloseTo(0.05, 3);
            vertical++;
          }
          if (!inAnother(t.y - t.hy - 0.05)) {
            const up = physics.raycast(cx, t.y - t.hy - 0.05, cz, 0, 1, 0, 1);
            expect(up?.chunk, `${source.ids[b]} tile ${t.id}`).toBe(t.id);
            expect(up?.t, `${source.ids[b]} tile ${t.id}`).toBeCloseTo(0.05, 3);
            vertical++;
          }
          for (let i = 0; i < piece.length; i++) {
            const [ax, az] = piece[i]!;
            const [bx, bz] = piece[(i + 1) % piece.length]!;
            const len = Math.hypot(bx - ax, bz - az);
            if (len < 0.05) continue;
            edges++;
            const mx = (ax + bx) / 2;
            const mz = (az + bz) / 2;
            // The edge's outward normal: away from the middle.
            let nx = (bz - az) / len;
            let nz = -(bx - ax) / len;
            if (nx * (mx - cx) + nz * (mz - cz) < 0) {
              nx = -nx;
              nz = -nz;
            }
            // Inward at the edge's middle from half a metre out: stopped at the edge, or sooner by a piece beside it.
            const side = physics.raycast(mx + nx * 0.5, t.y, mz + nz * 0.5, -nx, 0, -nz, 1);
            expect(side, `${source.ids[b]} tile ${t.id} edge ${i}`).not.toBeNull();
            expect(side!.t, `${source.ids[b]} tile ${t.id} edge ${i}`).toBeLessThan(0.5 + 2e-3);
            // 5 cm past the edge, where no piece of this level lies: nothing solid.
            const ox = mx + nx * 0.05;
            const oz = mz + nz * 0.05;
            if (level.some((o) => o.pieces!.some((r) => inRing(r, ox, oz, 0.03)))) continue;
            open++;
            // (...and stopped no sooner, where nothing else of this level lies along the ray.)
            const clear = [0.15, 0.25, 0.35, 0.45, 0.55].every((out) => !level.some((o) => o.pieces!.some((r) => inRing(r, mx + nx * out, mz + nz * out, 0.06))));
            if (clear) expect(side!.t, `${source.ids[b]} tile ${t.id} edge ${i}`).toBeGreaterThan(0.5 - 2e-3);
            // (From half a metre up: Rapier's ray against a convex shape, hull or mesh alike, has a few centimetres'
            // tolerance at an edge for a ray that starts within centimetres of the shape.)
            // (Another tile of the building may lie over it there: what matters is that this one isn't under the ray.)
            expect(physics.raycast(ox, t.y + t.hy + 0.5, oz, 0, -1, 0, 0.5 + t.hy * 2)?.chunk, `${source.ids[b]} tile ${t.id} edge ${i}`).not.toBe(t.id);
          }
        }
      }
      physics.removeBuilding(source.ids[b]!, tiles.map((t) => t.id));
    }
    expect(buildings).toBeGreaterThan(25);
    expect(pieces).toBeGreaterThan(1500);
    expect(edges).toBeGreaterThan(5000);
    expect(vertical).toBeGreaterThan(pieces * 1.8);
    expect(open).toBeGreaterThan(1000);
    // Nearly every piece is strictly convex and goes in as its own mesh; the rest are hulls.
    expect(meshes / pieces).toBeGreaterThan(0.9);
  }, 120_000);
});
