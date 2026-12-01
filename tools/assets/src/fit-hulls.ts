/**
 * Fits the collision shapes of the military aircraft to their real meshes: a compound of convex hulls, one per region
 * of the airframe (the fuselage in slices along its length, each wing in slices so the hull follows the sweep, the
 * tails, the fins, the landing gear). Each hull is the convex hull of the model's own triangles clipped to its region,
 * so it hugs the skin the player sees; nothing is guessed. The regions are hand-placed from the model's silhouettes
 * (the `--views` previews show them over the mesh), which keeps gaps where a real aircraft has them: under the wings,
 * between the gear legs. Main rotor blades are left out (the rotor disc has its own check in aircraft.ts).
 *
 *   tsx src/fit-hulls.ts [--views <dir>]
 *
 * Writes packages/shared/src/aircraft-hulls.ts. Re-run it if a model in assets/models/military is re-imported.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import sharp from 'sharp';

/** A region of the airframe in the model's frame (m; nose on -Z, +Y up, wheels on y = 0): x0, x1, y0, y1, z0, z1. */
type Box = [number, number, number, number, number, number];
interface Region {
  name: string;
  box: Box;
  /** Also fit the mirror image (x flipped): the other wing, the other main gear. */
  mirror?: boolean;
  /** The box itself is the hull: for something the game draws on the model that isn't in its mesh (the Black Hawk's Hellfire racks). */
  solid?: boolean;
}
interface Model {
  name: string;
  file: string;
  regions: Region[];
}

/** Splits [z0, z1] at `cuts` into slices, each a region with the same x and y bounds. */
function slices(name: string, x: [number, number], y: [number, number], cuts: number[], mirror = false): Region[] {
  const out: Region[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) out.push({ name: `${name}${i}`, box: [x[0], x[1], y[0], y[1], cuts[i]!, cuts[i + 1]!], mirror });
  return out;
}

const ROOT = new URL('../../../', import.meta.url).pathname;

