/**
 * The modular building kit, authored in code and written to a glTF by the asset build.
 *
 * Every piece is real geometry: walls with reveals, recessed glazing in metal frames, sills,
 * balconies with rail railings, storefronts, art-deco eyebrows, fins, portholes and stepped
 * parapets. UVs are planar in metres (so a material's `tile` size in materials.json maps
 * straight onto them) and the client offsets them per placement so facades tile seamlessly.
 *
 * Conventions for facade pieces: x runs along the facade from 0 to `w`, y is up from the
 * piece's floor line, the outer wall plane is z = 0 and +z points out of the building.
 * The wall is WALL thick, so its inner face is z = -WALL. Pieces sit on a fixed grid:
 * MODULE wide, FLOOR (upper) or GROUND (street level) tall. Buildings stretch the grid a little
 * to fit their footprint.
 */
export const MODULE = 3;
export const FLOOR = 3.5;
export const GROUND = 4.5;
export const WALL = 0.3;
export const PARAPET = 1.2;

export const KIT_MATERIALS = ['stucco', 'plaster', 'concrete', 'roof', 'tile', 'metal', 'glass', 'shopglass', 'signal-red', 'signal-amber', 'signal-green', 'signal-border'] as const;
export type KitMaterial = (typeof KIT_MATERIALS)[number];

export type PieceKind = 'wall' | 'ground' | 'corner' | 'trim' | 'roof' | 'prop' | 'interior';

export interface PieceInfo {
  kind: PieceKind;
  /** Footprint on the grid: width along the facade, height, depth (out from the wall). */
  w: number;
  h: number;
  /** Glass that lights up at night counts as one window. */
  windows: number;
}

export interface PieceGeometry {
  info: PieceInfo;
  parts: Map<KitMaterial, { position: number[]; normal: number[]; uv: number[]; index: number[] }>;
}

type V3 = readonly [number, number, number];

class Builder {
  readonly parts: PieceGeometry['parts'] = new Map();

  private part(m: KitMaterial) {
    let p = this.parts.get(m);
    if (!p) this.parts.set(m, (p = { position: [], normal: [], uv: [], index: [] }));
    return p;
  }

