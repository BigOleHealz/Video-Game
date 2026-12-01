import * as THREE from 'three/webgpu';
import { KITCHEN_LANTERN_H, KITCHEN_LANTERN_Y, MARE_KITCHEN as K, MARE_LEVELS } from '@game/shared';
import { MergeBuilder, metreCylinder } from './interior-kit';

/**
 * Palazzo Mare's kitchen, dressed (shared/estates/palazzo-mare.ts MARE_KITCHEN holds the plan and the colliders). A
 * Riviera kitchen in the house's own language, set apart from Casa Luma's handle-less walnut: inset panelled cabinetry
 * painted the shutters' green with unlacquered brass knobs and latches, glass-fronted uppers showing white china, a
 * cream enamel French range with brass rails under a plaster hood and travertine mantel, a glazed zellige backsplash,
 * a cream and charcoal stone checker floor, a cream island with turned legs and a brass bridge tap, a plate dresser and
 * styling: copper pans, lemons, herbs, olive oil, cookbooks.
 *
 * It all merges per material into the interior's group (built only when you're near the house). The stools, the
 * lanterns and the breakfast table are models drawn elsewhere (the stools are knockable seats).
 */

export interface PalazzoKitchenMaterials {
  /** Painted cabinetry (the shutters' green), the island's cream paint and the range's cream enamel. */
  paint: THREE.Material;
  ivory: THREE.Material;
  enamel: THREE.Material;
  brass: THREE.Material;
  copper: THREE.Material;
  zellige: THREE.Material;
  marble: THREE.Material;
  /** The checker floor's cream and near-black stone, honed and warm (the polished house marble reads blue). */
  floorLight: THREE.Material;
  floorDark: THREE.Material;
  plaster: THREE.Material;
  travertine: THREE.Material;
  glass: THREE.Material;
  /** White china, linen, the inside of the glass cabinets. */
  china: THREE.Material;
  /** Dark iron: shadow gaps, the range's top and grates, the lanterns' chains. */
  iron: THREE.Material;
  walnut: THREE.Material;
  hedge: THREE.Material;
  terracotta: THREE.Material;
  lemon: THREE.Material;
  bottle: THREE.Material;
  /** Warm light that glows by day and night (the strip under the uppers, the hood's lamps). */
  glow: THREE.Material;
}

const sphere = (r: number) => new THREE.SphereGeometry(r, 10, 8);

/** A merge builder that leaves out some materials and draws others in a stand-in (the Low tier: eight fewer draws). */
class SkipBuilder extends MergeBuilder {
  constructor(
    private readonly skip: ReadonlySet<THREE.Material>,
    private readonly swap: ReadonlyMap<THREE.Material, THREE.Material>,
  ) {
    super();
  }

  override add(material: THREE.Material, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0): void {
    if (this.skip.has(material)) g.dispose();
    else super.add(this.swap.get(material) ?? material, g, x, y, z, yaw, pitch, roll);
  }
}

/**
 * The builder to draw the kitchen into: everything, or on a lean tier everything but the small styling (lemons, oil,
 * copper, herb pots, the glass doors and jars, the light strips), which costs a draw per finish for very little.
 */
export function kitchenBuilder(M: PalazzoKitchenMaterials, lean: boolean): MergeBuilder {
  return lean ? new SkipBuilder(new Set([M.lemon, M.bottle, M.copper, M.terracotta, M.hedge, M.glow, M.glass]), new Map([[M.zellige, M.china]])) : new MergeBuilder();
}

