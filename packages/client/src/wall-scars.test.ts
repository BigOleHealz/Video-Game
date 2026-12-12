import { describe, expect, it } from 'vitest';
import { BLAST_CHUNK_RADIUS, decodeBlockout, Destruction, frameToWorld, HIMARS_REACH, MAINLAND, POLY_INDEX, type DestructibleBuilding } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { polySource } from '@game/shared/miami-poly';
import { polyScarChunk, WallScars, type ScarWorld } from './wall-scars';

/** A wall at x = 0 facing -x (chunk 7 above y 2, chunk-less below), a car at z > 50, a pane round (0, 1.5, 10). */
const world: ScarWorld = {
  surface: (ox, _oy, oz, dx, _dy, _dz, max) => {
    if (oz > 50) return { t: 0.3, nx: 0, ny: 0, nz: -1 };
    if (dx <= 0) return null;
    const t = (0 - ox) / dx;
    return t >= 0 && t <= max ? { t, nx: -1, ny: 0, nz: 0 } : null;
  },
  hit: (ox, oy, oz, dx, dy, _dz, max) => {
    if (oz > 50) return { t: 0.3, vehicle: 3 };
    if (dx <= 0) return null;
    const t = (0 - ox) / dx;
    return t <= max ? { t, ...(oy + dy * t > 2 ? { chunk: 7 } : {}) } : null;
  },
  inPane: (x, y, z) => Math.abs(z - 10) < 0.5 && Math.abs(y - 1.5) < 0.5 && Math.abs(x) < 0.1,
};

describe('wall scars', () => {
  it('pocks a wall a round strikes, not a car, a window pane or a miss', () => {
    const scars = new WallScars(world, { pocks: 3, scorch: 4 });
    expect(scars.round([-10, 1, 0], [0, 1, 0])).toMatchObject({ x: 0, nx: -1 });
    expect(scars.round([-10, 1, 60], [0, 1, 60])).toBeNull();
    expect(scars.round([-10, 1.5, 10], [0, 1.5, 10])).toBeNull();
    expect(scars.round([-10, 1, 0], [-5, 1, 0])).toBeNull();
    expect(scars.counts.pocks).toBe(1);
    // The oldest go past the budget.
    for (let i = 0; i < 5; i++) scars.round([-10, 1, i], [0, 1, i]);
    expect(scars.counts.pocks).toBe(3);
    scars.update();
    expect(scars.group.children.every((m) => (m as unknown as { count: number }).count >= 0)).toBe(true);
    scars.dispose();
  });

  it('blackens the walls round a blast, and a fallen chunk takes its scars with it', () => {
    const scars = new WallScars(world, { pocks: 10, scorch: 10 });
    scars.blast(-1.5, 0, 0);
    expect(scars.counts.scorch).toBeGreaterThan(0);
    scars.round([-10, 3, 0], [0, 3, 0]);
    scars.round([-10, 1, 0], [0, 1, 0]);
    expect(scars.counts.pocks).toBe(2);
    scars.fell([7]);
    expect(scars.counts.pocks).toBe(1);
    scars.dispose();
  });
});

/**
 * Real Miami's polygon buildings (F6 #1574): a blast's soot reaches the client before the chunk ids that cut the
 * building, so it is laid on the whole prism with no chunk. Cutting the building binds each such scar to the wall
 * piece it lies on (main.ts sim.onPolyWake), so the piece takes it when it falls instead of leaving it in mid-air.
 */
