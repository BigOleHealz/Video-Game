/**
 * Distance from the water to the nearest shore, seawall or pier, baked once into a small texture.
 * The water shader reads it for the foam line along every edge, the lapping wash just off it and
 * the lighter, silty water close in. It works the same on every tier (no depth buffer needed), and
 * new islands only have to add their outlines.
 */

/** An axis-aligned rectangle of land or structure standing in the water, in world metres. */
export interface LandRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface ShoreField {
  /** World rectangle the texture covers. Outside it the water counts as open (far from shore). */
  x0: number;
  z0: number;
  size: number;
  /** Texels per side. */
  res: number;
  /** Distance in metres that a texel value of 255 stands for; nearer distances are linear below it. */
  range: number;
  /** One byte per texel, row-major from (x0, z0): distance to the nearest land, clamped to range. */
  data: Uint8Array;
}

/** Distance from (x, z) to a rectangle; 0 inside it. */
export function rectDistance(r: LandRect, x: number, z: number): number {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return Math.hypot(dx, dz);
}

/** Bakes the field over a square that covers every rect plus the falloff range. */
export function bakeShoreField(lands: readonly LandRect[], res: number, range: number): ShoreField {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const r of lands) {
    minX = Math.min(minX, r.x0);
    maxX = Math.max(maxX, r.x1);
    minZ = Math.min(minZ, r.z0);
    maxZ = Math.max(maxZ, r.z1);
  }
  // A margin past the range so the texture's clamped edge always reads as open water.
  const margin = range * 1.25;
  const size = Math.max(maxX - minX, maxZ - minZ) + margin * 2;
  const x0 = (minX + maxX) / 2 - size / 2;
  const z0 = (minZ + maxZ) / 2 - size / 2;
  const data = new Uint8Array(res * res);
  const texel = size / res;
  for (let j = 0; j < res; j++) {
    const z = z0 + (j + 0.5) * texel;
    for (let i = 0; i < res; i++) {
      const x = x0 + (i + 0.5) * texel;
      let d = range;
      for (const r of lands) d = Math.min(d, rectDistance(r, x, z));
      data[j * res + i] = Math.round((d / range) * 255);
    }
  }
  return { x0, z0, size, res, range, data };
}

/** Reads the field back (nearest texel), as the shader does before filtering. For tests and tools. */
export function shoreDistance(field: ShoreField, x: number, z: number): number {
  const i = Math.floor(((x - field.x0) / field.size) * field.res);
  const j = Math.floor(((z - field.z0) / field.size) * field.res);
  if (i < 0 || j < 0 || i >= field.res || j >= field.res) return field.range;
  return (field.data[j * field.res + i]! / 255) * field.range;
}