/** A box from (x0, y0, z0) to (x1, y1, z1), with the merge builder's metre UVs. */
type Box = (mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => void;

export function drawPalazzoKitchen(b: MergeBuilder, M: PalazzoKitchenMaterials): void {
  const box: Box = (mat, x0, x1, z0, z1, y0, y1) => b.slab(mat, Math.abs(x1 - x0), Math.min(y0, y1), Math.max(y0, y1), Math.abs(z1 - z0), (x0 + x1) / 2, (z0 + z1) / 2);
  const cyl = (mat: THREE.Material, r: number, h: number, x: number, y: number, z: number, seg = 14) => b.cyl(mat, r, r, h, x, y, z, seg);
  const ball = (mat: THREE.Material, r: number, x: number, y: number, z: number) => b.add(mat, sphere(r), x, y, z);
  /** A rod along x (`alongX`) or z, centred at (x, y, z). */
  const rod = (mat: THREE.Material, r: number, len: number, x: number, y: number, z: number, alongX: boolean) =>
    b.add(mat, metreCylinder(r, r, len, 10), x, y, z, 0, alongX ? 0 : Math.PI / 2, alongX ? Math.PI / 2 : 0);
  /** A knob sticking out along +x or -x (`out`) from a face at x. */
  const knob = (x: number, y: number, z: number, out: 1 | -1, alongX = true) => {
    if (alongX) {
      b.add(M.brass, metreCylinder(0.008, 0.008, 0.03, 8), x + out * 0.015, y, z, 0, 0, Math.PI / 2);
      ball(M.brass, 0.019, x + out * 0.04, y, z);
    } else {
      b.add(M.brass, metreCylinder(0.008, 0.008, 0.03, 8), x, y, z + out * 0.015, 0, Math.PI / 2, 0);
      ball(M.brass, 0.019, x, y, z + out * 0.04);
    }
  };

  /**
   * A cabinet front on a face: `along` runs the doors along z (a face looking along x) or along x. `at` is the face's
   * plane and `out` the way it looks. Each bay gets a shadow gap at its edges and an inset raised panel; `drawer` adds
   * a drawer across its top with a brass cup pull, `knobs` a knob by the meeting stiles.
   */
  const front = (
    mat: THREE.Material,
    alongZ: boolean,
    at: number,
    out: 1 | -1,
    bays: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
    o: { drawer?: boolean; knobs?: boolean } = {},
  ) => {
    const slab = (m: THREE.Material, a0: number, a1: number, b0: number, b1: number, d0: number, d1: number) => {
      const [p, q] = [at + out * d0, at + out * d1];
      if (alongZ) box(m, p, q, a0, a1, b0, b1);
      else box(m, a0, a1, p, q, b0, b1);
    };
    for (const [a0, a1] of bays) {
      slab(M.iron, a0, a0 + 0.006, y0, y1, 0, 0.004);
      slab(M.iron, a1 - 0.006, a1, y0, y1, 0, 0.004);
      let top = y1;
      if (o.drawer) {
        const dy = y1 - 0.17;
        slab(M.iron, a0, a1, dy - 0.006, dy, 0, 0.004);
        slab(mat, a0 + 0.06, a1 - 0.06, dy + 0.04, y1 - 0.04, 0, 0.012);
        // A brass cup pull in the drawer's middle.
        const mid = (a0 + a1) / 2;
        slab(M.brass, mid - 0.055, mid + 0.055, dy + 0.065, dy + 0.095, 0.012, 0.03);
        top = dy - 0.006;
      }
      // The door's raised panel, with a bead round it.
      slab(mat, a0 + 0.07, a1 - 0.07, y0 + 0.07, top - 0.07, 0, 0.016);
      slab(mat, a0 + 0.1, a1 - 0.1, y0 + 0.1, top - 0.1, 0.016, 0.024);
      if (o.knobs !== false) {
        const [kx, kz] = alongZ ? [at, a1 - 0.06] : [a1 - 0.06, at];
        const ky = o.drawer ? top - 0.12 : y0 + (top - y0) * (y0 > 1 ? 0.15 : 0.85);
        knob(kx, ky, kz, out, alongZ);
      }
    }
  };
  /** Splits [a, b] into `n` equal bays. */
  const bays = (a: number, b: number, n: number): [number, number][] => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]);

  const W = K.west;
  const F = K.face;
  const T = K.top;
  const R = K.range;
  const C = MARE_LEVELS.groundCeiling;
  const rz = (R.north + R.south) / 2;

  // ---- The floor: black and cream marble in a 60 cm checker, set just over the house's own marble -------------------
  const tile = 0.6;
  for (let i = 0; K.west + i * tile < K.east; i++) {
    for (let j = 0; K.north + j * tile < K.south; j++) {
      const x0 = K.west + i * tile;
      const z0 = K.north + j * tile;
      box((i + j) % 2 ? M.floorDark : M.floorLight, x0, Math.min(x0 + tile, K.east), z0, Math.min(z0 + tile, K.south), 0.02, 0.027);
    }
  }

  // ---- The west run: base cabinets either side of the range, a marble top with a bullnose ----------------------------
  const runN = K.fridge.south;
  const runS = K.pantry.north;
  for (const [a, c] of [[runN, R.north], [R.south, runS]] as const) {
    box(M.paint, W, F, a, c, 0.1, T - 0.04);
    box(M.iron, W, F - 0.07, a, c, 0, 0.1);
    front(M.paint, true, F, 1, bays(a, c, 2), 0.1, T - 0.04, { drawer: true });
    box(M.marble, W, F + 0.03, a, c, T - 0.04, T);
    rod(M.marble, 0.02, Math.abs(c - a), F + 0.03, T - 0.02, (a + c) / 2, false);
  }
  // Backsplash: glazed cream zellige from the counter to the uppers, and up to the mantel behind the range.
  box(M.zellige, W, W + 0.012, runN, runS, T, 1.5);
  box(M.zellige, W, W + 0.012, R.north - 0.3, R.south + 0.3, 1.5, 1.78);
  // A brass pot filler on the wall over the range, folded back.
  cyl(M.brass, 0.022, 0.05, W + 0.04, 1.42, rz - 0.35);
  rod(M.brass, 0.012, 0.28, W + 0.16, 1.47, rz - 0.35, true);
  rod(M.brass, 0.012, 0.22, W + 0.3, 1.47, rz - 0.24, false);
  cyl(M.brass, 0.012, 0.07, W + 0.3, 1.4, rz - 0.13);

  // ---- The range: a cream enamel French range with two ovens, brass rails and knobs, a black top with five burners ---
  const rf = F + 0.06;
  box(M.iron, W, rf - 0.08, R.north, R.south, 0, 0.1);
  box(M.enamel, W, rf, R.north, R.south, 0.1, 0.9);
  box(M.iron, W, rf + 0.01, R.north, R.south, 0.9, 0.95);
  // The control fascia with six knobs, and a brass towel rail along the front on stand-offs.
  box(M.brass, rf, rf + 0.006, R.north + 0.03, R.south - 0.03, 0.885, 0.895);
  for (let i = 0; i < 6; i++) knob(rf, 0.84, R.north + 0.16 + i * 0.236, 1);
  rod(M.brass, 0.013, R.south - R.north - 0.1, rf + 0.08, 0.76, rz, false);
  for (const z of [R.north + 0.09, R.south - 0.09]) rod(M.brass, 0.009, 0.08, rf + 0.04, 0.76, z, true);
  // Two oven doors in brass frames, each with a window and its handle on the rail.
  for (const [a, c] of [[R.north + 0.05, rz - 0.02], [rz + 0.02, R.south - 0.05]] as const) {
    box(M.enamel, rf, rf + 0.02, a, c, 0.16, 0.72);
    box(M.brass, rf + 0.02, rf + 0.026, a + 0.02, c - 0.02, 0.69, 0.7);
    box(M.brass, rf + 0.02, rf + 0.026, a + 0.02, c - 0.02, 0.18, 0.19);
    box(M.iron, rf + 0.02, rf + 0.024, a + 0.12, c - 0.12, 0.34, 0.58);
    box(M.brass, rf + 0.024, rf + 0.028, a + 0.11, c - 0.11, 0.33, 0.34);
    box(M.brass, rf + 0.024, rf + 0.028, a + 0.11, c - 0.11, 0.58, 0.59);
  }
  // Five burners in cast-iron grates, a copper stockpot and a brass sauté pan on them.
  for (const [dz, dx, r] of [[-0.45, 0.2, 0.09], [-0.45, 0.48, 0.11], [0, 0.34, 0.14], [0.45, 0.2, 0.09], [0.45, 0.48, 0.11]] as const) {
    cyl(M.iron, r, 0.03, W + dx, 0.95, rz + dz, 16);
    cyl(M.brass, r * 0.45, 0.012, W + dx, 0.98, rz + dz, 12);
  }
  b.add(M.copper, metreCylinder(0.15, 0.14, 0.24, 20), W + 0.34, 0.98 + 0.12, rz);
  cyl(M.iron, 0.152, 0.012, W + 0.34, 1.22, rz, 20);
  rod(M.brass, 0.012, 0.08, W + 0.34, 1.16, rz - 0.18, false);
  rod(M.brass, 0.012, 0.08, W + 0.34, 1.16, rz + 0.18, false);
  b.add(M.copper, metreCylinder(0.12, 0.11, 0.06, 20), W + 0.48, 0.98 + 0.03, rz + 0.45);
  rod(M.brass, 0.01, 0.28, W + 0.48 + 0.24, 1.03, rz + 0.45, true);

  // ---- The hood: a plaster canopy on a travertine mantel, tapering to a chimney breast up to the ceiling ------------
  const hn = R.north - 0.25;
  const hs = R.south + 0.25;
  box(M.plaster, W, W + 0.62, hn, hs, 1.6, 1.78);
  box(M.brass, W + 0.62, W + 0.626, hn, hs, 1.64, 1.66);
  box(M.plaster, W + 0.62, W + 0.626, hn, hs, 1.6, 1.64);
  box(M.iron, W + 0.05, W + 0.6, hn + 0.05, hs - 0.05, 1.598, 1.6);
  for (const z of [rz - 0.4, rz + 0.4]) cyl(M.glow, 0.05, 0.004, W + 0.34, 1.594, z, 14);
  box(M.travertine, W, W + 0.7, hn - 0.06, hs + 0.06, 1.78, 1.86);
  box(M.travertine, W, W + 0.66, hn - 0.03, hs + 0.03, 1.86, 1.89);
  b.add(M.plaster, frustum(W, W + 0.6, hn + 0.02, hs - 0.02, 1.89, W, W + 0.36, rz - 0.52, rz + 0.52, 2.95));
  box(M.plaster, W, W + 0.36, rz - 0.52, rz + 0.52, 2.95, C);
  // A travertine cornice band across the breast where the cabinets' crown runs.
  box(M.travertine, W, W + 0.4, rz - 0.56, rz + 0.56, K.tall, K.tall + 0.15);
  // On the mantel: a pair of white jugs and a little terracotta pot of rosemary.
  b.add(M.china, metreCylinder(0.045, 0.06, 0.2, 12), W + 0.3, 1.89 + 0.1, hn + 0.2);
  b.add(M.china, metreCylinder(0.04, 0.05, 0.16, 12), W + 0.3, 1.89 + 0.08, hn + 0.34);
  b.cyl(M.terracotta, 0.055, 0.045, 0.1, W + 0.3, 1.89, hs - 0.25, 12);
  ball(M.hedge, 0.08, W + 0.3, 2.05, hs - 0.25);

  // ---- Glass-fronted uppers either side of the hood, with white china on their shelves -------------------------------
  const ud = W + 0.36;
  const ub = 1.5;
  for (const [a, c] of [[runN, hn - 0.08], [hs + 0.08, runS]] as const) {
    // The carcass: sides, top, bottom, painted inside too so the white china stands out.
    box(M.paint, W, W + 0.02, a, c, ub, K.tall);
    box(M.paint, W, ud, a, a + 0.02, ub, K.tall);
    box(M.paint, W, ud, c - 0.02, c, ub, K.tall);
    box(M.paint, W, ud, a, c, ub, ub + 0.03);
    box(M.paint, W, ud, a, c, K.tall - 0.04, K.tall);
    box(M.glow, W + 0.2, W + 0.3, a + 0.05, c - 0.05, ub - 0.004, ub);
    // Two shelves of plates stood up, bowls stacked and a row of glasses.
    for (const sy of [2.0, 2.5]) {
      box(M.paint, W + 0.02, ud - 0.03, a + 0.02, c - 0.02, sy - 0.02, sy);
    }
    const plates = Math.floor((c - a - 0.1) / 0.12);
    for (let i = 0; i < plates; i++) b.add(M.china, metreCylinder(0.13, 0.13, 0.015, 18), W + 0.1, 2.0 + 0.14, a + 0.1 + i * 0.12, 0, 0, Math.PI / 2 - 0.12);
    for (let i = 0; i < 3; i++) {
      const z = a + 0.17 + i * ((c - a - 0.34) / 2);
      for (let k = 0; k < 3; k++) b.add(M.china, metreCylinder(0.09 - k * 0.006, 0.05, 0.05, 14), W + 0.18, ub + 0.03 + k * 0.045 + 0.025, z);
      cyl(M.glass, 0.035, 0.12, W + 0.2, 2.5, z + 0.1, 10);
      b.add(M.china, metreCylinder(0.06, 0.05, 0.16, 12), W + 0.16, 2.5 + 0.08, z - 0.05);
    }
    // The doors: painted frames and glazing bars round glass, a knob at the meeting stiles.
    const mid = (a + c) / 2;
    box(M.glass, ud - 0.01, ud - 0.004, a + 0.02, c - 0.02, ub + 0.03, K.tall - 0.04);
    for (const z of [a + 0.02, mid - 0.03, mid + 0.003, c - 0.07]) box(M.paint, ud - 0.02, ud + 0.004, z, z + 0.05, ub + 0.03, K.tall - 0.04);
    for (const y of [ub + 0.03, K.tall - 0.1]) box(M.paint, ud - 0.02, ud + 0.004, a + 0.02, c - 0.02, y, y + 0.07);
    for (const y of [2.0, 2.5]) box(M.paint, ud - 0.012, ud, a + 0.02, c - 0.02, y - 0.012, y + 0.012);
    for (const z of [(a + mid) / 2, (mid + c) / 2]) box(M.paint, ud - 0.012, ud, z - 0.01, z + 0.01, ub + 0.03, K.tall - 0.04);
    knob(ud + 0.004, ub + 0.25, mid - 0.06, 1);
    knob(ud + 0.004, ub + 0.25, mid + 0.06, 1);
  }

  // ---- The tall fridge and pantry: panelled, with brass ice-box latches; a crown along the whole run ---------------
  for (const [a, c, fridge] of [[K.fridge.north, K.fridge.south, true], [K.pantry.north, K.pantry.south, false]] as const) {
    box(M.paint, W, F, a, c, 0.1, K.tall);
    box(M.iron, W, F - 0.07, a, c, 0, 0.1);
    front(M.paint, true, F, 1, [[a, c]], 0.1, 1.9, { knobs: false });
    front(M.paint, true, F, 1, [[a, c]], 1.9, K.tall - 0.12, { knobs: false });
    box(M.iron, W, F + 0.004, a, c, 1.894, 1.9);
    // The latches: a brass plate and a lever on the opening side of each door.
    const lz = fridge ? c - 0.09 : a + 0.09;
    for (const y of [1.15, 2.15]) {
      box(M.brass, F + 0.024, F + 0.03, lz - 0.025, lz + 0.025, y - 0.09, y + 0.09);
      rod(M.brass, 0.012, 0.16, F + 0.06, y, lz, false);
      rod(M.brass, 0.009, 0.04, F + 0.04, y, lz + (fridge ? -0.05 : 0.05), true);
    }
  }
  // The crown moulding: a stepped cornice from the fridge to the pantry, broken by the chimney breast.
  for (const [a, c] of [[K.fridge.north, rz - 0.56], [rz + 0.56, K.pantry.south]] as const) {
    const lip = (z: number) => Math.max(K.north, Math.min(K.south, z));
    box(M.paint, W, F + 0.02, lip(a), lip(c), K.tall - 0.02, K.tall + 0.06);
    box(M.paint, W, F + 0.06, lip(a), lip(c), K.tall + 0.06, K.tall + 0.12);
    box(M.paint, W, F + 0.09, lip(a), lip(c), K.tall + 0.12, K.tall + 0.15);
  }
  // Over the uppers between the crown and the fridge's face: the uppers stand back, so a painted frieze closes the gap.
  for (const [a, c] of [[runN, hn - 0.08], [hs + 0.08, runS]] as const) box(M.paint, ud, F + 0.02, a, c, K.tall - 0.12, K.tall - 0.02);

  // ---- Styling on the run: a walnut board with a loaf and lemons, olive oil, a crock of spoons, herbs -----------------
  const n0 = runN;
  box(M.walnut, W + 0.05, W + 0.5, n0 + 0.15, n0 + 0.55, T, T + 0.025);
  b.add(M.terracotta, capsule(0.08, 0.2), W + 0.28, T + 0.08, n0 + 0.33, 0, Math.PI / 2, 0);
  for (const [dx, dz] of [[0.1, 0.5], [0.16, 0.44], [0.08, 0.42]] as const) ball(M.lemon, 0.04, W + dx + 0.3, T + 0.065, n0 + dz);
  bottle(b, M, W + 0.12, T, n0 + 0.75, 0.035, 0.32);
  bottle(b, M, W + 0.2, T, n0 + 0.82, 0.03, 0.26);
  b.cyl(M.china, 0.07, 0.06, 0.18, W + 0.2, T, n0 + 1.1, 14);
  for (const [dx, dz, lean] of [[0, 0, 0.1], [0.02, 0.03, -0.12], [-0.02, 0.02, 0.05]] as const) {
    b.add(M.walnut, metreCylinder(0.008, 0.008, 0.32, 6), W + 0.2 + dx, T + 0.3, n0 + 1.1 + dz, 0, lean, -lean);
  }
  // South of the range: a marble mortar, a stack of cookbooks, three pots of herbs on the sill of the backsplash.
  const s0 = R.south;
  b.cyl(M.marble, 0.09, 0.07, 0.11, W + 0.3, T, s0 + 0.3, 16);
  b.add(M.walnut, metreCylinder(0.016, 0.022, 0.18, 8), W + 0.32, T + 0.15, s0 + 0.31, 0, 0, 0.5);
  for (const [i, m] of [M.paint, M.china, M.terracotta, M.china].entries()) box(m, W + 0.03, W + 0.28, s0 + 0.62, s0 + 0.85, T + i * 0.045, T + (i + 1) * 0.045 - 0.004);
  for (let i = 0; i < 3; i++) {
    const z = runS - 0.55 + i * 0.17;
    b.cyl(M.terracotta, 0.055, 0.045, 0.11, W + 0.12, T, z, 12);
    ball(M.hedge, 0.075, W + 0.12, T + 0.17, z);
  }

  // ---- The island: cream panelled cabinetry on turned legs, a thick marble top, a prep sink with a bridge tap --------
  const I = K.island;
  const it = T + 0.02;
  box(M.ivory, I.west, I.east, I.north, I.south, 0.1, it - 0.05);
  box(M.ivory, I.west + 0.06, I.east - 0.06, I.north + 0.06, I.south - 0.06, 0, 0.1);
  box(M.ivory, I.west - 0.01, I.east + 0.01, I.north - 0.01, I.south + 0.01, 0.08, 0.12);
  // North face: doors and drawers for the cook; ends and the stool side: blind panels.
  front(M.ivory, false, I.north, -1, bays(I.west, I.east, 4), 0.12, it - 0.05, { drawer: true });
  front(M.ivory, false, I.south, 1, bays(I.west + 0.15, I.east - 0.15, 3), 0.12, it - 0.05, { knobs: false });
  for (const [x, out] of [[I.west, -1], [I.east, 1]] as const) front(M.ivory, true, x, out, [[I.north, I.south]], 0.12, it - 0.05, { knobs: false });
  const topS = I.south + 0.3;
  box(M.marble, I.west - 0.1, I.east + 0.1, I.north - 0.06, topS, it - 0.05, it);
  box(M.marble, I.west - 0.08, I.east + 0.08, I.north - 0.04, topS - 0.02, it - 0.07, it - 0.05);
  // Turned legs under the overhang's corners.
  for (const x of [I.west - 0.02, I.east + 0.02]) {
    const z = topS - 0.1;
    b.cyl(M.ivory, 0.05, 0.05, 0.12, x, 0, z, 14);
    b.cyl(M.ivory, 0.032, 0.042, 0.28, x, 0.12, z, 14);
    ball(M.ivory, 0.055, x, 0.45, z);
    b.cyl(M.ivory, 0.042, 0.032, 0.3, x, 0.48, z, 14);
    b.cyl(M.ivory, 0.045, 0.045, 0.1, x, 0.78, z, 14);
  }
  // The prep sink: a deep basin let into the marble, a brass bridge tap behind it.
  const sx = I.west + 0.75;
  const sz = (I.north + I.south) / 2 - 0.05;
  box(M.iron, sx - 0.3, sx + 0.3, sz - 0.2, sz + 0.2, it + 0.001, it + 0.004);
  cyl(M.brass, 0.03, 0.002, sx + 0.12, it + 0.004, sz, 12);
  const tz = I.north + 0.1;
  for (const dx of [-0.12, 0.12]) {
    cyl(M.brass, 0.022, 0.12, sx + dx, it, tz, 12);
    b.add(M.brass, metreCylinder(0.03, 0.03, 0.02, 12), sx + dx, it + 0.13, tz);
    rod(M.brass, 0.008, 0.06, sx + dx, it + 0.15, tz, false);
  }
  rod(M.brass, 0.014, 0.24, sx, it + 0.07, tz, true);
  cyl(M.brass, 0.016, 0.3, sx, it + 0.07, tz, 12);
  b.add(M.brass, new THREE.TorusGeometry(0.1, 0.015, 8, 16, Math.PI), sx, it + 0.37, tz + 0.1, Math.PI / 2, 0, 0);
  cyl(M.brass, 0.014, 0.06, sx, it + 0.31, tz + 0.2, 10);
  // On the island: a big cream bowl of lemons, an olive branch in a stoneware jug, a board with a knife.
  const bx = I.east - 0.9;
  const bz = sz;
  b.add(M.china, metreCylinder(0.2, 0.1, 0.11, 22), bx, it + 0.055, bz);
  const pile: [number, number, number][] = [[-0.08, 0, -0.05], [0.07, 0, -0.04], [0, 0, 0.08], [-0.07, 0, 0.06], [0.08, 0, 0.06], [0, 0.07, 0], [-0.04, 0.065, -0.05], [0.05, 0.065, 0.04]];
  for (const [dx, dy, dz] of pile) b.add(M.lemon, lemonGeometry(), bx + dx, it + 0.12 + dy, bz + dz, dx * 9, dz * 7, 0);
  b.cyl(M.terracotta, 0.07, 0.09, 0.28, I.west + 1.8, it, I.north + 0.3, 14);
  for (const [dx, dy, dz, r] of [[0, 0.52, 0, 0.16], [0.13, 0.42, 0.05, 0.12], [-0.12, 0.44, -0.04, 0.13], [0.04, 0.62, -0.06, 0.1]] as const) ball(M.hedge, r, I.west + 1.8 + dx, it + dy, I.north + 0.3 + dz);
  box(M.walnut, I.east - 0.55, I.east - 0.1, I.south - 0.05, I.south + 0.2, it, it + 0.03);
  box(M.iron, I.east - 0.5, I.east - 0.25, I.south + 0.05, I.south + 0.08, it + 0.03, it + 0.04);

  // ---- The plate dresser on the east wall: a painted counter, marble top, an open rack of plates above ---------------
  const D = K.dresser;
  const e = K.east;
  box(M.paint, D.face, e, D.north, D.south, 0.1, 0.88);
  box(M.iron, D.face + 0.07, e, D.north, D.south, 0, 0.1);
  front(M.paint, true, D.face, -1, bays(D.north, D.south, 3), 0.1, 0.88, { drawer: true });
  box(M.marble, D.face - 0.03, e, D.north - 0.02, D.south + 0.02, 0.88, 0.92);
  const rf2 = D.rackFace;
  box(M.paint, e - 0.02, e, D.north, D.south, 0.92, 2.5);
  for (const z of [D.north, D.south - 0.03, (D.north + D.south) / 2 - 0.015]) box(M.paint, rf2, e, z, z + 0.03, 0.92, 2.5);
  for (const y of [1.4, 1.85]) {
    box(M.paint, rf2, e, D.north, D.south, y - 0.025, y);
    rod(M.brass, 0.006, D.south - D.north - 0.06, rf2 + 0.03, y + 0.1, (D.north + D.south) / 2, false);
  }
  box(M.paint, rf2 - 0.04, e, D.north - 0.04, D.south + 0.04, 2.5, 2.58);
  box(M.paint, rf2 - 0.08, e, D.north - 0.08, D.south + 0.08, 2.58, 2.65);
  // Plates stood against the rail on both shelves, a row of cups on hooks under the lower one.
  for (const y of [1.4, 1.85]) {
    const n = Math.floor((D.south - D.north - 0.12) / 0.1);
    for (let i = 0; i < n; i++) b.add(M.china, metreCylinder(i % 4 === 1 ? 0.1 : 0.13, i % 4 === 1 ? 0.1 : 0.13, 0.015, 18), e - 0.09, y + 0.14, D.north + 0.1 + i * 0.1, 0, 0, Math.PI / 2 + 0.15);
  }
  for (let i = 0; i < 6; i++) {
    const z = D.north + 0.25 + i * 0.33;
    b.add(M.china, metreCylinder(0.04, 0.035, 0.08, 12), e - 0.12, 1.24, z);
  }
  // On its counter: a copper pan, a stack of bowls, two glass storage jars and a basket-brown bread crock.
  b.add(M.copper, metreCylinder(0.13, 0.12, 0.07, 20), D.face + 0.22, 0.92 + 0.035, D.north + 0.3);
  rod(M.copper, 0.012, 0.2, D.face + 0.22, 0.96, D.north + 0.52, false);
  for (let k = 0; k < 3; k++) b.add(M.china, metreCylinder(0.12 - k * 0.012, 0.07, 0.06, 16), D.face + 0.24, 0.92 + 0.03 + k * 0.05, D.north + 1.0);
  for (const z of [D.south - 0.7, D.south - 0.5]) {
    cyl(M.glass, 0.06, 0.22, D.face + 0.26, 0.92, z, 12);
    cyl(M.walnut, 0.062, 0.03, D.face + 0.26, 1.14, z, 12);
  }
  b.cyl(M.terracotta, 0.11, 0.09, 0.2, D.face + 0.25, 0.92, D.south - 0.22, 16);

  // ---- The lanterns: chains from brass ceiling roses -------------------------------------------------------------------
  for (const x of K.lanterns) {
    const top = KITCHEN_LANTERN_Y + KITCHEN_LANTERN_H;
    cyl(M.iron, 0.008, C - top, x, top, K.lanternZ, 6);
    cyl(M.brass, 0.07, 0.04, x, C - 0.04, K.lanternZ, 16);
  }

  // ---- The breakfast table: a jug of flowers and a bowl of fruit (the table and chairs are models) -------------------
  const ty = 0.74;
  b.add(M.china, metreCylinder(0.05, 0.065, 0.2, 14), K.nook.x - 0.12, ty + 0.1, K.nook.z - 0.08);
  for (const [dx, dy, dz] of [[0, 0.28, 0], [0.06, 0.25, 0.04], [-0.05, 0.26, -0.03]] as const) ball(M.hedge, 0.07, K.nook.x - 0.12 + dx, ty + dy, K.nook.z - 0.08 + dz);
  for (const [dx, dz] of [[0.06, 0.04], [-0.05, 0.07], [0.02, -0.06]] as const) ball(M.lemon, 0.035, K.nook.x - 0.12 + dx, ty + 0.27, K.nook.z - 0.08 + dz);
  b.add(M.walnut, metreCylinder(0.16, 0.1, 0.06, 18), K.nook.x + 0.14, ty + 0.03, K.nook.z + 0.08);
  for (const [dx, dz] of [[-0.05, 0], [0.05, 0.03], [0, -0.05]] as const) ball(M.lemon, 0.04, K.nook.x + 0.14 + dx, ty + 0.1, K.nook.z + 0.08 + dz);
}

