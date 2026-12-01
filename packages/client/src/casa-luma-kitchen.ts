import * as THREE from 'three/webgpu';
import { CASA_GROUND, KITCHEN_STOOLS } from '@game/shared';
import { MergeBuilder, metreCylinder } from './interior-kit';

/**
 * Casa Luma's kitchen, dressed (the solid shell is shared/estates/casa-luma.ts: the counter run, the tall bank, the
 * waterfall island, the floor and the ceiling panel). Handle-less cabinetry shown by its shadow gaps, a hob and hood
 * set in a travertine panel, a sink with its tap, a built-in fridge and a lit wine fridge, open shelves of styled
 * objects, three brass pendants over the island, designer stools, fruit, bottles and herbs.
 *
 * Everything merges into the house's per-material meshes through the house's MergeBuilder; the five materials
 * the kitchen adds (brass, brushed steel, bottle glass, fruit and a constant warm glow) are the only extra draws.
 */

export interface KitchenMaterials {
  walnut: THREE.Material;
  marble: THREE.Material;
  /** Dark metal: the shadow gaps between doors, the hob's glass. */
  frame: THREE.Material;
  linen: THREE.Material;
  leather: THREE.Material;
  hedge: THREE.Material;
  glass: THREE.Material;
  brass: THREE.Material;
  steel: THREE.Material;
  bottle: THREE.Material;
  fruit: THREE.Material;
  /** Warm light that glows by day and night (LED strips, the wine fridge, the pendants' undersides). */
  warm: THREE.Material;
}

const sphere = (r: number) => new THREE.SphereGeometry(r, 10, 8);