const MODELS: Model[] = [
  {
    name: 'F35B',
    file: 'assets/models/military/f-35b.glb',
    regions: [
      // The fuselage, slice by slice: the nose cone, the cockpit, the intakes, the wing roots, the engine bay.
      { name: 'nose0', box: [-0.8, 0.8, 0.75, 3.3, -7.9, -6.6] },
      { name: 'nose1', box: [-1.05, 1.05, 0.75, 3.3, -6.6, -5.2] },
      { name: 'cockpit', box: [-1.15, 1.15, 0.75, 3.3, -5.2, -3.8] },
      ...slices('body', [-2.0, 2.0], [0.8, 3.3], [-3.8, -2.4, -1.0]),
      ...slices('root', [-2.35, 2.35], [0.8, 3.3], [-1.0, 0.4, 1.8, 3.0, 4.45]),
      ...slices('tailcone', [-1.45, 1.45], [0.8, 3.0], [4.45, 5.6, 6.7]),
      // The booms either side of the nozzle that carry the tails (nothing between them past the nozzle).
      { name: 'boom', box: [0.75, 1.45, 0.8, 3.0, 6.7, 7.9], mirror: true },
      // The wings outboard of the roots, in slices front to back so each hull follows the sweep.
      // Inboard and outboard apart: the underside curves up from the root, and one hull across both would sag
      // below the outer wing a person stands under.
      ...slices('wingIn', [2.3, 3.3], [1.4, 2.6], [-1.0, 0.4, 1.4, 2.4, 3.4, 4.55], true),
      ...slices('wingOut', [3.3, 5.45], [1.4, 2.6], [0.4, 1.4, 2.4, 3.4, 4.55], true),
      // The horizontal tails and the canted fins.
      ...slices('tail', [1.4, 3.75], [1.2, 2.7], [4.55, 5.6, 6.7, 7.9], true),
      ...slices('fin', [1.3, 2.45], [2.6, 4.45], [4.2, 5.6, 7.1], true),
      // The gear: the nose leg, and each main leg with its wheel and door.
      { name: 'noseGear', box: [-0.6, 0.6, -0.05, 0.85, -5.3, -3.6] },
      { name: 'mainGear', box: [1.0, 2.3, -0.05, 0.9, 0.4, 2.7], mirror: true },
    ],
  },
  {
    name: 'APACHE',
    file: 'assets/models/military/ah-64-apache.glb',
    regions: [
      // The nose sensor turret, the tandem cockpit (with the chin gun under it), the fuselage, and the engine nacelles
      // out to their exhausts.
      { name: 'sensor', box: [-0.55, 0.55, 0.6, 2.6, -7.1, -6.4] },
      ...slices('cockpit', [-1.1, 1.1], [0.15, 3.0], [-6.4, -5.2, -4.0, -3.2]),
      ...slices('centre', [-1.0, 1.0], [0.5, 3.1], [-3.2, -2.0, -0.6, 0.5, 1.6]),
      ...slices('nacelle', [0.7, 1.95], [1.5, 3.1], [-3.3, -1.8, -0.4, 1.0], true),
      // The mast and hub with the blades' roots; the blades themselves are the rotor disc's.
      { name: 'hub', box: [-0.75, 0.75, 3.0, 4.95, -2.8, -1.1] },
      // The stub wings with their rocket pods and missile rails, and the main wheels.
      { name: 'stub', box: [1.0, 3.05, 0.35, 1.95, -3.3, -0.5], mirror: true },
      { name: 'mainGear', box: [0.4, 1.4, -0.05, 0.65, -3.3, -1.9], mirror: true },
      // The tail boom in slices as it narrows and rises, the tailplane, the fin, the tail rotor and the tail wheel.
      ...slices('boom', [-0.75, 0.75], [0.4, 2.3], [1.6, 3.5, 5.5, 7.0]),
      { name: 'tailplane', box: [-2.3, 2.3, 0.5, 1.4, 6.8, 8.3] },
      { name: 'fin', box: [-0.6, 0.4, 0.4, 4.2, 7.0, 9.1] },
      { name: 'tailRotor', box: [-1.05, -0.4, 1.7, 4.6, 7.0, 9.9] },
      { name: 'tailWheel', box: [-0.4, 0.4, -0.05, 0.8, 8.0, 9.0] },
    ],
  },
  {
    name: 'BLACK_HAWK',
    file: 'assets/models/military/uh-60-black-hawk.glb',
    regions: [
      // The nose, the cabin, and the wider aft cabin under the engines.
      ...slices('nose', [-1.3, 1.3], [0.55, 3.2], [-6.95, -5.8, -4.6]),
      ...slices('cabin', [-1.4, 1.4], [0.55, 3.45], [-4.6, -3.0, -1.4, -0.3]),
      ...slices('aft', [-1.65, 1.65], [0.55, 3.45], [-0.3, 0.5, 1.3]),
      { name: 'hub', box: [-0.9, 0.9, 3.0, 4.45, -2.9, -1.0] },
      // The stub wings and their pylons, the struts under them (inboard of where the model's fuel tanks hang: the game
      // leaves the tanks off, door-gun-view.ts), the Hellfire racks it hangs from the outboard pylons, and the main wheels.
      { name: 'esss', box: [1.45, 3.65, 1.9, 2.9, -4.8, -1.6], mirror: true },
      { name: 'strut', box: [1.45, 2.6, 1.0, 1.9, -4.8, -1.6], mirror: true },
      { name: 'rack', box: [2.74, 3.44, 1.38, 1.95, -3.6, -1.95], mirror: true, solid: true },
      { name: 'mainGear', box: [0.9, 1.9, -0.05, 0.8, -3.8, -2.4], mirror: true },
      // The tail boom, the fin in two slices along its sweep, the stabilator, the tail rotor and the tail wheel.
      ...slices('boom', [-0.8, 0.8], [0.6, 2.8], [1.3, 3.3, 5.3, 6.6]),
      ...slices('fin', [-0.6, 0.6], [0.9, 4.3], [6.6, 7.8, 9.4]),
      { name: 'stabilator', box: [-2.35, 2.35, 0.9, 2.2, 7.2, 8.6] },
      { name: 'tailRotor', box: [-0.9, 0.7, 2.4, 5.35, 7.6, 10.0] },
      { name: 'tailWheel', box: [-0.4, 0.4, -0.05, 1.0, 5.4, 6.5] },
    ],
  },
];