/** A bottle of olive oil: body, shoulder, neck and a brass cap. */
function bottle(b: MergeBuilder, M: PalazzoKitchenMaterials, x: number, y: number, z: number, r: number, h: number): void {
  b.cyl(M.bottle, r, r, h * 0.62, x, y, z, 12);
  b.cyl(M.bottle, r * 0.36, r, h * 0.12, x, y + h * 0.62, z, 12);
  b.cyl(M.bottle, r * 0.36, r * 0.36, h * 0.24, x, y + h * 0.74, z, 10);
  b.cyl(M.brass, r * 0.42, r * 0.42, 0.02, x, y + h * 0.98 - 0.02, z, 10);
}

/** A lemon: a sphere stretched along its axis. */
function lemonGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.042, 10, 8);
  g.scale(1, 1, 1.3);
  return g;
}

/** A loaf: a capsule of radius r and straight length `len`, lying along y before it's turned. */
function capsule(r: number, len: number): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.scale(1, 1, 0.75);
  g.rotateZ(Math.PI / 2);
  return g;
}

/**
 * A closed, four-sided frustum from a bottom rectangle to a top rectangle (the hood's canopy), with UVs in metres
 * along each face.
 */
export function frustum(bx0: number, bx1: number, bz0: number, bz1: number, y0: number, tx0: number, tx1: number, tz0: number, tz1: number, y1: number): THREE.BufferGeometry {
  const b = [new THREE.Vector3(bx0, y0, bz0), new THREE.Vector3(bx1, y0, bz0), new THREE.Vector3(bx1, y0, bz1), new THREE.Vector3(bx0, y0, bz1)];
  const t = [new THREE.Vector3(tx0, y1, tz0), new THREE.Vector3(tx1, y1, tz0), new THREE.Vector3(tx1, y1, tz1), new THREE.Vector3(tx0, y1, tz1)];
  const pos: number[] = [];
  const uv: number[] = [];
  const quad = (p: THREE.Vector3[]) => {
    const w = p[0]!.distanceTo(p[1]!);
    const h = p[0]!.distanceTo(p[3]!);
    const uvs = [[0, 0], [w, 0], [w, h], [0, h]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(p[i]!.x, p[i]!.y, p[i]!.z);
      uv.push(uvs[i]![0]!, uvs[i]![1]!);
    }
  };
  // Sides wound to face outward: -z, +x, +z, -x; then the top and the bottom.
  quad([b[1]!, b[0]!, t[0]!, t[1]!]);
  quad([b[2]!, b[1]!, t[1]!, t[2]!]);
  quad([b[3]!, b[2]!, t[2]!, t[3]!]);
  quad([b[0]!, b[3]!, t[3]!, t[0]!]);
  quad([t[0]!, t[3]!, t[2]!, t[1]!]);
  quad([b[0]!, b[1]!, b[2]!, b[3]!]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
