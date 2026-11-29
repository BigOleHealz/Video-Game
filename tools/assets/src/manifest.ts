import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';

/** Asset ids are the source path under assets/models without the extension, with forward slashes. */
export function assetId(modelsRoot: string, file: string): string {
  return relative(modelsRoot, file).split(sep).join('/').replace(/\.glb$/i, '');
}

/** Content-hashed output name so the CDN can cache forever. */
export function outputName(id: string, lod: number, bytes: Uint8Array): string {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  return `models/${id.replace(/\//g, '__')}.lod${lod}.${hash}.glb`;
}

/** Which LODs to make, as fractions of the source triangle count. Small models don't need any. */
export function lodRatios(triangles: number): number[] {
  if (triangles < 4000) return [1];
  if (triangles < 20000) return [1, 0.4];
  return [1, 0.35, 0.1];
}

export interface Manifest {
  version: 1;
  models: Record<string, { lods: { file: string; triangles: number; bytes: number }[] }>;
  /** Clip sets by id (e.g. "rocketbox/female"): in-place clips with ground speed for foot-locked playback. */
  clips?: Record<string, { file: string; clips: Record<string, { duration: number; groundSpeed: number }> }>;
}
