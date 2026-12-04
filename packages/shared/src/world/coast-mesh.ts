import { coastBounds, coastProblems, sampleCoast, triangulateCoast, type CoastPolygon } from './coast-polygon';

export interface CoastMesh {
  /** World-space (x, y, z) vertices, shared by visual and collider triangles. */
  positions: Float32Array;
  /** Wound upward for Three.js and Rapier trimeshes. */
  indices: Uint32Array;
  triangles: number;
}

interface Point { x: number; z: number; boundary: boolean }
type Triangle = [number, number, number];

const edgeKey = (a: number, b: number): string => a < b ? `${a}:${b}` : `${b}:${a}`;

/**
 * Triangulate the exact concave coast, then refine long edges with shared midpoints. Every triangle stays inside
 * the coast; a regular grid can bridge a narrow cove even when its corner samples are on the shoreline.
 * One deterministic height function produces both client vertices and server collision vertices.
 */
export function buildCoastMesh(coast: CoastPolygon, heightAt: (x: number, z: number) => number, spacing: number, cutouts: readonly CoastPolygon[] = []): CoastMesh {
  if (!(spacing > 0) || !Number.isFinite(spacing)) throw new Error('coast mesh spacing must be finite and positive');
  const problems = coastProblems(coast);
  if (problems.length) throw new Error(`invalid coast: ${problems.join('; ')}`);
  for (const [i, cutout] of cutouts.entries()) {
    const errors = coastProblems(cutout);
    if (errors.length) throw new Error(`invalid cutout ${i}: ${errors.join('; ')}`);
    // A dry or sea cave entrance may meet the shoreline; a skylight remains inland.
    if (!cutout.vertices.some((p) => sampleCoast(coast, p.x, p.z).distance <= 0))
      throw new Error(`cutout ${i} must meet dry ground`);
  }
  const cutoutBounds = cutouts.map(coastBounds);
  const points: Point[] = coast.vertices.map(({ x, z }) => ({ x, z, boundary: true }));
  let triangles: Triangle[] = triangulateCoast(coast);
  let boundaryEdges = new Set(coast.vertices.map((_, i) => edgeKey(i, (i + 1) % coast.vertices.length)));
  const limit2 = spacing * spacing;
  const fineLimit2 = Math.min(spacing, 1) ** 2;
  let fine = false;

  for (let round = 0; round < 36; round++) {
    const mids = new Map<string, number>();
    for (const [a, b, c] of triangles) {
      const ps = [points[a]!, points[b]!, points[c]!];
      const nearCutout = fine && cutoutBounds.some((h) => {
        const pad = spacing;
        return Math.max(...ps.map((p) => p.x)) >= h.west - pad && Math.min(...ps.map((p) => p.x)) <= h.east + pad &&
          Math.max(...ps.map((p) => p.z)) >= h.north - pad && Math.min(...ps.map((p) => p.z)) <= h.south + pad;
      });
      for (const [u, v] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const key = edgeKey(u, v);
      if (mids.has(key)) continue;
      const p = points[u]!;
      const q = points[v]!;
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 <= (nearCutout ? fineLimit2 : limit2)) continue;
      mids.set(key, points.length);
      points.push({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, boundary: boundaryEdges.has(key) });
      }
    }
    if (mids.size === 0) {
      if (!fine && cutouts.length) { fine = true; continue; }
      const positions = new Float32Array(points.length * 3);
      for (let i = 0; i < points.length; i++) {
        const p = points[i]!;
        const y = p.boundary ? 0 : heightAt(p.x, p.z);
        if (!Number.isFinite(y)) throw new Error(`non-finite coast height at ${p.x},${p.z}`);
        positions.set([p.x, y, p.z], i * 3);
      }
      const visible = triangles.filter(([a, b, c]) => !cutouts.some((h) => sampleCoast(h,
        (points[a]!.x + points[b]!.x + points[c]!.x) / 3,
        (points[a]!.z + points[b]!.z + points[c]!.z) / 3,
      ).distance <= 0));
      const indices = new Uint32Array(visible.length * 3);
      visible.forEach(([a, b, c], i) => indices.set([a, c, b], i * 3));
      return { positions, indices, triangles: visible.length };
    }

    const nextBoundary = new Set(boundaryEdges);
    for (const [key, mid] of mids) if (boundaryEdges.has(key)) {
      nextBoundary.delete(key);
      const [a, b] = key.split(':').map(Number);
      nextBoundary.add(edgeKey(a!, mid));
      nextBoundary.add(edgeKey(mid, b!));
    }
    boundaryEdges = nextBoundary;

    const next: Triangle[] = [];
    const splitTwo = (a: number, b: number, c: number, ab: number, bc: number): void => {
      next.push([b, bc, ab], [a, ab, c], [ab, bc, c]);
    };
    for (const [a, b, c] of triangles) {
      const ab = mids.get(edgeKey(a, b));
      const bc = mids.get(edgeKey(b, c));
      const ca = mids.get(edgeKey(c, a));
      if (ab !== undefined && bc !== undefined && ca !== undefined)
        next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
      else if (ab !== undefined && bc !== undefined) splitTwo(a, b, c, ab, bc);
      else if (bc !== undefined && ca !== undefined) splitTwo(b, c, a, bc, ca);
      else if (ca !== undefined && ab !== undefined) splitTwo(c, a, b, ca, ab);
      else if (ab !== undefined) next.push([a, ab, c], [ab, b, c]);
      else if (bc !== undefined) next.push([b, bc, a], [bc, c, a]);
      else if (ca !== undefined) next.push([c, ca, b], [ca, a, b]);
      else next.push([a, b, c]);
    }
    triangles = next;
  }
  throw new Error('coast mesh did not reach its spacing');
}