export function drawKitchen(b: MergeBuilder, M: KitchenMaterials, ceiling: number): void {
  const N = CASA_GROUND.north + 0.18;
  const box = (mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) =>
    b.slab(mat, Math.abs(x1 - x0), y0, y1, Math.abs(z1 - z0), (x0 + x1) / 2, (z0 + z1) / 2);
  const cyl = (mat: THREE.Material, r: number, h: number, x: number, y: number, z: number) => b.cyl(mat, r, r, h, x, y, z, 14);
  const ball = (mat: THREE.Material, r: number, x: number, y: number, z: number) => b.add(mat, sphere(r), x, y, z);
  /** A wine or oil bottle: body, shoulder and neck, standing on y. */
  const bottle = (x: number, y: number, z: number, r: number, h: number, mat = M.bottle) => {
    b.cyl(mat, r, r, h * 0.62, x, y, z, 12);
    b.cyl(mat, r * 0.36, r, h * 0.12, x, y + h * 0.62, z, 12);
    b.cyl(mat, r * 0.36, r * 0.36, h * 0.26, x, y + h * 0.74, z, 10);
    b.cyl(M.brass, r * 0.4, r * 0.4, 0.012, x, y + h - 0.006, z, 10);
  };
  const T = 0.94; // the counter's top

  // ---- The counter run: shadow gaps for handle-less doors and drawers, a dark plinth --------------------------------
  const face = N + 0.67;
  box(M.frame, -61.6, -51.4, face, face + 0.006, 0, 0.09);
  for (let x = -61.0; x < -51.5; x += 0.6) if (x < -57.45 || x > -55.55) box(M.frame, x, x + 0.012, face, face + 0.005, 0.1, 0.86);
  for (const [x0, x1] of [[-61.6, -57.45], [-55.55, -51.4]] as const) box(M.frame, x0, x1, face, face + 0.005, 0.6, 0.612);
  // The range: a steel oven door under the hob (a groove along its top instead of a handle), the glass hob and its pot.
  box(M.steel, -57.45, -55.55, face, face + 0.012, 0.1, 0.86);
  box(M.frame, -57.45, -55.55, face + 0.012, face + 0.018, 0.78, 0.792);
  box(M.frame, -57.25, -55.75, N + 0.05, N + 0.5, T + 0.001, T + 0.008);
  for (const [x, z] of [[-56.95, N + 0.18], [-56.05, N + 0.18], [-56.95, N + 0.38], [-56.05, N + 0.38]] as const) {
    b.cyl(M.steel, 0.075, 0.075, 0.003, x, T + 0.008, z, 16);
  }
  cyl(M.brass, 0.11, 0.12, -56.95, T + 0.008, N + 0.2);
  cyl(M.brass, 0.115, 0.014, -56.95, T + 0.128, N + 0.2);
  // The hood: a canopy and a chimney to the ceiling, with its LED under the lip.
  box(M.steel, -57.5, -55.5, N, N + 0.62, 1.62, 1.74);
  box(M.steel, -57.3, -55.7, N, N + 0.4, 1.74, 2.05);
  box(M.steel, -56.95, -56.05, N, N + 0.3, 2.05, ceiling);
  box(M.warm, -57.3, -55.7, N + 0.2, N + 0.42, 1.615, 1.62);
  // The sink: a dark basin let into the marble, a brass tap with its lever, a soap bottle.
  box(M.frame, -60.85, -59.65, N + 0.07, N + 0.47, T + 0.001, T + 0.008);
  cyl(M.brass, 0.02, 0.3, -60.25, T + 0.008, N + 0.04);
  b.add(M.brass, metreCylinder(0.014, 0.014, 0.24, 8), -60.25, T + 0.308, N + 0.15, 0, Math.PI / 2);
  b.add(M.brass, metreCylinder(0.011, 0.011, 0.1, 8), -60.18, T + 0.22, N + 0.04, 0, 0, Math.PI / 2);
  cyl(M.linen, 0.035, 0.17, -59.45, T + 0.008, N + 0.1);
  // On the counter east of the range: an espresso machine, a board with lemons, olive oil and a pepper mill.
  box(M.steel, -53.2, -52.45, N + 0.08, N + 0.45, T + 0.008, T + 0.3);
  box(M.frame, -53.2, -52.45, N + 0.08, N + 0.45, T + 0.3, T + 0.32);
  box(M.frame, -53.05, -52.6, N + 0.45, N + 0.5, T + 0.12, T + 0.2);
  cyl(M.linen, 0.035, 0.05, -52.82, T + 0.008, N + 0.55);
  box(M.leather, -54.7, -53.9, N + 0.12, N + 0.45, T + 0.008, T + 0.03);
  for (const [x, z] of [[-54.55, 0.2], [-54.35, 0.32], [-54.2, 0.2]] as const) ball(M.fruit, 0.045, x, T + 0.075, N + z);
  bottle(-55.0, T + 0.008, N + 0.1, 0.034, 0.3);
  cyl(M.walnut, 0.03, 0.22, -55.2, T + 0.008, N + 0.12);
  // Herbs by the sink: three terracotta-brown pots with their greenery.
  for (const x of [-59.0, -58.68, -58.36]) {
    b.cyl(M.leather, 0.04, 0.052, 0.085, x, T + 0.008, N + 0.15, 10);
    ball(M.hedge, 0.065, x, T + 0.15, N + 0.15);
  }

  // ---- Open shelves in front of the ribbon window, with styled objects -----------------------------------------------
  for (const [x0, x1, shelves] of [[-61.15, -58.35, [1.5, 1.88]], [-54.75, -51.6, [1.5, 1.88]]] as const) {
    for (const y of shelves) {
      box(M.walnut, x0, x1, N, N + 0.28, y, y + 0.04);
      box(M.warm, x0 + 0.1, x1 - 0.1, N + 0.18, N + 0.22, y - 0.01, y);
    }
  }
  // Left, lower: a stack of books, a vase with a branch, a white bowl. Upper: bottles, a tall vase.
  for (const [i, c] of [M.linen, M.leather, M.linen].entries()) box(c, -60.9, -60.55, N + 0.04, N + 0.24, 1.54 + i * 0.04, 1.58 + i * 0.04);
  cyl(M.brass, 0.05, 0.2, -60.2, 1.54, N + 0.14);
  ball(M.hedge, 0.1, -60.2, 1.84, N + 0.14);
  b.add(M.linen, metreCylinder(0.06, 0.13, 0.08, 14), -59.4, 1.58, N + 0.14);
  ball(M.fruit, 0.04, -59.42, 1.65, N + 0.14);
  bottle(-60.8, 1.92, N + 0.14, 0.04, 0.3);
  bottle(-60.55, 1.92, N + 0.14, 0.035, 0.26, M.linen);
  cyl(M.linen, 0.07, 0.34, -59.7, 1.92, N + 0.14);
  cyl(M.brass, 0.055, 0.12, -59.1, 1.92, N + 0.14);
  // Right: a lantern of books and ceramics on the lower shelf, a row of glasses-in-stacks on the upper.
  for (const [i, c] of [M.leather, M.linen, M.leather, M.linen].entries()) box(c, -54.5, -54.1, N + 0.04, N + 0.24, 1.54 + i * 0.04, 1.58 + i * 0.04);
  b.add(M.linen, metreCylinder(0.08, 0.17, 0.1, 14), -53.5, 1.54, N + 0.14);
  ball(M.fruit, 0.045, -53.52, 1.67, N + 0.14);
  ball(M.fruit, 0.045, -53.45, 1.66, N + 0.2);
  cyl(M.brass, 0.06, 0.28, -52.9, 1.54, N + 0.14);
  ball(M.hedge, 0.14, -52.9, 1.94, N + 0.14);
  for (const x of [-54.5, -54.3, -54.1]) bottle(x, 1.92, N + 0.14, 0.036, 0.28);
  cyl(M.linen, 0.07, 0.16, -53.6, 1.92, N + 0.14);
  cyl(M.brass, 0.07, 0.06, -53.2, 1.92, N + 0.14);

  // ---- The tall bank: a built-in fridge, a lit wine fridge (its face is x = -51.4) --------------------------------------
  const fx = -51.4;
  const fb = (mat: THREE.Material, z0: number, z1: number, y0: number, y1: number, out = 0.008) => box(mat, fx - out, fx, z0, z1, y0, y1);
  fb(M.steel, N, -411.1, 0.05, 2.45);
  fb(M.frame, -411.97, -411.95, 0.05, 2.45, 0.012);
  fb(M.frame, N, -411.1, 0.66, 0.672, 0.012);
  fb(M.frame, N, -411.1, 2.45, 2.47, 0.012);
  fb(M.frame, -411.1, -409.6, 0, 0.05);
  fb(M.frame, -411.05, -409.65, 0.05, 1.55, 0.01);
  fb(M.warm, -411.03, -409.67, 0.07, 1.53, 0.016);
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 8; c++) {
      b.add(M.bottle, metreCylinder(0.0345, 0.0345, 0.02, 10), fx - 0.026, 0.19 + r * 0.275, -410.95 + c * 0.17, 0, 0, Math.PI / 2);
    }
  }
  for (let r = 1; r < 5; r++) fb(M.frame, -411.05, -409.65, 0.05 + r * 0.275 + 0.0, 0.05 + r * 0.275 + 0.014, 0.02);
  box(M.glass, fx - 0.04, fx - 0.038, -411.05, -409.65, 0.05, 1.55);
  fb(M.frame, -411.1, -409.6, 1.55, 1.562, 0.012);
  for (const z of [-410.7, -410.3, -409.9]) fb(M.frame, z, z + 0.012, 1.562, 2.58, 0.01);

  // ---- The island: shadow gaps on the stool side, a dark plinth, warm light under the overhang -------------------------
  const iz = -408.7;
  box(M.frame, -58.6, -54.2, iz - 0.006, iz, 0, 0.08);
  for (const x of [-57.5, -56.4, -55.3]) box(M.frame, x, x + 0.012, iz - 0.005, iz, 0.1, 0.88);
  box(M.frame, -58.6, -54.2, iz - 0.005, iz, 0.6, 0.612);
  box(M.warm, -58.55, -54.25, iz - 0.28, iz - 0.02, 0.885, 0.9);
  // On the island: a bowl of fruit, a brass vase with a branch, a pair of books under a decanter.
  b.add(M.linen, metreCylinder(0.09, 0.2, 0.1, 18), -55.2, 0.98 + 0.05, -409.45);
  const piled: [number, number, number, number][] = [[-0.07, 0, -0.04, 0.05], [0.06, 0, -0.03, 0.05], [0, 0, 0.07, 0.05], [-0.02, 0.07, 0, 0.05], [0.05, 0.065, 0.04, 0.045]];
  for (const [dx, dy, dz, r] of piled) ball(M.fruit, r, -55.2 + dx, 1.12 + dy, -409.45 + dz);
  cyl(M.brass, 0.08, 0.42, -58.3, 0.98, -409.6);
  for (const [dx, dy, dz] of [[0, 0.5, 0], [0.12, 0.42, 0.06], [-0.1, 0.4, -0.05]] as const) ball(M.hedge, 0.14, -58.3 + dx, 0.98 + dy, -409.6 + dz);
  box(M.leather, -57.2, -56.7, -409.7, -409.3, 0.98, 1.015);
  box(M.linen, -57.17, -56.73, -409.67, -409.33, 1.015, 1.05);
  cyl(M.bottle, 0.07, 0.26, -56.95, 1.05, -409.5);
  cyl(M.bottle, 0.025, 0.1, -56.95, 1.31, -409.5);

  // ---- Pendants over the island: brass drums on slim cords, glowing from within ------------------------------------------
  for (const x of [-58.0, -56.4, -54.8]) {
    const z = -409.4;
    cyl(M.frame, 0.006, ceiling - 2.4, x, 2.4, z);
    cyl(M.brass, 0.05, 0.025, x, ceiling - 0.025, z);
    b.cyl(M.brass, 0.1, 0.18, 0.28, x, 2.1, z, 18);
    box(M.warm, x - 0.17, x + 0.17, z - 0.17, z + 0.17, 2.095, 2.105);
  }

  // ---- Designer stools: a brass pedestal and foot ring, a leather seat with a cream cushion ------------------------------
  const ring = new THREE.TorusGeometry(0.17, 0.011, 8, 24);
  for (const x of KITCHEN_STOOLS) {
    const z = -407.95;
    cyl(M.brass, 0.2, 0.02, x, 0, z);
    cyl(M.brass, 0.028, 0.6, x, 0.02, z);
    b.add(M.brass, ring.clone(), x, 0.28, z, 0, Math.PI / 2);
    cyl(M.walnut, 0.225, 0.07, x, 0.6, z);
    cyl(M.leather, 0.2, 0.06, x, 0.67, z);
  }
  ring.dispose();
}
