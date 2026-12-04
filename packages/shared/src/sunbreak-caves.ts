import type { CoastPolygon } from './world/coast-polygon';
import type { StaticTriangleMesh } from './world/tropical-island';

/** Palm Cay coordinates are local metres. The bridge survey supplies the world offset. */
export interface CaveStation { x: number; z: number; floor: number; roof: number }

export const SUNBREAK_CHAMBER = { x: 340, z: 110, rx: 12, rz: 7, floor: 0.55, roof: 2.82, skylightRadius: 2.7 } as const;
export const SUNBREAK_DRY_ENTRY = { x: 305, z: 145 } as const;
export const SUNBREAK_NORTH_EXIT = { x: 315, z: 46 } as const;
export const SUNBREAK_SEA_MOUTH = { x: 429, z: 128 } as const;
export const SUNBREAK_CACHE = { x: 334, y: 0.68, z: 111 } as const;

/** The west and north passages meet in the skylit chamber; the eastern spur is partly flooded. */
export const SUNBREAK_DRY_WEST: readonly CaveStation[] = [
  { x: 305, z: 145, floor: 3.8, roof: 6.15 },
  { x: 315, z: 133, floor: 1.45, roof: 3.85 },
  { x: 332, z: 115, floor: 0.55, roof: 2.82 },
];
export const SUNBREAK_DRY_NORTH: readonly CaveStation[] = [
  { x: 337, z: 103, floor: 0.55, roof: 2.82 },
  { x: 326, z: 78, floor: 0.55, roof: 2.82 },
  { x: 319, z: 65, floor: 0.72, roof: 3.04 },
  { x: 315, z: 46, floor: 3.8, roof: 6.13 },
];
export const SUNBREAK_SEA_SPUR: readonly CaveStation[] = [
  { x: 352, z: 111, floor: -1.1, roof: 2.82 },
  { x: 376, z: 119, floor: -1.18, roof: 1.15 },
  { x: 408, z: 126, floor: -1.3, roof: 0.95 },
  { x: 429, z: 128, floor: -1.48, roof: 0.78 },
];

/** The north wave-cut grotto is a short separate swimmer destination. */
export const SUNBREAK_GROTTO: readonly CaveStation[] = [
  { x: 215, z: 19, floor: -1.45, roof: -0.05 },
  { x: 214, z: 26, floor: -1.42, roof: 0.15 },
  { x: 212, z: 31, floor: -1.4, roof: 0.35 },
];

const cut = (vertices: readonly (readonly [number, number])[]): CoastPolygon => ({
  vertices: vertices.map(([x, z]) => ({ x, z, edge: 'limestone' })),
});

/** Top-ground openings for the walk-in ramp, north exit trench, skylight and sea mouth. */
export const SUNBREAK_TERRAIN_CUTOUTS: readonly CoastPolygon[] = [
  cut([[301, 141], [313, 129], [320, 135], [309, 149]]),
  cut([[310, 43], [320, 43], [325, 61], [315, 64]]),
  cut(Array.from({ length: 16 }, (_, i) => {
    const angle = i * Math.PI * 2 / 16;
    return [SUNBREAK_CHAMBER.x + Math.cos(angle) * SUNBREAK_CHAMBER.skylightRadius,
      SUNBREAK_CHAMBER.z + Math.sin(angle) * SUNBREAK_CHAMBER.skylightRadius] as const;
  })),
  cut([[417, 122], [430, 123], [432, 135], [419, 134]]),
];

/** A continuous dry ledge occupies the west half of the chamber. The east floor slopes into its pool. */
export function sunbreakChamberFloor(x: number): number {
  return SUNBREAK_CHAMBER.floor - 1.65 * Math.min(1, Math.max(0, (x - 341) / 10));
}

class Triangles {
  private readonly p: number[] = [];
  private readonly i: number[] = [];

  vertex(x: number, y: number, z: number): number {
    const index = this.p.length / 3;
    this.p.push(x, y, z);
    return index;
  }

  face(a: number, b: number, c: number): void { this.i.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number): void {
    this.face(a, b, c);
    this.face(a, c, d);
  }

  finish(): StaticTriangleMesh {
    return { positions: new Float32Array(this.p), indices: new Uint32Array(this.i) };
  }
}

