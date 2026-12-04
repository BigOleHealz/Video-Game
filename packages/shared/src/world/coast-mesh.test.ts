import { describe, expect, it } from 'vitest';
import { buildCoastMesh } from './coast-mesh';
import { sampleCoast, type CoastPolygon } from './coast-polygon';

const cove: CoastPolygon = { vertices: [
  { x: 0, z: 0, edge: 'sand' }, { x: 10, z: 0, edge: 'limestone' },
  { x: 10, z: 10, edge: 'limestone' }, { x: 7, z: 10, edge: 'mangrove' },
  { x: 7, z: 4, edge: 'mangrove' }, { x: 3, z: 4, edge: 'sand' },
  { x: 3, z: 10, edge: 'sand' }, { x: 0, z: 10, edge: 'sand' },
] };

describe('coast terrain mesh', () => {
  it('opens a locally refined skylight without losing the surrounding surface', () => {
    const outer: CoastPolygon = { vertices: [
      { x: 0, z: 0, edge: 'limestone' }, { x: 30, z: 0, edge: 'limestone' },
      { x: 30, z: 30, edge: 'limestone' }, { x: 0, z: 30, edge: 'limestone' },
    ] };
    const hole: CoastPolygon = { vertices: [
      { x: 10, z: 10, edge: 'limestone' }, { x: 20, z: 10, edge: 'limestone' },
      { x: 20, z: 20, edge: 'limestone' }, { x: 10, z: 20, edge: 'limestone' },
    ] };
    const mesh = buildCoastMesh(outer, () => 3, 4, [hole]);
    const pointInTriangle = (x: number, z: number, a: number, b: number, c: number): boolean => {
      const p = (i: number) => [mesh.positions[i * 3]!, mesh.positions[i * 3 + 2]!] as const;
      const [ax, az] = p(a); const [bx, bz] = p(b); const [cx, cz] = p(c);
      const sign = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (px - rx) * (qz - rz) - (qx - rx) * (pz - rz);
      const d1 = sign(x, z, ax, az, bx, bz);
      const d2 = sign(x, z, bx, bz, cx, cz);
      const d3 = sign(x, z, cx, cz, ax, az);
      return !((d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6) && (d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6));
    };
    const contains = (x: number, z: number) => {
      for (let i = 0; i < mesh.indices.length; i += 3)
        if (pointInTriangle(x, z, mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!)) return true;
      return false;
    };
    expect(contains(15, 15)).toBe(false);
    expect(contains(5, 15)).toBe(true);
    expect(mesh.triangles).toBeLessThan(10_000);
    expect(() => buildCoastMesh(outer, () => 0, 4, [{ vertices: [
      { x: 40, z: 40, edge: 'sand' }, { x: 43, z: 40, edge: 'sand' }, { x: 43, z: 43, edge: 'sand' },
    ] }])).toThrow('meet dry ground');
  });
  it('leaves a concave water cove open and winds walkable triangles upward', () => {
    const mesh = buildCoastMesh(cove, (x, z) => Math.min(x, z) / 10, 0.5);
    expect(mesh.triangles).toBeGreaterThan(100);
    let area = 0;
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [ai, bi, ci] = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!];
      const ax = mesh.positions[ai * 3]!;
      const az = mesh.positions[ai * 3 + 2]!;
      const bx = mesh.positions[bi * 3]!;
      const bz = mesh.positions[bi * 3 + 2]!;
      const cx = mesh.positions[ci * 3]!;
      const cz = mesh.positions[ci * 3 + 2]!;
      const signedArea = ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
      expect(signedArea).toBeLessThan(0);
      area -= signedArea;
      expect(sampleCoast(cove, (ax + bx + cx) / 3, (az + bz + cz) / 3).distance).toBeLessThanOrEqual(0.01);
    }
    expect(area).toBeCloseTo(76, 0);
  });

  it('uses the same height samples and mesh at repeated client/server builds', () => {
    const height = (x: number, z: number): number => (x * z) / 100;
    const client = buildCoastMesh(cove, height, 2);
    const server = buildCoastMesh(cove, height, 2);
    expect(client.positions).toEqual(server.positions);
    expect(client.indices).toEqual(server.indices);
    expect(() => buildCoastMesh(cove, height, 0)).toThrow('spacing');
  });

  it('keeps a full Palm-sized near mesh inside a useful triangle allowance', () => {
    const large: CoastPolygon = { vertices: [
      { x: 0, z: 0, edge: 'sand' }, { x: 470, z: 0, edge: 'limestone' },
      { x: 470, z: 300, edge: 'limestone' }, { x: 300, z: 300, edge: 'sand' },
      { x: 300, z: 220, edge: 'sand' }, { x: 160, z: 220, edge: 'sand' },
      { x: 160, z: 300, edge: 'sand' }, { x: 0, z: 300, edge: 'sand' },
    ] };
    const near = buildCoastMesh(large, () => 2, 4);
    const far = buildCoastMesh(large, () => 2, 20);
    expect(near.triangles).toBeLessThan(100_000);
    expect(far.triangles).toBeLessThan(10_000);
    expect(near.triangles).toBeGreaterThan(far.triangles);
    let area = 0;
    for (let i = 0; i < near.indices.length; i += 3) {
      const [ai, bi, ci] = [near.indices[i]!, near.indices[i + 1]!, near.indices[i + 2]!];
      const ax = near.positions[ai * 3]!;
      const az = near.positions[ai * 3 + 2]!;
      const bx = near.positions[bi * 3]!;
      const bz = near.positions[bi * 3 + 2]!;
      const cx = near.positions[ci * 3]!;
      const cz = near.positions[ci * 3 + 2]!;
      const triangleArea = ((ax - bx) * (cz - bz) - (az - bz) * (cx - bx)) / 2;
      expect(triangleArea).toBeGreaterThan(0);
      area += triangleArea;
    }
    expect(area).toBeCloseTo(129_800, 1);
  });
});