async function loadMesh(file: string): Promise<{ v: Float32Array; i: Uint32Array }> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(readFileSync(join(ROOT, file)));
  const v: number[] = [];
  const idx: number[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const base = v.length / 3;
      const p = [0, 0, 0];
      for (let k = 0; k < pos.getCount(); k++) {
        pos.getElement(k, p);
        const [x, y, z] = p as [number, number, number];
        v.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      }
      const ind = prim.getIndices();
      if (ind) for (let k = 0; k < ind.getCount(); k++) idx.push(base + ind.getScalar(k));
      else for (let k = 0; k < pos.getCount(); k++) idx.push(base + k);
    }
  }
  return { v: new Float32Array(v), i: new Uint32Array(idx) };
}

type P = [number, number, number];

/** Sutherland-Hodgman: the part of a polygon inside an axis-aligned box. */
function clip(poly: P[], b: Box): P[] {
  let out = poly;
  for (let axis = 0; axis < 3; axis++) {
    for (const [bound, keepBelow] of [
      [b[axis * 2]!, false],
      [b[axis * 2 + 1]!, true],
    ] as const) {
      const input = out;
      out = [];
      for (let k = 0; k < input.length; k++) {
        const a = input[k]!;
        const c = input[(k + 1) % input.length]!;
        const ina = keepBelow ? a[axis]! <= bound : a[axis]! >= bound;
        const inc = keepBelow ? c[axis]! <= bound : c[axis]! >= bound;
        if (ina) out.push(a);
        if (ina !== inc) {
          const t = (bound - a[axis]!) / (c[axis]! - a[axis]!);
          out.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t]);
        }
      }
      if (!out.length) return out;
    }
  }
  return out;
}

/** Unit directions spread over the sphere (a subdivided icosahedron). */
function directions(level: number): P[] {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts: P[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = (p: P): P => {
    const l = Math.hypot(...p);
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  verts = verts.map(norm);
  for (let l = 0; l < level; l++) {
    const mid = new Map<string, number>();
    const m = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let k = mid.get(key);
      if (k === undefined) {
        const [p, q] = [verts[a]!, verts[b]!];
        k = verts.push(norm([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2])) - 1;
        mid.set(key, k);
      }
      return k;
    };
    faces = faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [m(a!, b!), m(b!, c!), m(c!, a!)];
      return [[a!, ab, ca], [b!, bc, ab], [c!, ca, bc], [ab, bc, ca]];
    });
  }
  return verts;
}

/** Hull vertices kept per part: plenty for a smooth fuselage slice, cheap for Rapier's GJK. */
const MAX_VERTS = 32;

/** The convex hull's vertices of `pts`, at most MAX_VERTS (the extremes along spread directions), rounded to the cm. */
function hull(pts: P[]): number[] {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const shapeOf = (q: P[]): Float32Array => {
    const c = world.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(q.flat()))!);
    const v = (c.shape as RAPIER.ConvexPolyhedron).vertices;
    world.removeCollider(c, false);
    return v;
  };
  let v = shapeOf(pts);
  for (let level = 2; v.length / 3 > MAX_VERTS && level >= 0; level--) {
    const verts: P[] = [];
    for (let k = 0; k < v.length; k += 3) verts.push([v[k]!, v[k + 1]!, v[k + 2]!]);
    const keep = new Set<number>();
    for (const d of directions(level)) {
      let best = -Infinity;
      let at = 0;
      verts.forEach((p, k) => {
        const s = p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
        if (s > best) [best, at] = [s, k];
      });
      keep.add(at);
    }
    v = shapeOf([...keep].map((k) => verts[k]!));
  }
  world.free();
  return [...v].map((n) => Math.round(n * 100) / 100);
}

/** Triangles smaller than this (m²) are slivers: invisible, but they would stretch a hull to wherever they sit. */
const MIN_AREA = 1e-4;

function area(a: P, b: P, c: P): number {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}