/** Corridors share their floor, walls and roof triangles with Rapier and the client view. */
function corridor(out: Triangles, stations: readonly CaveStation[], width: number, openSegments: readonly number[] = []): void {
  const fine: CaveStation[] = [stations[0]!];
  const open = new Set<number>();
  for (let i = 0; i + 1 < stations.length; i++) {
    const a = stations[i]!;
    const b = stations[i + 1]!;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      if (openSegments.includes(i)) open.add(fine.length - 1);
      fine.push({
        x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
        floor: a.floor + (b.floor - a.floor) * t,
        roof: a.roof + (b.roof - a.roof) * t,
      });
    }
  }
  const cross = fine.map((p, i) => {
    const before = fine[Math.max(0, i - 1)]!;
    const after = fine[Math.min(fine.length - 1, i + 1)]!;
    const dx = after.x - before.x;
    const dz = after.z - before.z;
    const length = Math.hypot(dx, dz);
    const bed = Math.sin(p.x * 0.31 + p.z * 0.27);
    return { p, nx: -dz / length, nz: dx / length, width: width * (1 + 0.035 * bed), roof: p.roof + 0.025 * Math.sin(p.x * 0.61 - p.z * 0.39) };
  });
  for (let i = 0; i + 1 < cross.length; i++) {
    const a = cross[i]!;
    const b = cross[i + 1]!;
    const afL = out.vertex(a.p.x + a.nx * a.width / 2, a.p.floor, a.p.z + a.nz * a.width / 2);
    const afR = out.vertex(a.p.x - a.nx * a.width / 2, a.p.floor, a.p.z - a.nz * a.width / 2);
    const bfL = out.vertex(b.p.x + b.nx * b.width / 2, b.p.floor, b.p.z + b.nz * b.width / 2);
    const bfR = out.vertex(b.p.x - b.nx * b.width / 2, b.p.floor, b.p.z - b.nz * b.width / 2);
    out.quad(afL, bfL, bfR, afR);
    const arL = out.vertex(a.p.x + a.nx * a.width / 2, a.roof, a.p.z + a.nz * a.width / 2);
    const arR = out.vertex(a.p.x - a.nx * a.width / 2, a.roof, a.p.z - a.nz * a.width / 2);
    const brL = out.vertex(b.p.x + b.nx * b.width / 2, b.roof, b.p.z + b.nz * b.width / 2);
    const brR = out.vertex(b.p.x - b.nx * b.width / 2, b.roof, b.p.z - b.nz * b.width / 2);
    out.quad(afL, arL, brL, bfL);
    out.quad(afR, bfR, brR, arR);
    if (!open.has(i)) out.quad(arL, arR, brR, brL);
  }
}

function chamber(out: Triangles): void {
  const c = SUNBREAK_CHAMBER;
  const count = 48;
  const center = out.vertex(c.x, sunbreakChamberFloor(c.x), c.z);
  const floor: number[] = [];
  const outerRoof: number[] = [];
  const innerRoof: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2 * Math.PI / count;
    const x = c.x + Math.cos(a) * c.rx;
    const z = c.z + Math.sin(a) * c.rz;
    floor.push(out.vertex(x, sunbreakChamberFloor(x), z));
    outerRoof.push(out.vertex(x, c.roof, z));
    innerRoof.push(out.vertex(c.x + Math.cos(a) * c.skylightRadius, c.roof, c.z + Math.sin(a) * c.skylightRadius));
  }
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    out.face(center, floor[i]!, floor[j]!);
    out.quad(outerRoof[i]!, outerRoof[j]!, innerRoof[j]!, innerRoof[i]!);
    const a = (i + 0.5) * 2 * Math.PI / count;
    // Door openings: southwest dry corridor, north dry corridor and eastern sea spur.
    const door = [2.33, 4.47, 0.11].some((d) => Math.abs(Math.atan2(Math.sin(a - d), Math.cos(a - d))) < 0.29);
    if (!door) out.quad(floor[i]!, outerRoof[i]!, outerRoof[j]!, floor[j]!);
  }
}

/** The exact collision mesh is also the visual mesh; world placement translates its vertex buffer. */
export function buildSunbreakCaveMesh(): StaticTriangleMesh {
  const out = new Triangles();
  chamber(out);
  corridor(out, SUNBREAK_DRY_WEST, 3.2, [0]);
  corridor(out, SUNBREAK_DRY_NORTH, 3.2, [2]);
  corridor(out, SUNBREAK_SEA_SPUR, 3.5, [2]);
  corridor(out, SUNBREAK_GROTTO, 3.5, [0]);
  return out.finish();
}

export const SUNBREAK_CAVE_MESH = buildSunbreakCaveMesh();
