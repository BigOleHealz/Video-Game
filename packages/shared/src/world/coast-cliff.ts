import type { Land } from './block';

/** A span along one limestone coast edge; fractions are measured from its first vertex. */
export interface CoastMouth {
  edgeIndex: number;
  from: number;
  to: number;
  bottomY: number;
  topY: number;
}

export interface CoastCliffPanel {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  bottomY: number;
  topY: number;
}

/** Horizontal faces of a limestone shore, split around dry or sea cave mouths. */
export function coastCliffPanels(land: Land, footY: number): CoastCliffPanel[] {
  if (!land.coast) return [];
  const vertices = land.coast.vertices;
  const openings = land.coastMouths ?? [];
  for (const [i, mouth] of openings.entries()) {
    const a = vertices[mouth.edgeIndex];
    const b = vertices[(mouth.edgeIndex + 1) % vertices.length];
    if (!a || !b || a.edge !== 'limestone') throw new Error(`coast mouth ${i} needs a limestone edge`);
    if (!(mouth.from >= 0 && mouth.from < mouth.to && mouth.to <= 1)) throw new Error(`coast mouth ${i} has an invalid span`);
    if (!(mouth.bottomY >= footY && mouth.bottomY < mouth.topY)) throw new Error(`coast mouth ${i} has an invalid height`);
    if (Math.hypot(b.x - a.x, b.z - a.z) * (mouth.to - mouth.from) < 2) throw new Error(`coast mouth ${i} is too narrow`);
  }
  const out: CoastCliffPanel[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]!;
    if (a.edge !== 'limestone') continue;
    const b = vertices[(i + 1) % vertices.length]!;
    const mine = openings.filter((o) => o.edgeIndex === i);
    const stops = [...new Set([0, 1, ...mine.flatMap((o) => [o.from, o.to])])].sort((u, v) => u - v);
    for (let j = 1; j < stops.length; j++) {
      const t0 = stops[j - 1]!;
      const t1 = stops[j]!;
      const active = mine.filter((o) => o.from <= (t0 + t1) / 2 && o.to >= (t0 + t1) / 2);
      const bands: [number, number][] = active.length ? [
        [footY, Math.min(...active.map((o) => o.bottomY))],
        [Math.max(...active.map((o) => o.topY)), 0],
      ] : [[footY, 0]];
      for (const [bottomY, topY] of bands) if (topY - bottomY > 0.01)
        out.push({
          x0: a.x + (b.x - a.x) * t0, z0: a.z + (b.z - a.z) * t0,
          x1: a.x + (b.x - a.x) * t1, z1: a.z + (b.z - a.z) * t1,
          bottomY, topY,
        });
    }
  }
  return out;
}

/** True where a shore position falls inside an accessible cave mouth span. */
export function coastMouthAt(land: Land, edgeIndex: number, x: number, z: number): boolean {
  if (!land.coast || !land.coastMouths?.length) return false;
  const a = land.coast.vertices[edgeIndex]!;
  const b = land.coast.vertices[(edgeIndex + 1) % land.coast.vertices.length]!;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
  return land.coastMouths.some((o) => o.edgeIndex === edgeIndex && t >= o.from && t <= o.to && o.topY > 0 && o.bottomY < 0);
}
