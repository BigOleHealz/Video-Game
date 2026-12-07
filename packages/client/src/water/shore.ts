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
  // Each rect only reaches the texels within `range` of it (the rest stay at range), so it visits just those: the same
  // minimum as asking every rect at every texel, without the hundreds of rects times a quarter of a million texels.
  const dist = new Float64Array(res * res).fill(range);
  for (const r of lands) {
    const i0 = Math.max(0, Math.floor((r.x0 - range - x0) / texel - 0.5));
    const i1 = Math.min(res - 1, Math.ceil((r.x1 + range - x0) / texel - 0.5));
    const j0 = Math.max(0, Math.floor((r.z0 - range - z0) / texel - 0.5));
    const j1 = Math.min(res - 1, Math.ceil((r.z1 + range - z0) / texel - 0.5));
    for (let j = j0; j <= j1; j++) {
      const z = z0 + (j + 0.5) * texel;
      for (let i = i0; i <= i1; i++) {
        const k = j * res + i;
        dist[k] = Math.min(dist[k]!, rectDistance(r, x0 + (i + 0.5) * texel, z));
      }
    }
  }
  for (let k = 0; k < res * res; k++) data[k] = Math.round((dist[k]! / range) * 255);
  return { x0, z0, size, res, range, data };
}

/** Reads the field back (nearest texel), as the shader does before filtering. For tests and tools. */
export function shoreDistance(field: ShoreField, x: number, z: number): number {
  const i = Math.floor(((x - field.x0) / field.size) * field.res);
  const j = Math.floor(((z - field.z0) / field.size) * field.res);
  if (i < 0 || j < 0 || i >= field.res || j >= field.res) return field.range;
  return (field.data[j * field.res + i]! / 255) * field.range;
}

/**
 * The same field for natural coasts (the tropical keys' outlines, shared cays.ts) over a square round them: each
 * outline rasterised row by row, then a two-pass chamfer distance out from it, less `inset` (a beach's coast is its top;
 * the water meets it `inset` metres further out). Linear in the texels, so a coast of hundreds of points costs nothing.
 */
export function bakeOutlineField(outlines: readonly (readonly (readonly [number, number])[])[], res: number, range: number, inset: number): ShoreField {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const o of outlines) for (const [x, z] of o) [minX, maxX, minZ, maxZ] = [Math.min(minX, x), Math.max(maxX, x), Math.min(minZ, z), Math.max(maxZ, z)];
  const margin = (range + inset) * 1.25;
  const size = Math.max(maxX - minX, maxZ - minZ) + margin * 2;
  const x0 = (minX + maxX) / 2 - size / 2;
  const z0 = (minZ + maxZ) / 2 - size / 2;
  const texel = size / res;
  const far = 1e9;
  const dist = new Float32Array(res * res).fill(far);
  // Inside every outline: distance 0 (the even-odd crossings of each row's centre line).
  for (const o of outlines) {
    for (let j = 0; j < res; j++) {
      const z = z0 + (j + 0.5) * texel;
      const cuts: number[] = [];
      for (let i = 0, k = o.length - 1; i < o.length; k = i++) {
        const [ax, az] = o[k]!;
        const [bx, bz] = o[i]!;
        if (az > z !== bz > z) cuts.push(ax + ((z - az) * (bx - ax)) / (bz - az));
      }
      cuts.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        const i0 = Math.max(0, Math.ceil((cuts[c]! - x0) / texel - 0.5));
        const i1 = Math.min(res - 1, Math.floor((cuts[c + 1]! - x0) / texel - 0.5));
        for (let i = i0; i <= i1; i++) dist[j * res + i] = 0;
      }
    }
  }
  // Chamfer (1, sqrt 2) forward and back, in texels.
  const d2 = Math.SQRT2;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= res || j >= res ? far : dist[j * res + i]!);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) dist[j * res + i] = Math.min(dist[j * res + i]!, at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + d2, at(i + 1, j - 1) + d2);
  for (let j = res - 1; j >= 0; j--) for (let i = res - 1; i >= 0; i--) dist[j * res + i] = Math.min(dist[j * res + i]!, at(i + 1, j) + 1, at(i, j + 1) + 1, at(i + 1, j + 1) + d2, at(i - 1, j + 1) + d2);
  const data = new Uint8Array(res * res);
  for (let k = 0; k < data.length; k++) data[k] = Math.round((Math.min(range, Math.max(0, dist[k]! * texel - inset)) / range) * 255);
  return { x0, z0, size, res, range, data };
}
