import type { Document, Transform } from '@gltf-transform/core';
import { compactPrimitive } from '@gltf-transform/functions';
import type { MeshoptSimplifier as Simplifier } from 'meshoptimizer';

/**
 * Models whose regular LODs stall, and the fraction of the source's triangles their extra far LOD keeps. The SS Minnow's
 * hull is dozens of separate parts with seams on every edge: the edge-collapsing simplifier stops at 30% of its 187k
 * triangles whatever ratio it's asked for, so a marina of moored cruisers was ~57k triangles each on Low. The far LOD is
 * sloppy simplified (vertices clustered on a grid, seams ignored): fine for a hull seen from across the marina. Turtle
 * Rocks' scanned battery and gun stall the same way on their thousands of UV islands.
 */
export const FAR_LODS: Readonly<Record<string, number>> = { 'ss-minnow-iii': 0.1, submarine: 0.08, destroyer: 0.04, 'cays/coastal-battery': 0.12 };

/**
 * Sloppy simplification of every indexed triangle primitive to `ratio` of its triangles (meshopt simplifySloppy), then
 * drops the vertices nothing references. A primitive that would vanish keeps its own triangles.
 */
export function sloppySimplify(simplifier: typeof Simplifier, ratio: number, error = 0.02): Transform {
  return (doc: Document): void => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const indices = prim.getIndices();
        const position = prim.getAttribute('POSITION');
        if (!indices || !position || prim.getMode() !== 4) continue;
        const source = Uint32Array.from(indices.getArray()!);
        const target = Math.max(3, Math.floor((source.length * ratio) / 3) * 3);
        const [out] = simplifier.simplifySloppy(source, Float32Array.from(position.getArray()!), 3, null, target, error);
        if (out.length < 3 || out.length >= source.length) continue;
        indices.setArray(out.slice());
        compactPrimitive(prim);
      }
    }
  };
}