/** The model's triangles clipped to a region, as points. */
function regionPoints(mesh: { v: Float32Array; i: Uint32Array }, b: Box): P[] {
  const out: P[] = [];
  const at = (k: number): P => [mesh.v[k * 3]!, mesh.v[k * 3 + 1]!, mesh.v[k * 3 + 2]!];
  for (let t = 0; t < mesh.i.length; t += 3) {
    const tri = [at(mesh.i[t]!), at(mesh.i[t + 1]!), at(mesh.i[t + 2]!)];
    // Collapsed triangles (slivers the import's decimation left, zero area) are nothing anyone sees: skip them.
    if (area(tri[0]!, tri[1]!, tri[2]!) < MIN_AREA) continue;
    // Quick reject: all three corners past one face of the box.
    let outside = false;
    for (let axis = 0; axis < 3 && !outside; axis++) {
      if (tri.every((p) => p[axis]! < b[axis * 2]!) || tri.every((p) => p[axis]! > b[axis * 2 + 1]!)) outside = true;
    }
    if (!outside) out.push(...clip(tri, b));
  }
  return out;
}

/** Orthographic previews: the mesh in grey, each hull's silhouette outlined. Top, side and front, one PNG. */
async function views(model: Model, mesh: { v: Float32Array; i: Uint32Array }, parts: number[][], dir: string): Promise<void> {
  const S = 60; // px per m
  let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < mesh.v.length; k += 3) {
    [x0, x1] = [Math.min(x0, mesh.v[k]!), Math.max(x1, mesh.v[k]!)];
    [y0, y1] = [Math.min(y0, mesh.v[k + 1]!), Math.max(y1, mesh.v[k + 1]!)];
    [z0, z1] = [Math.min(z0, mesh.v[k + 2]!), Math.max(z1, mesh.v[k + 2]!)];
  }
  // Panels: top (x right, z down), side (z right, y up), front (x right, y up).
  const panels = [
    { u: 0, v: 2, flipV: false, w: x1 - x0, h: z1 - z0, ou: x0, ov: z0 },
    { u: 2, v: 1, flipV: true, w: z1 - z0, h: y1 - y0, ou: z0, ov: y0 },
    { u: 0, v: 1, flipV: true, w: x1 - x0, h: y1 - y0, ou: x0, ov: y0 },
  ];
  const pad = 20;
  const W = Math.ceil(Math.max(...panels.map((p) => p.w)) * S) + pad * 2;
  const heights = panels.map((p) => Math.ceil(p.h * S) + pad * 2);
  const H = heights.reduce((a, b) => a + b, 0);
  const img = Buffer.alloc(W * H * 3, 255);
  const plot = (px: number, py: number, c: P): void => {
    if (px < 0 || py < 0 || px >= W || py >= H) return;
    const o = (Math.floor(py) * W + Math.floor(px)) * 3;
    img[o] = c[0];
    img[o + 1] = c[1];
    img[o + 2] = c[2];
  };
  let top = 0;
  panels.forEach((pn, n) => {
    const toPx = (p: ArrayLike<number>): [number, number] => {
      const u = (p[pn.u]! - pn.ou) * S + pad;
      const vv = (p[pn.v]! - pn.ov) * S;
      return [u, top + pad + (pn.flipV ? pn.h * S - vv : vv)];
    };
    // Mesh: fill each projected triangle.
    for (let t = 0; t < mesh.i.length; t += 3) {
      const a = toPx(mesh.v.subarray(mesh.i[t]! * 3));
      const b = toPx(mesh.v.subarray(mesh.i[t + 1]! * 3));
      const c = toPx(mesh.v.subarray(mesh.i[t + 2]! * 3));
      const [minx, maxx] = [Math.floor(Math.min(a[0], b[0], c[0])), Math.ceil(Math.max(a[0], b[0], c[0]))];
      const [miny, maxy] = [Math.floor(Math.min(a[1], b[1], c[1])), Math.ceil(Math.max(a[1], b[1], c[1]))];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-6) continue;
      for (let py = miny; py <= maxy; py++)
        for (let px = minx; px <= maxx; px++) {
          const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
          const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
          if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) plot(px, py, [175, 180, 190]);
        }
    }
    // Hulls: the 2D hull of each part's projected vertices, outlined.
    parts.forEach((part, k) => {
      const pts: [number, number][] = [];
      for (let i = 0; i < part.length; i += 3) pts.push(toPx(part.slice(i, i + 3)));
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const cross = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lower: [number, number][] = [];
      for (const p of pts) {
        while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
        lower.push(p);
      }
      const upper: [number, number][] = [];
      for (const p of [...pts].reverse()) {
        while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
        upper.push(p);
      }
      const ring = [...lower.slice(0, -1), ...upper.slice(0, -1)];
      const hue = (k * 137.5) % 360;
      const col = hsl(hue);
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
        const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
        for (let s = 0; s <= steps; s++) plot(a[0] + ((b[0] - a[0]) * s) / Math.max(1, steps), a[1] + ((b[1] - a[1]) * s) / Math.max(1, steps), col);
      }
    });
    // Ground line on the side and front views, and a metre grid (darker every 5 m) through the model's origin.
    if (pn.flipV) for (let px = 0; px < W; px++) plot(px, top + pad + pn.h * S + 1, [40, 120, 40]);
    if (process.argv.includes('--grid')) {
      for (let m = Math.ceil(pn.ou); m <= pn.ou + pn.w; m++) for (let py = top; py < top + heights[n]!; py += 2) plot((m - pn.ou) * S + pad, py, m % 5 ? [225, 225, 225] : [150, 150, 150]);
      for (let m = Math.ceil(pn.ov); m <= pn.ov + pn.h; m++) {
        const py = top + pad + (pn.flipV ? pn.h * S - (m - pn.ov) * S : (m - pn.ov) * S);
        for (let px = 0; px < W; px += 2) plot(px, py, m % 5 ? [225, 225, 225] : [150, 150, 150]);
      }
    }
    top += heights[n]!;
  });
  mkdirSync(dir, { recursive: true });
  await sharp(img, { raw: { width: W, height: H, channels: 3 } }).png().toFile(join(dir, `${model.name.toLowerCase()}-hull.png`));
}

