import type { Bounds } from './block';

/** A vertex owns the shore segment from itself to the next vertex (the last wraps to the first). */
export interface CoastVertex {
  x: number;
  z: number;
  edge: 'sand' | 'limestone' | 'mangrove';
}

/** A simple coast ring. Vertices are counterclockwise in the (x, z) plane; closure is implicit. */
export interface CoastPolygon {
  vertices: readonly CoastVertex[];
}

export interface CoastSample {
  /** Negative on dry land, positive in water, zero on the perimeter. */
  distance: number;
  /** Closest point on the dry-ground perimeter. */
  x: number;
  z: number;
  edgeIndex: number;
  edge: CoastVertex['edge'];
  /** Unit outward normal of the closest edge, towards water. */
  nx: number;
  nz: number;
}

export function coastBounds(coast: CoastPolygon): Bounds {
  const v = coast.vertices;
  if (v.length === 0) throw new Error('coast has no vertices');
  return {
    west: Math.min(...v.map((p) => p.x)), east: Math.max(...v.map((p) => p.x)),
    north: Math.min(...v.map((p) => p.z)), south: Math.max(...v.map((p) => p.z)),
  };
}

export function coastArea(coast: CoastPolygon): number {
  const v = coast.vertices;
  let twice = 0;
  for (let i = 0; i < v.length; i++) {
    const a = v[i]!;
    const b = v[(i + 1) % v.length]!;
    twice += a.x * b.z - b.x * a.z;
  }
  return twice / 2;
}

const cross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number =>
  (bx - ax) * (cz - az) - (bz - az) * (cx - ax);

const onSegment = (ax: number, az: number, bx: number, bz: number, px: number, pz: number): boolean =>
  Math.abs(cross(ax, az, bx, bz, px, pz)) < 1e-8 &&
  px >= Math.min(ax, bx) - 1e-8 && px <= Math.max(ax, bx) + 1e-8 &&
  pz >= Math.min(az, bz) - 1e-8 && pz <= Math.max(az, bz) + 1e-8;

const intersect = (a: CoastVertex, b: CoastVertex, c: CoastVertex, d: CoastVertex): boolean => {
  const abC = cross(a.x, a.z, b.x, b.z, c.x, c.z);
  const abD = cross(a.x, a.z, b.x, b.z, d.x, d.z);
  const cdA = cross(c.x, c.z, d.x, d.z, a.x, a.z);
  const cdB = cross(c.x, c.z, d.x, d.z, b.x, b.z);
  if (abC * abD < 0 && cdA * cdB < 0) return true;
  return onSegment(a.x, a.z, b.x, b.z, c.x, c.z) ||
    onSegment(a.x, a.z, b.x, b.z, d.x, d.z) ||
    onSegment(c.x, c.z, d.x, d.z, a.x, a.z) ||
    onSegment(c.x, c.z, d.x, d.z, b.x, b.z);
};

const segmentDistance = (a: CoastVertex, b: CoastVertex, c: CoastVertex, d: CoastVertex): number => {
  if (intersect(a, b, c, d)) return 0;
  const pointToSegment = (p: CoastVertex, s: CoastVertex, e: CoastVertex): number => {
    const dx = e.x - s.x;
    const dz = e.z - s.z;
    const t = Math.max(0, Math.min(1, ((p.x - s.x) * dx + (p.z - s.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p.x - s.x - t * dx, p.z - s.z - t * dz);
  };
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
};

/** Structural validation before a coast is used by physics, water, or the map. */
export function coastProblems(coast: CoastPolygon): string[] {
  const v = coast.vertices;
  const problems: string[] = [];
  if (v.length < 3) return ['coast needs at least three vertices'];
  for (let i = 0; i < v.length; i++) {
    const a = v[i]!;
    const b = v[(i + 1) % v.length]!;
    if (!Number.isFinite(a.x) || !Number.isFinite(a.z)) problems.push(`vertex ${i} is not finite`);
    if (a.edge !== 'sand' && a.edge !== 'limestone' && a.edge !== 'mangrove') problems.push(`edge ${i} has no shore class`);
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.01) problems.push(`edge ${i} is shorter than 0.01 m`);
  }
  if (problems.length) return problems;
  if (coastArea(coast) <= 1e-6) problems.push('coast must have positive area and counterclockwise winding');
  for (let i = 0; i < v.length; i++) {
    const a = v[i]!;
    const b = v[(i + 1) % v.length]!;
    for (let j = i + 1; j < v.length; j++) {
      if (j === i + 1 || (i === 0 && j === v.length - 1)) continue;
      if (intersect(a, b, v[j]!, v[(j + 1) % v.length]!)) problems.push(`edges ${i} and ${j} intersect`);
    }
  }
  return problems;
}

/** The same exact shoreline query can drive ground, water, collision, foam, and map consumers. */
export function sampleCoast(coast: CoastPolygon, x: number, z: number): CoastSample {
  const v = coast.vertices;
  if (v.length < 3) throw new Error('coast needs at least three vertices');
  let inside = false;
  let bestD2 = Infinity;
  let best: CoastSample | undefined;
  for (let i = 0; i < v.length; i++) {
    const a = v[i]!;
    const b = v[(i + 1) % v.length]!;
    if ((a.z > z) !== (b.z > z) && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z)) inside = !inside;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    if (len2 === 0) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2));
    const px = a.x + t * dx;
    const pz = a.z + t * dz;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      const len = Math.sqrt(len2);
      best = { distance: 0, x: px, z: pz, edgeIndex: i, edge: a.edge, nx: dz / len, nz: -dx / len };
    }
  }
  if (!best) throw new Error('coast has no usable edge');
  best.distance = bestD2 < 1e-16 ? 0 : (inside ? -1 : 1) * Math.sqrt(bestD2);
  return best;
}