  /** A planar polygon (convex, counter-clockwise seen from the side its normal faces). */
  poly(m: KitMaterial, pts: readonly V3[]): void {
    const [a, b, c] = pts as [V3, V3, V3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const len = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (len < 1e-9) return;
    n = n.map((x) => x / len);
    const p = this.part(m);
    const base = p.position.length / 3;
    const [ax, ay, az] = n.map(Math.abs) as [number, number, number];
    for (const q of pts) {
      p.position.push(q[0], q[1], q[2]);
      p.normal.push(n[0]!, n[1]!, n[2]!);
      // Planar projection by the dominant axis, in metres; facades keep u along x and v up.
      if (az >= ax && az >= ay) p.uv.push(q[0] * Math.sign(n[2]!), q[1]);
      else if (ax >= ay) p.uv.push(-q[2] * Math.sign(n[0]!), q[1]);
      else p.uv.push(q[0], -q[2] * Math.sign(n[1]!));
    }
    for (let i = 1; i < pts.length - 1; i++) p.index.push(base, base + i, base + i + 1);
  }

  /** Axis-aligned rectangle facing +z (dir 1) or -z (dir -1) at depth z. */
  rectZ(m: KitMaterial, x0: number, x1: number, y0: number, y1: number, z: number, dir: 1 | -1): void {
    if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) return;
    if (dir > 0) this.poly(m, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
    else this.poly(m, [[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]]);
  }

  /** A box; `skip` drops faces that are always hidden (e.g. 'nz' against the wall, 'ny' on the floor). */
  box(m: KitMaterial, min: V3, max: V3, skip: readonly ('px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz')[] = []): void {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const f = (k: string) => !skip.includes(k as never);
    if (f('pz')) this.poly(m, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    if (f('nz')) this.poly(m, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    if (f('px')) this.poly(m, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    if (f('nx')) this.poly(m, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    if (f('py')) this.poly(m, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    if (f('ny')) this.poly(m, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
  }

  /**
   * A wall slab from x0..x1, y0..y1 with an optional rectangular opening: outer face, inner
   * face and the four reveals. Module ends and top/bottom are left open (neighbours, corners,
   * bands and slabs cover them).
   */
  wall(m: KitMaterial, x0: number, x1: number, y0: number, y1: number, hole?: { x0: number; x1: number; y0: number; y1: number }, inner: KitMaterial = 'plaster'): void {
    const faces = (mat: KitMaterial, z: number, dir: 1 | -1) => {
      if (!hole) return this.rectZ(mat, x0, x1, y0, y1, z, dir);
      this.rectZ(mat, x0, hole.x0, y0, y1, z, dir);
      this.rectZ(mat, hole.x1, x1, y0, y1, z, dir);
      this.rectZ(mat, hole.x0, hole.x1, y0, hole.y0, z, dir);
      this.rectZ(mat, hole.x0, hole.x1, hole.y1, y1, z, dir);
    };
    faces(m, 0, 1);
    faces(inner, -WALL, -1);
    if (!hole) return;
    const { x0: a, x1: b, y0: c, y1: d } = hole;
    const z0 = -WALL;
    this.poly(m, [[a, c, 0], [a, c, z0], [a, d, z0], [a, d, 0]]); // left reveal, faces +x
    this.poly(m, [[b, c, z0], [b, c, 0], [b, d, 0], [b, d, z0]]); // right reveal, faces -x
    this.poly(m, [[a, c, z0], [a, c, 0], [b, c, 0], [b, c, z0]]); // sill reveal, faces +y
    this.poly(m, [[a, d, 0], [a, d, z0], [b, d, z0], [b, d, 0]]); // head reveal, faces -y
  }

  /** Glazing set into an opening: glass, a metal frame and vertical mullions. */
  glazing(hole: { x0: number; x1: number; y0: number; y1: number }, mullions: number, glass: KitMaterial = 'glass', transoms: number[] = []): void {
    const z = -0.1;
    const fw = 0.06;
    const fd = 0.07;
    this.rectZ(glass, hole.x0, hole.x1, hole.y0, hole.y1, z, 1);
    const fz0 = z - fd / 2;
    const fz1 = z + fd / 2;
    this.box('metal', [hole.x0, hole.y0, fz0], [hole.x0 + fw, hole.y1, fz1], ['nz', 'nx']);
    this.box('metal', [hole.x1 - fw, hole.y0, fz0], [hole.x1, hole.y1, fz1], ['nz', 'px']);
    this.box('metal', [hole.x0 + fw, hole.y0, fz0], [hole.x1 - fw, hole.y0 + fw, fz1], ['nz', 'ny', 'nx', 'px']);
    this.box('metal', [hole.x0 + fw, hole.y1 - fw, fz0], [hole.x1 - fw, hole.y1, fz1], ['nz', 'py', 'nx', 'px']);
    for (let i = 1; i <= mullions; i++) {
      const x = hole.x0 + ((hole.x1 - hole.x0) * i) / (mullions + 1);
      this.box('metal', [x - fw / 2, hole.y0 + fw, fz0], [x + fw / 2, hole.y1 - fw, fz1], ['nz', 'py', 'ny']);
    }
    for (const t of transoms) this.box('metal', [hole.x0 + fw, t - fw / 2, fz0], [hole.x1 - fw, t + fw / 2, fz1], ['nz', 'nx', 'px']);
  }

  sill(x0: number, x1: number, y: number, m: KitMaterial = 'plaster'): void {
    this.box(m, [x0 - 0.06, y - 0.07, -0.12], [x1 + 0.06, y, 0.07], ['nz']);
  }
}

type Make = (b: Builder) => void;
interface Def {
  info: PieceInfo;
  make: Make;
}

const W = MODULE;
const F = FLOOR;
const G = GROUND;

/** A punched window centred in the module. */
const punched = (width: number, height: number, sill: number, mullions: number, frame: KitMaterial = 'plaster'): Make => (b) => {
  const hole = { x0: (W - width) / 2, x1: (W + width) / 2, y0: sill, y1: sill + height };
  b.wall('stucco', 0, W, 0, F, hole);
  b.glazing(hole, mullions);
  b.sill(hole.x0, hole.x1, hole.y0, frame);
};

const DEFS: Record<string, Def> = {
  // ---- Upper-floor walls (3 x 3.5) ----
  'wall-plain': { info: { kind: 'wall', w: W, h: F, windows: 0 }, make: (b) => b.wall('stucco', 0, W, 0, F) },
  'wall-window': { info: { kind: 'wall', w: W, h: F, windows: 1 }, make: punched(1.4, 1.7, 0.9, 1) },
  'wall-window-wide': { info: { kind: 'wall', w: W, h: F, windows: 1 }, make: punched(2.3, 1.5, 1.0, 2) },
  'wall-window-eyebrow': {
    info: { kind: 'wall', w: W, h: F, windows: 1 },
    make: (b) => {
      punched(2.2, 1.5, 1.0, 2)(b);
      // The Miami Deco "eyebrow": a thin cantilevered shade over the window, full module width.
      b.box('plaster', [0, 2.62, 0], [W, 2.72, 0.55], ['nz']);
    },
  },
  'wall-porthole': {
    info: { kind: 'wall', w: W, h: F, windows: 1 },
    make: (b) => {
      const cx = W / 2;
      const cy = 1.8;
      const r = 0.45;
      const s = 0.65;
      const N = 16;
      // Wall outside the square that holds the round opening.
      const outer = (mat: KitMaterial, z: number, dir: 1 | -1) => {
        b.rectZ(mat, 0, cx - s, 0, F, z, dir);
        b.rectZ(mat, cx + s, W, 0, F, z, dir);
        b.rectZ(mat, cx - s, cx + s, 0, cy - s, z, dir);
        b.rectZ(mat, cx - s, cx + s, cy + s, F, z, dir);
      };
      outer('stucco', 0, 1);
      outer('plaster', -WALL, -1);
      const ring = (i: number, rad: number): [number, number] => {
        const a = (i / N) * Math.PI * 2;
        return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
      };
      const square = (i: number): [number, number] => {
        const a = (i / N) * Math.PI * 2;
        const k = s / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        return [cx + Math.cos(a) * k, cy + Math.sin(a) * k];
      };
      for (let i = 0; i < N; i++) {
        const [s0, s1, c0, c1] = [square(i), square(i + 1), ring(i, r + 0.09), ring(i + 1, r + 0.09)];
        b.poly('stucco', [[s0[0], s0[1], 0], [s1[0], s1[1], 0], [c1[0], c1[1], 0], [c0[0], c0[1], 0]]);
        b.poly('plaster', [[s1[0], s1[1], -WALL], [s0[0], s0[1], -WALL], [ring(i, r)[0], ring(i, r)[1], -WALL], [ring(i + 1, r)[0], ring(i + 1, r)[1], -WALL]]);
        // Raised plaster surround.
        const [i0, i1] = [ring(i, r), ring(i + 1, r)];
        b.poly('plaster', [[c0[0], c0[1], 0.05], [c1[0], c1[1], 0.05], [i1[0], i1[1], 0.05], [i0[0], i0[1], 0.05]]);
        b.poly('plaster', [[c0[0], c0[1], 0], [c1[0], c1[1], 0], [c1[0], c1[1], 0.05], [c0[0], c0[1], 0.05]]);
        // Reveal through the wall, then the glass.
        b.poly('plaster', [[i0[0], i0[1], 0.05], [i1[0], i1[1], 0.05], [i1[0], i1[1], -WALL], [i0[0], i0[1], -WALL]]);
      }
      const glass: V3[] = [];
      for (let i = 0; i < N; i++) glass.push([ring(i, r)[0], ring(i, r)[1], -0.12]);
      b.poly('glass', glass);
    },
  },
  'wall-balcony': {
    info: { kind: 'wall', w: W, h: F, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.6, x1: 2.4, y0: 0, y1: 2.5 };
      b.wall('stucco', 0, W, 0, F, hole);
      b.glazing(hole, 1, 'glass', [2.0]);
      // Slab with a rounded-feel front edge and "speed line" pipe rails (three horizontal rails).
      b.box('concrete', [0.05, -0.02, 0], [W - 0.05, 0.16, 1.25], ['nz']);
      for (const y of [0.45, 0.75, 1.05]) b.box('metal', [0.1, y, 1.16], [W - 0.1, y + 0.04, 1.2], ['nz']);
      for (const x of [0.1, W / 2 - 0.02, W - 0.14]) b.box('metal', [x, 0.16, 1.15], [x + 0.04, 1.09, 1.21]);
      for (const x of [0.1, W - 0.14]) for (const y of [0.45, 0.75, 1.05]) b.box('metal', [x, y, 0], [x + 0.04, y + 0.04, 1.16], ['nz', 'pz']);
    },
  },
  'wall-curtain': {
    info: { kind: 'wall', w: W, h: F, windows: 1 },
    make: (b) => {
      // Floor-to-ceiling glazing over a concrete spandrel that hides the slab edge.
      b.box('concrete', [0, 0, -WALL], [W, 0.7, 0.02], ['nz', 'nx', 'px', 'ny']);
      b.rectZ('plaster', 0, W, 0, 0.7, -WALL, -1);
      const hole = { x0: 0, x1: W, y0: 0.7, y1: F };
      b.glazing(hole, 1);
      b.rectZ('plaster', 0, W, 0.7, F, -0.16, -1);
    },
  },

  // ---- Ground floor (3 x 4.5) ----
  'ground-storefront': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.2, x1: W - 0.2, y0: 0.5, y1: 3.2 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.glazing(hole, 1, 'shopglass', [2.6]);
      // Tiled bulkhead under the glass and a sign band over it.
      b.box('tile', [0.2, 0, -0.12], [W - 0.2, 0.5, 0.0], ['nz', 'nx', 'px', 'ny']);
      b.box('plaster', [0, 3.3, 0], [W, 3.45, 0.12], ['nz']);
      b.box('plaster', [0, 4.2, 0], [W, 4.3, 0.12], ['nz']);
    },
  },
  'ground-storefront-door': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.2, x1: W - 0.2, y0: 0, y1: 3.2 };
      b.wall('stucco', 0, W, 0, G, hole);
      // Glass door on the left, display glass on the right.
      b.glazing({ x0: 0.2, x1: 1.3, y0: 0, y1: 3.2 }, 0, 'shopglass', [2.4]);
      b.glazing({ x0: 1.3, x1: W - 0.2, y0: 0.5, y1: 3.2 }, 0, 'shopglass', [2.6]);
      b.box('tile', [1.3, 0, -0.12], [W - 0.2, 0.5, 0], ['nz', 'ny']);
      b.box('metal', [1.05, 1.0, -0.04], [1.09, 1.6, 0.0], ['nz']);
      b.box('plaster', [0, 3.3, 0], [W, 3.45, 0.12], ['nz']);
      b.box('plaster', [0, 4.2, 0], [W, 4.3, 0.12], ['nz']);
    },
  },
  'ground-door': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.8, x1: 2.2, y0: 0, y1: 2.7 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.glazing({ x0: 0.8, x1: 2.2, y0: 0, y1: 2.7 }, 1, 'glass', [2.2]);
      // Stepped deco surround and a concrete canopy.
      b.box('plaster', [0.55, 0, 0], [0.8, 3.1, 0.1], ['nz', 'ny']);
      b.box('plaster', [2.2, 0, 0], [2.45, 3.1, 0.1], ['nz', 'ny']);
      b.box('plaster', [0.55, 2.7, 0], [2.45, 3.1, 0.1], ['nz']);
      b.box('concrete', [0.3, 3.25, 0], [2.7, 3.4, 1.4], ['nz']);
    },
  },
  // Walk-in versions of the two doors (destructible buildings are walk-in): the same frames with the leaf left out, so
  // the doorway is open. The openings must match DOOR_OPENINGS in packages/shared/src/world/kit-plan.ts.
  'ground-storefront-door-open': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.2, x1: W - 0.2, y0: 0, y1: 3.2 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.glazing({ x0: 1.3, x1: W - 0.2, y0: 0.5, y1: 3.2 }, 0, 'shopglass', [2.6]);
      // A metal frame round the open doorway, a transom bar and a threshold.
      b.box('metal', [0.2, 0, -0.14], [0.26, 3.2, -0.04], ['ny']);
      b.box('metal', [1.24, 0, -0.14], [1.3, 3.2, -0.04], ['ny']);
      b.box('metal', [0.26, 2.37, -0.14], [1.24, 2.43, -0.04]);
      b.box('concrete', [0.2, 0, -WALL], [1.3, 0.02, 0.02], ['ny']);
      b.box('tile', [1.3, 0, -0.12], [W - 0.2, 0.5, 0], ['nz', 'ny']);
      b.box('plaster', [0, 3.3, 0], [W, 3.45, 0.12], ['nz']);
      b.box('plaster', [0, 4.2, 0], [W, 4.3, 0.12], ['nz']);
    },
  },
  'ground-door-open': {
    info: { kind: 'ground', w: W, h: G, windows: 0 },
    make: (b) => {
      const hole = { x0: 0.8, x1: 2.2, y0: 0, y1: 2.7 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.box('metal', [0.8, 0, -0.16], [0.86, 2.7, -0.06], ['ny']);
      b.box('metal', [2.14, 0, -0.16], [2.2, 2.7, -0.06], ['ny']);
      b.box('concrete', [0.8, 0, -WALL], [2.2, 0.02, 0.02], ['ny']);
      b.box('plaster', [0.55, 0, 0], [0.8, 3.1, 0.1], ['nz', 'ny']);
      b.box('plaster', [2.2, 0, 0], [2.45, 3.1, 0.1], ['nz', 'ny']);
      b.box('plaster', [0.55, 2.7, 0], [2.45, 3.1, 0.1], ['nz']);
      b.box('concrete', [0.3, 3.25, 0], [2.7, 3.4, 1.4], ['nz']);
    },
  },
  // A venue's open front (Harbor Key's beach bar): the whole module open under a rolled-up steel shutter, its box over
  // the opening and a guide rail down each jamb. The opening must match DOOR_OPENINGS in packages/shared/src/world/kit-plan.ts.
  'ground-rollup-open': {
    info: { kind: 'ground', w: W, h: G, windows: 0 },
    make: (b) => {
      const hole = { x0: 0.2, x1: W - 0.2, y0: 0, y1: 3.4 };
      b.wall('stucco', 0, W, 0, G, hole);
      // The shutter's box, proud of the wall, with the bottom slat of the rolled-up curtain showing under it.
      b.box('metal', [0.12, 3.4, 0], [W - 0.12, 3.92, 0.34], ['nz']);
      b.box('metal', [0.22, 3.3, 0.04], [W - 0.22, 3.4, 0.2], ['nz']);
      // Guide rails down the jambs, inside the opening.
      for (const x of [0.2, W - 0.28]) b.box('metal', [x, 0, -0.08], [x + 0.08, 3.4, 0.06], ['ny']);
      // A steel threshold, and the sign band over the box.
      b.box('concrete', [0.2, 0, -WALL], [W - 0.2, 0.02, 0.02], ['ny']);
      b.box('plaster', [0, 4.2, 0], [W, 4.3, 0.12], ['nz']);
    },
  },
  'ground-wall': {
    info: { kind: 'ground', w: W, h: G, windows: 0 },
    make: (b) => {
      b.wall('stucco', 0, W, 0, G);
      // Tiled base and rusticated grooves.
      b.box('tile', [0, 0, 0], [W, 0.9, 0.03], ['nz', 'ny']);
      for (const y of [1.6, 2.3, 3.0]) b.box('plaster', [0, y, 0], [W, y + 0.06, 0.03], ['nz']);
    },
  },
  'ground-window': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      const hole = { x0: 0.6, x1: 2.4, y0: 1.0, y1: 3.0 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.glazing(hole, 1);
      b.sill(hole.x0, hole.x1, hole.y0);
      b.box('tile', [0, 0, 0], [W, 0.9, 0.03], ['nz', 'ny']);
    },
  },

  'ground-window-house': {
    info: { kind: 'ground', w: W, h: G, windows: 1 },
    make: (b) => {
      // A home's picture window: wide, with a lower sill than a shop's side window (about 0.9 m once a house's tall
      // storey stretches it) over a short plinth, so someone inside is seen from the street and can see out.
      const hole = { x0: 0.4, x1: 2.6, y0: 0.7, y1: 2.5 };
      b.wall('stucco', 0, W, 0, G, hole);
      b.glazing(hole, 1);
      b.sill(hole.x0, hole.x1, hole.y0);
      b.box('tile', [0, 0, 0], [W, 0.35, 0.03], ['nz', 'ny']);
    },
  },

  'ground-garage-door': {
    info: { kind: 'ground', w: W, h: G, windows: 0 },
    make: (b) => {
      // A service bay: a roll-up door of ribbed metal slats, recessed in the opening, under a steel lintel.
      const hole = { x0: 0.15, x1: W - 0.15, y0: 0, y1: 3.6 };
      b.wall('stucco', 0, W, 0, G, hole);
      const z = -0.18;
      b.rectZ('metal', hole.x0, hole.x1, 0, hole.y1, z, 1);
      for (let y = 0.3; y < hole.y1 - 0.1; y += 0.3) b.box('metal', [hole.x0, y - 0.02, z], [hole.x1, y + 0.02, z + 0.025], ['nz', 'nx', 'px']);
      // Guide rails, a hood box and a bump guard post on each side.
      for (const x of [hole.x0, hole.x1 - 0.06]) b.box('metal', [x, 0, z], [x + 0.06, hole.y1, z + 0.05], ['nz', 'ny']);
      b.box('metal', [0, hole.y1, -0.02], [W, hole.y1 + 0.3, 0.06], ['nz']);
      for (const x of [0.02, W - 0.22]) b.box('concrete', [x, 0, 0], [x + 0.2, 0.9, 0.2], ['ny']);
    },
  },

  // ---- Corners, pilasters (placed at the facade's x = 0 edge, wrapping the corner) ----
  corner: { info: { kind: 'corner', w: 0.5, h: F, windows: 0 }, make: (b) => b.box('plaster', [-0.1, 0, -0.4], [0.4, F, 0.1], ['ny', 'py']) },
  'corner-ground': { info: { kind: 'corner', w: 0.5, h: G, windows: 0 }, make: (b) => b.box('plaster', [-0.1, 0, -0.4], [0.4, G, 0.1], ['ny', 'py']) },
  pilaster: { info: { kind: 'trim', w: 0.3, h: F, windows: 0 }, make: (b) => b.box('plaster', [-0.15, 0, 0], [0.15, F, 0.1], ['nz', 'ny', 'py']) },

  // ---- Trim ----
  band: { info: { kind: 'trim', w: W, h: 0.3, windows: 0 }, make: (b) => b.box('plaster', [0, -0.15, 0], [W, 0.15, 0.1], ['nz']) },
  parapet: {
    info: { kind: 'trim', w: W, h: PARAPET, windows: 0 },
    make: (b) => {
      b.wall('stucco', 0, W, 0, PARAPET);
      b.box('concrete', [0, PARAPET - 0.08, -WALL - 0.04], [W, PARAPET, 0.06], ['ny']);
      b.box('plaster', [0, 0.1, 0], [W, 0.25, 0.08], ['nz']);
    },
  },
  'parapet-deco': {
    info: { kind: 'trim', w: W, h: PARAPET + 1.2, windows: 0 },
    make: (b) => {
      // Stepped ziggurat parapet, the module's centre rising in three tiers.
      const steps: [number, number, number][] = [[0, W, PARAPET], [0.5, W - 0.5, PARAPET + 0.5], [1.0, W - 1.0, PARAPET + 1.0]];
      let prev = 0;
      for (const [x0, x1, top] of steps) {
        b.box('stucco', [x0, prev, -WALL], [x1, top, 0], ['ny']);
        b.box('plaster', [x0 - 0.03, top - 0.08, -WALL - 0.03], [x1 + 0.03, top, 0.05], ['ny']);
        prev = top;
      }
      for (const x of [W / 2 - 0.35, W / 2 - 0.05, W / 2 + 0.25]) b.box('plaster', [x, 0.2, 0], [x + 0.1, PARAPET + 1.0, 0.06], ['nz']);
    },
  },
  fin: { info: { kind: 'trim', w: 0.3, h: F, windows: 0 }, make: (b) => b.box('plaster', [-0.12, 0, 0], [0.12, F, 0.8], ['nz', 'ny', 'py']) },
  'fin-top': {
    info: { kind: 'trim', w: 0.3, h: PARAPET + 3, windows: 0 },
    make: (b) => {
      b.box('plaster', [-0.12, 0, 0], [0.12, PARAPET + 1.6, 0.8], ['nz', 'ny']);
      b.box('plaster', [-0.12, PARAPET + 1.6, 0], [0.12, PARAPET + 2.4, 0.45], ['nz', 'ny']);
      b.box('plaster', [-0.12, PARAPET + 2.4, 0], [0.12, PARAPET + 3, 0.2], ['nz', 'ny']);
    },
  },
  awning: {
    info: { kind: 'trim', w: W, h: 0.9, windows: 0 },
    make: (b) => {
      // A sloped painted-metal awning with a short valance; tinted per building.
      const d = 1.6;
      b.poly('metal', [[0, 0, d], [W, 0, d], [W, 0.7, 0], [0, 0.7, 0]]);
      b.poly('metal', [[W, 0, d], [0, 0, d], [0, 0.7, 0], [W, 0.7, 0]]);
      b.box('metal', [0, -0.25, d - 0.02], [W, 0, d + 0.02]);
      for (const x of [0.02, W - 0.05]) b.poly('metal', [[x, 0, 0], [x, 0, d], [x, 0.7, 0]]);
    },
  },
  canopy: { info: { kind: 'trim', w: W, h: 0.3, windows: 0 }, make: (b) => { b.box('concrete', [0, 0, 0], [W, 0.18, 1.5], ['nz']); b.box('plaster', [0, -0.12, 1.42], [W, 0.24, 1.52], ['nz']); } },

  // ---- Roof ----
  roof: { info: { kind: 'roof', w: W, h: 0.05, windows: 0 }, make: (b) => { b.poly('roof', [[W, 0, 0], [W, 0, -W], [0, 0, -W], [0, 0, 0]]); b.poly('plaster', [[0, -0.25, 0], [0, -0.25, -W], [W, -0.25, -W], [W, -0.25, 0]]); } },
  'roof-hvac': {
    info: { kind: 'prop', w: 1.8, h: 1.4, windows: 0 },
    make: (b) => {
      b.box('concrete', [0, 0, -1.2], [1.8, 0.15, 0], ['ny']);
      b.box('metal', [0.1, 0.15, -1.1], [1.7, 1.25, -0.1], ['ny']);
      // Fan shroud: an octagonal drum on top.
      const N = 8;
      const [cx, cz, r] = [0.9, -0.6, 0.4];
      const p = (i: number, y: number): V3 => [cx + Math.cos((i / N) * Math.PI * 2) * r, y, cz + Math.sin((i / N) * Math.PI * 2) * r];
      for (let i = 0; i < N; i++) b.poly('metal', [p(i + 1, 1.25), p(i, 1.25), p(i, 1.4), p(i + 1, 1.4)]);
      b.poly('concrete', Array.from({ length: N }, (_, i) => p(N - i, 1.38)));
      for (let k = 0; k < 4; k++) b.box('metal', [0.08, 0.3 + k * 0.22, -1.12], [1.72, 0.34 + k * 0.22, -1.08], ['nz', 'ny']);
    },
  },
  'roof-stair': {
    info: { kind: 'prop', w: 3, h: 2.6, windows: 0 },
    make: (b) => {
      b.box('stucco', [0, 0, -2.4], [3, 2.5, 0], ['ny']);
      b.box('concrete', [-0.05, 2.5, -2.45], [3.05, 2.6, 0.05], ['ny']);
      b.box('metal', [1.0, 0, 0], [2.0, 2.1, 0.04], ['ny', 'nz']);
    },
  },
  'roof-tank': {
    info: { kind: 'prop', w: 1.6, h: 2.2, windows: 0 },
    make: (b) => {
      const N = 10;
      const [cx, cz, r] = [0.8, -0.8, 0.75];
      const p = (i: number, y: number, rad = r): V3 => [cx + Math.cos((i / N) * Math.PI * 2) * rad, y, cz + Math.sin((i / N) * Math.PI * 2) * rad];
      for (const x of [0.15, 1.35]) for (const z of [-0.15, -1.35]) b.box('metal', [x - 0.04, 0, z - 0.04], [x + 0.04, 0.8, z + 0.04], ['ny', 'py']);
      for (let i = 0; i < N; i++) b.poly('metal', [p(i + 1, 0.8), p(i, 0.8), p(i, 2.0), p(i + 1, 2.0)]);
      b.poly('metal', Array.from({ length: N }, (_, i) => p(i, 0.8)));
      for (let i = 0; i < N; i++) b.poly('metal', [p(i + 1, 2.0), p(i, 2.0), [cx, 2.2, cz]]);
    },
  },

  // ---- Interior (seen through shop glass) ----
  'interior-floor': { info: { kind: 'interior', w: W, h: 0.02, windows: 0 }, make: (b) => b.poly('tile', [[0, 0.02, 0], [W, 0.02, 0], [W, 0.02, -W], [0, 0.02, -W]]) },
  'interior-counter': {
    info: { kind: 'interior', w: W, h: 1.1, windows: 0 },
    make: (b) => {
      b.box('tile', [0, 0, -0.7], [W, 1.0, 0], ['ny', 'nz']);
      b.box('concrete', [-0.05, 1.0, -0.75], [W + 0.05, 1.08, 0.05], ['ny']);
      // A row of back shelving.
      b.box('metal', [0, 1.5, -2.2], [W, 1.54, -1.9], []);
      b.box('metal', [0, 2.1, -2.2], [W, 2.14, -1.9], []);
    },
  },
  'interior-table': {
    info: { kind: 'interior', w: 1.6, h: 0.9, windows: 0 },
    make: (b) => {
      // A round bistro table on a pedestal, with a chair either side. Origin at the table's centre.
      const N = 10;
      const ring = (r: number, y: number, i: number): V3 => [Math.cos((i / N) * Math.PI * 2) * r, y, Math.sin((i / N) * Math.PI * 2) * r];
      b.poly('concrete', Array.from({ length: N }, (_, i) => ring(0.38, 0.75, N - i)));
      for (let i = 0; i < N; i++) b.poly('metal', [ring(0.38, 0.72, i + 1), ring(0.38, 0.72, i), ring(0.38, 0.75, i), ring(0.38, 0.75, i + 1)]);
      b.box('metal', [-0.03, 0, -0.03], [0.03, 0.72, 0.03], ['ny', 'py']);
      b.box('metal', [-0.22, 0, -0.22], [0.22, 0.03, 0.22], ['ny']);
      for (const side of [-1, 1]) {
        const cx = side * 0.62;
        b.box('metal', [cx - 0.2, 0.44, -0.2], [cx + 0.2, 0.47, 0.2], []);
        const back = cx + side * 0.2;
        b.box('metal', [Math.min(back, back + side * 0.03), 0.47, -0.2], [Math.max(back, back + side * 0.03), 0.9, 0.2], ['ny']);
        for (const lx of [cx - 0.17, cx + 0.15]) for (const lz of [-0.17, 0.15]) b.box('metal', [lx, 0, lz], [lx + 0.02, 0.44, lz + 0.02], ['ny', 'py']);
      }
    },
  },
  'traffic-signal': {
    info: { kind: 'prop', w: 5.5, h: 6.4, windows: 0 },
    make: (b) => {
      // A mast-arm traffic signal: octagonal pole at the corner, an arm reaching out over the road
      // along +x, and two three-lamp heads facing oncoming traffic (+z). Housings take the accent tint.
      const N = 8;
      const oct = (r: number, y: number, i: number): V3 => [Math.cos((i / N) * Math.PI * 2) * r, y, Math.sin((i / N) * Math.PI * 2) * r];
      for (let i = 0; i < N; i++) b.poly('metal', [oct(0.11, 0, i + 1), oct(0.11, 0, i), oct(0.08, 6.0, i), oct(0.08, 6.0, i + 1)]);
      b.box('metal', [-0.2, 0, -0.2], [0.2, 0.25, 0.2], ['ny']);
      b.box('metal', [0, 5.6, -0.06], [5.4, 5.72, 0.06]);
      b.box('metal', [0, 5.3, -0.03], [1.6, 5.36, 0.03]);
      const head = (x: number, top: number) => {
        b.box('metal', [x - 0.18, top - 1.0, -0.15], [x + 0.18, top, 0.15]);
        // A backplate framing the head (so it reads against the sky), and the rear door's bulge behind the housing,
        // so from behind it's a framed head with depth rather than a flat slab.
        b.box('metal', [x - 0.31, top - 1.11, -0.01], [x + 0.31, top + 0.08, 0.01], ['py', 'ny']);
        b.box('metal', [x - 0.13, top - 0.93, -0.22], [x + 0.13, top - 0.07, -0.15], ['pz']);
        // The backplate's yellow retroreflective border (Florida's standard), on its face toward traffic.
        const bw = 0.05, z = 0.0115, l = x - 0.31, r = x + 0.31, lo = top - 1.11, hi = top + 0.08;
        for (const [x0, y0, x1, y1] of [[l, hi - bw, r, hi], [l, lo, r, lo + bw], [l, lo + bw, l + bw, hi - bw], [r - bw, lo + bw, r, hi - bw]] as const) {
          b.poly('signal-border', [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]);
        }
        const lenses: [KitMaterial, number][] = [['signal-red', top - 0.18], ['signal-amber', top - 0.5], ['signal-green', top - 0.82]];
        // A domed lens (a shallow cone of 12 facets, so it catches the light across its face instead of reading as a flat
        // octagon sticker up close, #936) under a tunnel visor: a hood over the top and down both sides.
        const L = 12;
        const rim = (y: number, i: number): V3 => [x + Math.cos((i / L) * Math.PI * 2) * 0.12, y + Math.sin((i / L) * Math.PI * 2) * 0.12, 0.151];
        for (const [m, y] of lenses) {
          for (let i = 0; i < L; i++) b.poly(m, [rim(y, i), rim(y, i + 1), [x, y, 0.178]]);
          b.box('metal', [x - 0.14, y + 0.12, 0.15], [x + 0.14, y + 0.14, 0.29], ['nz']);
          // The hood's cheeks: one thin plate each side, facing out (two triangles apiece, the budget is per piece).
          b.poly('metal', [[x - 0.14, y - 0.05, 0.15], [x - 0.14, y - 0.05, 0.27], [x - 0.14, y + 0.12, 0.27], [x - 0.14, y + 0.12, 0.15]]);
          b.poly('metal', [[x + 0.14, y - 0.05, 0.27], [x + 0.14, y - 0.05, 0.15], [x + 0.14, y + 0.12, 0.15], [x + 0.14, y + 0.12, 0.27]]);
        }
      };
      head(3.0, 5.6);
      head(4.9, 5.6);
      head(0.34, 3.9);
      // The heads were authored facing +z, but the arm hangs them over the lanes on its -z side... mirror the piece in z
      // so they face -z: oncoming traffic on the lanes under the arm (right-hand traffic), not the opposite lanes.
      for (const part of b.parts.values()) {
        for (let i = 2; i < part.position.length; i += 3) part.position[i] = -part.position[i]!;
        for (let i = 2; i < part.normal.length; i += 3) part.normal[i] = -part.normal[i]!;
        for (let i = 0; i + 2 < part.index.length; i += 3) [part.index[i + 1], part.index[i + 2]] = [part.index[i + 2]!, part.index[i + 1]!];
      }
    },
  },
  'interior-pendant': {
    info: { kind: 'interior', w: 0.5, h: 1.3, windows: 1 },
    make: (b) => {
      // A ceiling pendant hanging 1.3 m: a thin rod and a glass shade that glows at night. Origin at the ceiling.
      b.box('metal', [-0.01, -1.0, -0.01], [0.01, 0, 0.01], ['ny', 'py']);
      const N = 10;
      const ring = (r: number, y: number, i: number): V3 => [Math.cos((i / N) * Math.PI * 2) * r, y, Math.sin((i / N) * Math.PI * 2) * r];
      for (let i = 0; i < N; i++) b.poly('glass', [ring(0.25, -1.3, i + 1), ring(0.25, -1.3, i), ring(0.06, -1.0, i), ring(0.06, -1.0, i + 1)]);
      b.poly('glass', Array.from({ length: N }, (_, i) => ring(0.25, -1.3, i)));
    },
  },
};

export const PIECE_IDS = Object.keys(DEFS);

export function buildKit(): Map<string, PieceGeometry> {
  const kit = new Map<string, PieceGeometry>();
  for (const [id, def] of Object.entries(DEFS)) {
    const b = new Builder();
    def.make(b);
    kit.set(id, { info: def.info, parts: b.parts });
  }
  return kit;
}
