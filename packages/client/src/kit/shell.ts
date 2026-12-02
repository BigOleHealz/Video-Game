import type { BlockLayout, Footprint } from '@game/shared';
import { hexToLinear } from './assemble';
import { planBuilding, storeys, styleFor } from './plan';

/**
 * The far level of detail for kit buildings: each building as one box (walls and roof, ten
 * triangles) that keeps its silhouette and colour, with windows, floors and storefronts painted in
 * the shader from per-vertex numbers. Past the LOD distance a facade module is a few pixels tall,
 * so the shell reads the same as the kit at a thousandth of the triangles and casts the same shadow.
 */
export interface ShellGeometry {
  position: Float32Array;
  normal: Float32Array;
  /** Metres along the facade from its corner, and height. */
  uv: Float32Array;
  /** Stucco tint, linear. */
  color: Float32Array;
  /** Ground-floor height, floor height, roof height, and glass (1) or punched (0) windows plus a seed in the fraction. */
  shell: Float32Array;
  index: Uint32Array;
}

function seed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 997) / 1000;
}

/**
 * `slices`: buildings drawn only between two heights (a damaged tower: its solid lower storeys here, its upper floors
 * cut into chunks elsewhere). Windows and floors stay painted where the whole building's would be.
 */
export function shellGeometry(layout: BlockLayout, buildings: readonly Footprint[], slices?: ReadonlyMap<string, readonly [number, number]>): ShellGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const shell: number[] = [];
  const idx: number[] = [];
  for (const b of buildings) {
    const { x, z, w, d } = b;
    const s = storeys(b.h);
    // The tint the kit gives this building: the first placement carries it.
    const tint = planBuilding(b, layout)[0]?.tint ?? 0xe9e6df;
    const [r, g, bl] = hexToLinear(tint);
    const glass = styleFor(b) === 'glass' ? 1 : 0;
    const info = [s.ground, s.floorHeight, s.roof, glass + seed(b.id)];
    const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
    const quad = (corners: [number, number, number, number, number][], n: [number, number, number]) => {
      const base = pos.length / 3;
      for (const [x, y, z, u, v] of corners) {
        pos.push(x, y, z);
        nrm.push(...n);
        uv.push(u, v);
        col.push(r, g, bl);
        shell.push(...info);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const [y0, y1] = slices?.get(b.id) ?? [0, b.h];
    // Walls, counter-clockwise seen from outside; u runs along each facade from its left corner, v is the height.
    quad([[x1, y0, z0, 0, y0], [x0, y0, z0, w, y0], [x0, y1, z0, w, y1], [x1, y1, z0, 0, y1]], [0, 0, -1]);
    quad([[x0, y0, z1, 0, y0], [x1, y0, z1, w, y0], [x1, y1, z1, w, y1], [x0, y1, z1, 0, y1]], [0, 0, 1]);
    quad([[x1, y0, z1, 0, y0], [x1, y0, z0, d, y0], [x1, y1, z0, d, y1], [x1, y1, z1, 0, y1]], [1, 0, 0]);
    quad([[x0, y0, z0, 0, y0], [x0, y0, z1, d, y0], [x0, y1, z1, d, y1], [x0, y1, z0, 0, y1]], [-1, 0, 0]);
    quad([[x0, y1, z1, x0, z1], [x1, y1, z1, x1, z1], [x1, y1, z0, x1, z0], [x0, y1, z0, x0, z0]], [0, 1, 0]);
  }
  return {
    position: new Float32Array(pos),
    normal: new Float32Array(nrm),
    uv: new Float32Array(uv),
    color: new Float32Array(col),
    shell: new Float32Array(shell),
    index: new Uint32Array(idx),
  };
}

/** Which level a cell shows at `distance`, with a band either side of the switch so it doesn't flicker. */
export function lodLevel(current: 0 | 1, distance: number, switchAt: number, band = 8): 0 | 1 {
  if (current === 0 && distance > switchAt + band) return 1;
  if (current === 1 && distance < switchAt - band) return 0;
  return current;
}