function hsl(h: number): P {
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.45 - 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

async function main(): Promise<void> {
  await RAPIER.init();
  const at = process.argv.indexOf('--views');
  const viewDir = at > 0 ? process.argv[at + 1] : undefined;
  let out = `/**\n * The military aircraft's collision shapes: convex hulls fitted to their meshes, in the model's frame (m; nose on -Z,\n * +Y up, wheels on y = 0). Each array is one hull's vertices, x, y, z after another.\n *\n * GENERATED by tools/assets/src/fit-hulls.ts from assets/models/military. Don't edit by hand: re-run it.\n */\n`;
  for (const model of MODELS) {
    const mesh = await loadMesh(model.file);
    const parts: number[][] = [];
    for (const r of model.regions) {
      for (const flip of r.mirror ? [1, -1] : [1]) {
        const b: Box = flip === 1 ? r.box : [-r.box[1], -r.box[0], r.box[2], r.box[3], r.box[4], r.box[5]];
        const pts = r.solid ? [0, 1, 2, 3, 4, 5, 6, 7].map((c): P => [b[c & 1 ? 1 : 0], b[c & 2 ? 3 : 2], b[c & 4 ? 5 : 4]]) : regionPoints(mesh, b);
        if (pts.length < 4) {
          console.warn(`${model.name} ${r.name}${flip < 0 ? ' (mirror)' : ''}: empty region`);
          continue;
        }
        parts.push(hull(pts));
      }
    }
    const verts = parts.reduce((n, p) => n + p.length / 3, 0);
    console.log(`${model.name}: ${parts.length} hulls, ${verts} vertices`);
    out += `\nexport const ${model.name}_HULL: readonly (readonly number[])[] = [\n${parts.map((p) => `  [${p.join(', ')}],`).join('\n')}\n];\n`;
    if (viewDir) await views(model, mesh, parts, viewDir);
  }
  writeFileSync(join(ROOT, 'packages/shared/src/aircraft-hulls.ts'), out);
}

await main();
