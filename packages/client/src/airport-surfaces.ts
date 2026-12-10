import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { metreUvs } from './block-view';

/**
 * Real surfaces for the brother's airport buildings (docs/PLAN.md "Port the brother's airport...", phase 1 polish).
 * His views build every part as a vertex-coloured box on one flat material; given these, a view hands the parts of a
 * few of its colours to the kit's textured materials instead (concrete for the tower and the terminal's walls, the
 * kit's reflective glass for every pane, honed tile for the terminal's floor), and the hangars' steel to a corrugated
 * cladding. No new texture: the kit's sets are already loaded for the city, and the corrugation is base-view.ts's.
 */
export interface AirportSurfaces {
  glass: THREE.Material;
  concrete: THREE.Material;
  /** Painted plaster with vertex colours on (the kit's room material): interior walls and ceilings. */
  plaster: THREE.Material;
  /** Honed tile with vertex colours on (the kit's room material): the terminal's floor. */
  tile: THREE.Material;
  /** Corrugated sheet steel with vertex colours on: the hangars' walls and roofs. */
  cladding: THREE.Material;
}

type Rgb = readonly [number, number, number];
/** A hex colour as paint() (rental-shack-view.ts) writes it: linear. */
const linear = (c: number): Rgb => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map((v) => v ** 2.2) as unknown as Rgb;

/** The vertex colour a painted part carries (its first vertex's: paint() colours a part all one colour). */
function colourOf(g: THREE.BufferGeometry): Rgb | null {
  const c = g.getAttribute('color');
  return c ? [c.getX(0), c.getY(0), c.getZ(0)] : null;
}

/**
 * Sorts painted parts by colour into the named surfaces (`rest` for every colour not listed). Parts going to a
 * textured surface get UVs in world metres (block-view.ts metreUvs), so a texture tiles at its real size.
 */
export function sortParts(parts: readonly THREE.BufferGeometry[], surfaces: readonly (readonly [key: string, colours: readonly number[], metres: boolean])[]): Map<string, THREE.BufferGeometry[]> {
  const out = new Map<string, THREE.BufferGeometry[]>();
  const keys = surfaces.map(([key, colours, metres]) => ({ key, colours: colours.map(linear), metres }));
  for (const p of parts) {
    const c = colourOf(p);
    const hit = c ? keys.find((k) => k.colours.some((q) => Math.abs(q[0] - c[0]) < 1e-4 && Math.abs(q[1] - c[1]) < 1e-4 && Math.abs(q[2] - c[2]) < 1e-4)) : undefined;
    const key = hit?.key ?? 'rest';
    const g = hit?.metres ? metreUvs(p) : p;
    out.set(key, [...(out.get(key) ?? []), g]);
  }
  return out;
}

/** One mesh per sorted surface: the listed ones on their materials, `rest` on `restMaterial`. Disposes the parts. */
export function surfaceMeshes(sorted: Map<string, THREE.BufferGeometry[]>, materials: Record<string, THREE.Material>, restMaterial: THREE.Material, name: string, shadows: boolean): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const [key, list] of sorted) {
    if (!list.length) continue;
    const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
    for (const g of list) g.dispose();
    const mesh = new THREE.Mesh(merged, materials[key] ?? restMaterial);
    mesh.name = `${name}-${key}`;
    mesh.castShadow = shadows && key !== 'glass';
    mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}