/** Exact planar gap to another coast; returns zero for contact or overlap. */
export function coastGap(a: CoastPolygon, b: CoastPolygon): number {
  if (a.vertices.some((p) => sampleCoast(b, p.x, p.z).distance <= 0) ||
      b.vertices.some((p) => sampleCoast(a, p.x, p.z).distance <= 0)) return 0;
  let gap = Infinity;
  for (let i = 0; i < a.vertices.length; i++) {
    const p = a.vertices[i]!;
    const q = a.vertices[(i + 1) % a.vertices.length]!;
    for (let j = 0; j < b.vertices.length; j++)
      gap = Math.min(gap, segmentDistance(p, q, b.vertices[j]!, b.vertices[(j + 1) % b.vertices.length]!));
  }
  return gap;
}

/** Exact planar gap to a reserved rectangle such as an interchange or ship corridor. */
export function coastGapToBounds(coast: CoastPolygon, bounds: Bounds): number {
  const rect: CoastPolygon = { vertices: [
    { x: bounds.west, z: bounds.north, edge: 'sand' },
    { x: bounds.east, z: bounds.north, edge: 'sand' },
    { x: bounds.east, z: bounds.south, edge: 'sand' },
    { x: bounds.west, z: bounds.south, edge: 'sand' },
  ] };
  return coastGap(coast, rect);
}

/** Concave-ring triangles in coast vertex indices, shared by visual and collider mesh builders. */
export function triangulateCoast(coast: CoastPolygon): [number, number, number][] {
  const problems = coastProblems(coast);
  if (problems.length) throw new Error(`invalid coast: ${problems.join('; ')}`);
  const v = coast.vertices;
  const remaining = v.map((_, i) => i);
  const triangles: [number, number, number][] = [];
  while (remaining.length > 3) {
    let cut = false;
    for (let i = 0; i < remaining.length; i++) {
      const ai = remaining[(i - 1 + remaining.length) % remaining.length]!;
      const bi = remaining[i]!;
      const ci = remaining[(i + 1) % remaining.length]!;
      const a = v[ai]!;
      const b = v[bi]!;
      const c = v[ci]!;
      if (cross(a.x, a.z, b.x, b.z, c.x, c.z) <= 1e-8) continue;
      const containsVertex = remaining.some((vi) => {
        if (vi === ai || vi === bi || vi === ci) return false;
        const p = v[vi]!;
        return cross(a.x, a.z, b.x, b.z, p.x, p.z) >= -1e-8 &&
          cross(b.x, b.z, c.x, c.z, p.x, p.z) >= -1e-8 &&
          cross(c.x, c.z, a.x, a.z, p.x, p.z) >= -1e-8;
      });
      if (containsVertex) continue;
      triangles.push([ai, bi, ci]);
      remaining.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) throw new Error('coast cannot be triangulated');
  }
  triangles.push([remaining[0]!, remaining[1]!, remaining[2]!]);
  return triangles;
}
