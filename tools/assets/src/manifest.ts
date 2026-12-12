import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';
import type { AudioManifest } from './audio';
import type { MenuManifest } from './menu';
import type { MiamiTableEntry } from '../../../packages/shared/src/world/miami/tables';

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

/**
 * Models whose last regular LOD can't take the default far error (0.2 of the mesh's size): it collapses broad flat panels
 * across the hull. The SS Minnow's simplifier stalls near 30% of its triangles whatever ratio it's asked for, so at 0.2
 * the error only bought 12k triangles by folding the teak deck into a skewed wedge and dropping the bow's deck and the
 * flybridge roof (seen from above: dark holes into the hull). At 0.02 it keeps every panel for ~68k triangles.
 */
export const LOD_ERRORS: Readonly<Record<string, number>> = { 'ss-minnow-iii': 0.02, 'traffic-sedan': 0.06, 'traffic-police': 0.04, 'traffic-taxi': 0.01 };

/**
 * Models whose LODs are set by hand. The traffic sedan's Low LOD (the last) at the default tenth tore its boot lid and
 * squared its tyres; at 22% (about the old 1980s sedan's Low triangles) it keeps its shape.
 */
export const LOD_RATIOS: Readonly<Record<string, readonly number[]>> = {
  'traffic-sedan': [1, 0.44, 0.2], 'traffic-police': [1, 0.44, 0.21], 'traffic-taxi': [1, 0.44, 0.3],
  // The patrol officer's scan is the heaviest person on Low (about 5k triangles where the rest of the cast is 2.6-3.6k),
  // and Low's triangle check counts every capped person at the heaviest body they can wear. 32% (about 4k) with locked
  // borders keeps the face and collar clean; lower ratios start to seam the cheek.
  'characters/civilian-6': [1, 0.4, 0.32],
};

/**
 * Models simplified with their mesh borders locked: the patrol officer's shirt collar is an open edge round the neck, and
 * a free border folds it into a jagged white zigzag on the Low LOD.
 */
export const LOCK_BORDERS: ReadonlySet<string> = new Set(['characters/civilian-6']);

/**
 * Models whose middle LOD needs a tighter error than the default (0.01 of the mesh's size). The Low tier draws the
 * military base's helicopters and the tank at their middle LOD right up close, where a hundredth of a 20 m helicopter
 * (20 cm) folded the Black Hawk's cockpit frames into shards and its wheels into polygons, and a hundredth of the tank
 * (with its long gun) shredded its fenders and engine grille. Low draws the destroyer at LOD1 even from her own deck,
 * where a hundredth of 154 m (1.5 m) cut a strip off her starboard foredeck and left its fittings floating over the sea;
 * a fifth of that costs 2.7k triangles (46.7k against 44k).
 */
export const NEAR_LOD_ERRORS: Readonly<Record<string, number>> = { 'military/uh-60-black-hawk': 0.002, 'military/ah-64-apache': 0.002, 'military/m1-abrams': 0.003, destroyer: 0.002 };

/** The simplifier's error bound for a model's regular LOD: tight near, loose on the last (seen from far away). */
export function lodError(id: string, lod: number): number {
  return lod >= 2 ? (LOD_ERRORS[id] ?? 0.2) : (NEAR_LOD_ERRORS[id] ?? 0.01);
}

/** The street furniture's Low LOD, as a fraction of its triangles. */
export const STREET_LOD = 0.3;

/**
 * People get one more LOD than their triangle count calls for: the same mesh as the one before, with
 * half-size textures, which the Low tier draws so a phone holds a quarter of the texture memory per person.
 */
export function modelLodRatios(id: string, triangles: number): number[] {
  if (LOD_RATIOS[id]) return [...LOD_RATIOS[id]];
  const ratios = lodRatios(triangles);
  // The street's bins, meters and hydrants are 2k triangles apiece, a lot for something knee-high: the Low tier draws
  // them at a third (StreetFurnitureView).
  if (id.startsWith('props/street/') && ratios.length === 1 && triangles > 1000) return [1, STREET_LOD];
  return id.startsWith('characters/') && ratios.length === 2 ? [...ratios, ratios[1]!] : ratios;
}

/** The largest texture edge, in px, baked into a model's LOD. */
export function lodTextureSize(id: string, lod: number, maxTexture: number): number {
  if (id.startsWith('characters/') && lod === 2) return Math.max(256, maxTexture >> 2);
  return Math.max(256, maxTexture >> (lod >= 2 ? lod + 1 : lod));
}

export interface Manifest {
  version: 1;
  models: Record<string, { lods: { file: string; triangles: number; bytes: number }[] }>;
  /** Clip sets by id (e.g. "rocketbox/female"): in-place clips with ground speed for foot-locked playback. */
  clips?: Record<string, { file: string; clips: Record<string, { duration: number; groundSpeed: number }> }>;
  /** PBR texture sets by name (assets/materials). `tile` is the metres one texture repeat covers. */
  materials?: Record<string, MaterialEntry>;
  /** Recorded sounds by name and the songs, under content-hashed names in audio/. */
  audio?: AudioManifest;
  /** The home screen's backdrop video, its still and the menu music (tools/assets/src/menu.ts). */
  menu?: MenuManifest;
  /** Equirectangular HDR environments for interior lighting by name (assets/environments), as built file names. */
  environments?: Record<string, string>;
  /** Real Miami's data tables by id (`miami/ground`, ...): tools/assets/src/miami/, read by shared/world/miami/tables.ts. */
  miami?: Record<string, MiamiTableEntry>;
}

export const MATERIAL_SIZES = [1024, 512] as const;
/** `normal` is left out when the set's normal map is flat (see `isFlatNormal`): it would bend no light, only cost GPU memory. */
export type MaterialMaps = { color: string; normal?: string; orm: string };

/**
 * A normal map whose X and Y channels barely vary (standard deviation under one 8-bit step) tilts no surface by more than
 * half a degree: drawing it changes nothing but costs a full texture on the GPU (5.6 MB at 1024 px with mips).
 */
export function isFlatNormal(channels: readonly { stdev: number }[]): boolean {
  return channels.length >= 2 && channels[0]!.stdev < 1 && channels[1]!.stdev < 1;
}
export interface MaterialEntry {
  tile: number;
  /** Map files by texture size, so each quality tier downloads only the size it draws. */
  sizes: Record<(typeof MATERIAL_SIZES)[number], MaterialMaps>;
}
