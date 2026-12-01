import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NodeIO } from '@gltf-transform/core';
import { meshopt, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { GROUNDED_SETS, groundClips } from './ground-clips';

export interface ClipInfo {
  duration: number;
  /** How fast the ground moves under the feet, m/s. Playback rate = travel speed / this. */
  groundSpeed: number;
}

export interface ClipSetSource {
  /** Manifest id, e.g. "rocketbox/female". */
  id: string;
  glb: string;
  clips: Record<string, ClipInfo>;
}

/**
 * Clip sets are glbs of in-place clips for one skeleton, each with a JSON sidecar of
 * per-clip ground speeds. tools/rig/rocketbox.py writes them.
 */
export function listClipSets(animationsRoot: string): ClipSetSource[] {
  const out: ClipSetSource[] = [];
  for (const folder of readdirSync(animationsRoot, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const dir = join(animationsRoot, folder.name);
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.glb')) continue;
      const sidecar = join(dir, name.replace(/\.glb$/, '.json'));
      if (!existsSync(sidecar)) continue;
      out.push({ id: `${folder.name}/${name.replace(/\.glb$/, '')}`, glb: join(dir, name), clips: JSON.parse(readFileSync(sidecar, 'utf8')) as Record<string, ClipInfo> });
    }
  }
  return out;
}

export function clipSetKey(set: ClipSetSource, version: number): string {
  return createHash('sha256').update(readFileSync(set.glb)).update(JSON.stringify(set.clips)).update(`v${version}`).digest('hex');
}

/** Drops redundant keyframes and meshopt-compresses the animation data. */
export async function buildClipSet(io: NodeIO, set: ClipSetSource): Promise<Uint8Array> {
  const doc = await io.read(set.glb);
  const grounded = GROUNDED_SETS[set.id];
  if (grounded) groundClips(doc, grounded);
  await doc.transform(resample({ tolerance: 1e-3 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  return io.writeBinary(doc);
}