describe('scars on a Miami polygon building', () => {
  const blockout = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const source = polySource(blockout);
  const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
  const OTHER = 'bk-w294683622'; // a 30 m tower elsewhere
  const HIMARS = BLAST_CHUNK_RADIUS * HIMARS_REACH;
  const index = (id: string): number => POLY_INDEX + blockout.ids.indexOf(id);
  /** A building's frame and footprint, from a throwaway cut. */
  const shape = (id: string): DestructibleBuilding => {
    const probe = new Destruction(MAINLAND);
    probe.setPolySource(source);
    return probe.ensureBuilding(index(id))!;
  };
  /** A point `out` m off a building's +u face (or with side -1 its -u face) at frame v offset dv and height y, and the face's outward normal in the world. */
  const onFace = (b: DestructibleBuilding, dv: number, y: number, out = 0, side = 1) => {
    const f = b.footprint;
    const p = frameToWorld(b.poly!.frame, f.x + side * (f.w / 2 + out), f.z + dv);
    const q = frameToWorld(b.poly!.frame, f.x + side * (f.w / 2 + out + 1), f.z + dv);
    return { x: p.x, y, z: p.z, nx: q.x - p.x, nz: q.z - p.z };
  };

  /** The client's wiring: a Destruction with the source, scars whose world is the +u face's plane, rebound at each cut. */
  function client() {
    const dest = new Destruction(MAINLAND);
    dest.setPolySource(source);
    const b = shape(TURNED);
    // The walls the rays can meet: this building's +u and -u faces, the other building's +u face.
    const faces = [onFace(b, 0, 0), onFace(b, 0, 0, 0, -1), onFace(shape(OTHER), 0, 0)];
    const polyScar = (on: DestructibleBuilding, x: number, y: number, z: number): number | null | undefined => {
      const c = polyScarChunk(dest, on, x, y, z);
      return c === undefined || c === null ? c : dest.isAlive(c) ? c : null;
    };
    const world: ScarWorld = {
      // The faces' planes (a prism, solid until the hand-over ends: no chunk), or a kit wall at x = 0 near the origin.
      surface: (ox, oy, oz, dx, dy, dz, max) => {
        if (Math.hypot(ox, oz) < 20) return dx > 0 && -ox / dx <= max ? { t: -ox / dx, nx: -1, ny: 0, nz: 0 } : null;
        let best: { t: number; nx: number; ny: number; nz: number } | null = null;
        for (const face of faces) {
          const along = dx * face.nx + dz * face.nz;
          if (along >= 0) continue;
          const t = ((face.x - ox) * face.nx + (face.z - oz) * face.nz) / along;
          if (t >= 0 && t <= max && oy + dy * t > 0 && (!best || t < best.t)) best = { t, nx: face.nx, ny: 0, nz: face.nz };
        }
        return best;
      },
      hit: (ox, oy, oz, dx, dy, dz, max) => {
        const s = world.surface(ox, oy, oz, dx, dy, dz, max);
        return s ? { t: s.t } : null;
      },
      inPane: () => false,
      polyChunk: (x, y, z) => {
        for (const on of dest.polyBuilt()) {
          const c = polyScar(on, x, y, z);
          if (c !== undefined) return c;
        }
        return undefined;
      },
    };
    const scars = new WallScars(world, { pocks: 20, scorch: 20 });
    dest.onPolyWake = (on) => scars.rebind((x, y, z) => polyScar(on, x, y, z));
    return { dest, b, scars };
  }
  /** The chunk ids the server sends for one HIMARS rocket at a point (its own Destruction: what fell). */
  const serverFell = (x: number, y: number, z: number): number[] => {
    const server = new Destruction(MAINLAND);
    server.setPolySource(source);
    return server.destroy(server.near(x, y, z, HIMARS, true));
  };
  const pock = (scars: WallScars, p: { x: number; y: number; z: number; nx: number; nz: number }): void => {
    expect(scars.round([p.x + p.nx * 5, p.y, p.z + p.nz * 5], [p.x, p.y, p.z])).not.toBeNull();
  };

  it('binds the soot and pocks on its prism to their wall pieces when the chunk ids cut it, and a piece that falls takes its own', () => {
    const { dest, b, scars } = client();
    const blast = onFace(b, 0, 1.5, 0.5);
    scars.blast(blast.x, blast.y, blast.z);
    // A pock beside the hole, one on the far wall, one on a kit wall, one on another Miami building.
    pock(scars, onFace(b, 0.3, 1.2));
    pock(scars, onFace(b, 0, 1.2, 0, -1));
    scars.round([-5, 1, 0], [0, 1, 0]);
    const other = onFace(shape(OTHER), 0, 2);
    pock(scars, other);
    const before = scars.counts;
    expect(before.scorch).toBeGreaterThan(2);
    expect(before.pocks).toBe(4);
    // The chunk ids come: one message cuts the building (onPolyWake) and brings the pieces down; then they fall.
    const ids = serverFell(blast.x, blast.y, blast.z);
    expect(ids.length).toBeGreaterThan(0);
    const fell = dest.apply(ids);
    expect(fell.length).toBe(ids.length);
    scars.fell(fell);
    const after = scars.counts;
    // The soot on the pieces blown out and the pock beside the hole are gone; the pock on the far wall, the kit wall's
    // and the other building's stay.
    expect(after.pocks).toBe(3);
    expect(after.scorch).toBeLessThan(before.scorch);
    // What soot is left is on a piece still standing: bring down every wall piece of the building and none is left.
    const walls = dest.chunksOf(b).filter((c) => c.kind === 'wall' && dest.isAlive(c.id)).map((c) => c.id);
    scars.fell(dest.apply(walls));
    expect(scars.counts.scorch).toBe(0);
    expect(scars.counts.pocks).toBe(2);
    scars.dispose();
  });

  it('a scar laid on a cut building after its pieces fell is not laid over the hole; one on a standing piece goes when it falls', () => {
    const { dest, b, scars } = client();
    const blast = onFace(b, 0, 1.5, 0.5);
    scars.fell(dest.apply(serverFell(blast.x, blast.y, blast.z)));
    expect(dest.polyBuilt().length).toBeGreaterThan(0);
    // The prism is still what a ray meets (the hand-over): a pock at the hole is not laid, one on the far wall is, on its piece.
    expect(scars.round([blast.x + blast.nx * 5, 1.2, blast.z + blast.nz * 5], [blast.x - blast.nx * 0.5, 1.2, blast.z - blast.nz * 0.5])).toBeNull();
    const along = onFace(b, 0, 1.2, 0, -1);
    pock(scars, along);
    expect(scars.counts.pocks).toBe(1);
    const piece = polyScarChunk(dest, b, along.x, along.y, along.z)!;
    expect(dest.chunk(piece)!.kind).toBe('wall');
    scars.fell(dest.apply([piece]));
    expect(scars.counts.pocks).toBe(0);
    scars.dispose();
  });

  it('finds the wall piece a point on the outline lies on, and nothing off the building or over its roof', () => {
    const { dest, b } = client();
    dest.ensureBuilding(b.index);
    const p = onFace(b, 0, 1.5);
    const c = polyScarChunk(dest, b, p.x, p.y, p.z)!;
    expect(dest.chunk(c)!.kind).toBe('wall');
    // A few centimetres off the face either way is the same piece.
    expect(polyScarChunk(dest, b, p.x + p.nx * 0.08, p.y, p.z + p.nz * 0.08)).toBe(c);
    expect(polyScarChunk(dest, b, p.x - p.nx * 0.08, p.y, p.z - p.nz * 0.08)).toBe(c);
    // Half a metre off it is not on the building; nor over the roof.
    expect(polyScarChunk(dest, b, p.x + p.nx * 0.5, p.y, p.z + p.nz * 0.5)).toBeUndefined();
    expect(polyScarChunk(dest, b, p.x, b.footprint.h + 1, p.z)).toBeUndefined();
  });
});
