import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MIAMI_SHELTER, type MiamiFurnitureKind } from '@game/shared/miami-tables';

/**
 * The street furniture no model exists for (#1442: nothing to reuse), built in code from a few boxes and tubes: the bus
 * shelter, the bus-stop sign post, the pay station, the newspaper box and the bike rack. Each is one geometry with a
 * vertex colour, a uv into one small atlas (furniture-atlas.ts: the sign's face, the shelter's poster, the pay
 * station's screen, a newspaper behind the box's window; plain parts point at its white corner) and a `glow` (1 where
 * it lights at night: the shelter's ad and its ceiling strip). Local frame: feet at y 0, local -z toward the street
 * (the newspaper box's window and the pay station's screen face the walk: see each), x along the kerb.
 *
 * Dimensions are estimates (docs/miami/approximations.md, "Small street furniture").
 */

/** Atlas regions (u0, v0, u1, v1; v up from the bottom, as three's uvs). The atlas is ATLAS_W x ATLAS_H px. */
export const ATLAS_W = 512;
export const ATLAS_H = 256;
const px = (x0: number, y0: number, x1: number, y1: number): readonly [number, number, number, number] => [x0 / ATLAS_W, 1 - y1 / ATLAS_H, x1 / ATLAS_W, 1 - y0 / ATLAS_H];
export const ATLAS = {
  /** Plain white: solid-colour parts (their vertex colour is the colour). */
  white: px(0, 0, 32, 32),
  /** The bus-stop sign's face: the bus pictogram and BUS STOP (128 x 160 px). */
  sign: px(32, 0, 160, 160),
  /** The shelter's backlit poster (128 x 224 px): a travel poster, no brand. */
  ad: px(160, 0, 288, 224),
  /** The pay station's front: screen, keypad, the blue P. */
  pay: px(288, 0, 352, 112),
  /** A newspaper behind the box's window. */
  news: px(352, 0, 416, 64),
} as const;
type Region = keyof typeof ATLAS;

interface Part {
  g: THREE.BufferGeometry;
  colour: number;
  glow: number;
}

const WHITE_UV = [(ATLAS.white[0] + ATLAS.white[2]) / 2, (ATLAS.white[1] + ATLAS.white[3]) / 2] as const;

/** A geometry's uvs all at the atlas's white corner. */
function plainUv(g: THREE.BufferGeometry): void {
  const n = g.attributes.position!.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) uv.set(WHITE_UV, i * 2);
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** A plain box (width x, height y, depth z) centred at (x, y, z). */
function box(parts: Part[], w: number, h: number, d: number, x: number, y: number, z: number, colour: number, glow = 0): void {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  plainUv(g);
  parts.push({ g, colour, glow });
}

/**
 * A textured quad (an atlas region) of width w and height h, centred at (x, y, z), facing `normal` ('+x', '-x', '+z' or
 * '-z'); the picture upright, read from the front.
 */
function quad(parts: Part[], region: Region, w: number, h: number, x: number, y: number, z: number, normal: '+x' | '-x' | '+z' | '-z', glow = 0, colour = 0xffffff): void {
  const g = new THREE.PlaneGeometry(w, h);
  // PlaneGeometry faces +z with its uvs 0..1; map them into the region.
  const [u0, v0, u1, v1] = ATLAS[region];
  const uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  if (normal === '-z') g.rotateY(Math.PI);
  else if (normal === '+x') g.rotateY(Math.PI / 2);
  else if (normal === '-x') g.rotateY(-Math.PI / 2);
  g.translate(x, y, z);
  parts.push({ g, colour, glow });
}

/** An upright tube (radius r, from y0 to y1) at (x, z). */
function post(parts: Part[], r: number, y0: number, y1: number, x: number, z: number, colour: number, segments = 8): void {
  const g = new THREE.CylinderGeometry(r, r, y1 - y0, segments, 1, true).translate(x, (y0 + y1) / 2, z);
  plainUv(g);
  parts.push({ g, colour, glow: 0 });
}

/** A tube along a polyline (an inverted U), `radial` sides round. */
function tube(parts: Part[], points: readonly THREE.Vector3[], r: number, colour: number, radial = 5): void {
  const curve = new THREE.CatmullRomCurve3([...points], false, 'catmullrom', 0);
  const g = new THREE.TubeGeometry(curve, points.length * 2, r, radial, false);
  plainUv(g);
  parts.push({ g, colour, glow: 0 });
}

/** Merges parts into one non-indexed geometry with `color` (linear, from sRGB) and `glow`. */
function merge(parts: Part[]): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    if (g !== p.g) p.g.dispose();
    const n = g.attributes.position!.count;
    const c = new THREE.Color().setHex(p.colour, THREE.SRGBColorSpace);
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(p.glow), 1));
    out.push(g);
  }
  const merged = mergeGeometries(out)!;
  for (const g of out) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

const FRAME = 0x5b6168;
const ROOF = 0xd9dcdf;
const STEEL = 0x8c9399;
const GALVANISED = 0x9aa1a7;
const DARK = 0x2f3337;
/** A newspaper box's parts that take its livery colour (its `glow`: see newspaperBox). */
export const NEWS_TINT = 1;

/** The shelter's opaque parts (frame, roof, ad box, bench): one geometry. */
function shelter(): THREE.BufferGeometry {
  const s = MIAMI_SHELTER;
  const parts: Part[] = [];
  const hx = s.length / 2 - 0.06;
  const front = -s.depth / 2 + 0.06;
  // Four posts and the back's top and bottom rails.
  for (const x of [-hx, hx]) {
    box(parts, 0.08, s.roofY, 0.08, x, s.roofY / 2, front, FRAME);
    box(parts, 0.08, s.roofY, 0.08, x, s.roofY / 2, s.backZ, FRAME);
  }
  box(parts, s.length - 0.1, 0.06, 0.06, 0, 0.16, s.backZ, FRAME);
  box(parts, s.length - 0.1, 0.06, 0.06, 0, s.roofY - 0.08, s.backZ, FRAME);
  // The roof slab (a little proud of the posts all round) and its lit strip underneath.
  box(parts, s.length + 0.1, s.height - s.roofY, s.depth + 0.12, 0, (s.roofY + s.height) / 2, 0, ROOF);
  box(parts, s.length - 0.8, 0.025, 0.14, 0, s.roofY - 0.012, -0.1, 0xffffff, 1);
  // The ad panel at the +x end: a frame box, its two faces the backlit poster.
  const ad = s.ad;
  const adZ = s.backZ - ad.depth / 2;
  const adH = ad.top - 0.2;
  box(parts, ad.thick, adH + 0.08, ad.depth, ad.x, 0.2 + adH / 2, adZ, FRAME);
  for (const sign of [1, -1] as const) quad(parts, 'ad', ad.depth - 0.12, adH - 0.12, ad.x + sign * (ad.thick / 2 + 0.003), 0.2 + adH / 2, adZ, sign > 0 ? '+x' : '-x', 1);
  // The bench inside, against the glass: a slatted seat (one board) on two legs.
  box(parts, 2.0, 0.05, 0.36, -0.4, 0.46, s.backZ - 0.24, STEEL);
  for (const x of [-1.25, 0.45]) box(parts, 0.06, 0.44, 0.3, x, 0.22, s.backZ - 0.24, FRAME);
  return merge(parts);
}

/** The shelter's glass back (its own transparent draw). */
function shelterGlass(): THREE.BufferGeometry {
  const s = MIAMI_SHELTER;
  const parts: Part[] = [];
  box(parts, s.length - 0.16, s.roofY - 0.3, 0.02, 0, 0.17 + (s.roofY - 0.3) / 2, s.backZ, 0xbfd6dc);
  return merge(parts);
}

/** The bus-stop sign post: a 3.0 m galvanised post, the sign across the kerb (facing traffic both ways). */
function signPost(): THREE.BufferGeometry {
  const parts: Part[] = [];
  post(parts, 0.035, 0, 3.0, 0, 0, GALVANISED);
  box(parts, 0.08, 0.04, 0.08, 0, 3.0, 0, GALVANISED);
  // The plate: 0.45 m wide out over the street side, 0.56 m high, its faces along the kerb.
  const w = 0.45;
  const h = 0.56;
  const y = 3.0 - h / 2 - 0.06;
  const z = -w / 2 - 0.04;
  box(parts, 0.02, h, w, 0, y, z, 0xe9ecef);
  quad(parts, 'sign', w - 0.02, h - 0.02, 0.0115, y, z, '+x');
  quad(parts, 'sign', w - 0.02, h - 0.02, -0.0115, y, z, '-x');
  // Two clamps.
  for (const cy of [y - 0.2, y + 0.2]) box(parts, 0.09, 0.03, 0.09, 0, cy, 0, GALVANISED);
  return merge(parts);
}

/** The pay station (1.6 m): a plinth, the cabinet, a rounded cap; its screen and keypad face the walk (+z). */
function payStation(): THREE.BufferGeometry {
  const parts: Part[] = [];
  box(parts, 0.3, 0.1, 0.24, 0, 0.05, 0, DARK);
  box(parts, 0.36, 1.32, 0.28, 0, 0.1 + 0.66, 0, 0x3d4247);
  box(parts, 0.38, 0.16, 0.3, 0, 1.42 + 0.08, 0, 0x2a7fc1);
  quad(parts, 'pay', 0.3, 0.52, 0, 1.08, 0.142, '+z');
  return merge(parts);
}

/**
 * The newspaper box: on four short legs, a coin box, its window (a paper behind it) facing the walk (-z). Its body and
 * lid carry `glow` 1, which on this kind marks what takes the box's per-instance livery colour (NEWS_TINT: the view's
 * newspaper material reads it as a tint mask; nothing on a newspaper box lights): the legs, window and coin box keep
 * their own colours.
 */
function newspaperBox(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (const x of [-0.2, 0.2]) for (const z of [-0.17, 0.17]) box(parts, 0.04, 0.26, 0.04, x, 0.13, z, 0x4a4d50);
  box(parts, 0.5, 0.74, 0.44, 0, 0.26 + 0.37, 0, 0xffffff, NEWS_TINT);
  box(parts, 0.52, 0.05, 0.46, 0, 1.025, 0, 0xffffff, NEWS_TINT);
  quad(parts, 'news', 0.38, 0.3, 0, 0.78, -0.222, '-z');
  box(parts, 0.12, 0.14, 0.03, 0.14, 0.98 - 0.1, -0.23, 0x2b2b2b);
  return merge(parts);
}

/** The bike rack: two inverted U hoops (0.9 m high, 0.6 m wide) in a row along the kerb. */
function bikeRack(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (const cx of [-0.55, 0.55]) {
    const pts: THREE.Vector3[] = [new THREE.Vector3(cx - 0.3, 0, 0), new THREE.Vector3(cx - 0.3, 0.6, 0)];
    for (let k = 1; k < 8; k++) {
      const a = Math.PI - (k / 8) * Math.PI;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * 0.3, 0.6 + Math.sin(a) * 0.3, 0));
    }
    pts.push(new THREE.Vector3(cx + 0.3, 0.6, 0), new THREE.Vector3(cx + 0.3, 0, 0));
    tube(parts, pts, 0.024, GALVANISED);
  }
  return merge(parts);
}

/** Low's parking meter (about 50 triangles against the model's 600 at its LOD 1): a post and a two-faced head. */
function parkingMeter(): THREE.BufferGeometry {
  const parts: Part[] = [];
  post(parts, 0.04, 0, 1.02, 0, 0, 0x6d747a, 6);
  box(parts, 0.2, 0.3, 0.15, 0, 1.17, 0, 0x34495c);
  box(parts, 0.16, 0.06, 0.12, 0, 1.35, 0, 0x8c9399);
  quad(parts, 'pay', 0.12, 0.14, 0, 1.2, 0.077, '+z');
  quad(parts, 'pay', 0.12, 0.14, 0, 1.2, -0.077, '-z');
  return merge(parts);
}

/**
 * Low's fire hydrant (about 90 triangles against the model's 1,300 at its LOD 1): a red barrel on a flange, a domed
 * bonnet with its nut, and two hose outlets along the kerb and one pumper outlet facing the street.
 */
function hydrant(): THREE.BufferGeometry {
  const parts: Part[] = [];
  const red = 0xa3352b;
  post(parts, 0.13, 0, 0.05, 0, 0, 0x5a5f63, 8);
  post(parts, 0.1, 0.05, 0.62, 0, 0, red, 8);
  const cap = new THREE.CylinderGeometry(0.03, 0.115, 0.14, 8, 1).translate(0, 0.69, 0);
  plainUv(cap);
  parts.push({ g: cap, colour: red, glow: 0 });
  post(parts, 0.025, 0.76, 0.8, 0, 0, 0x8c9399, 5);
  // The outlets: two along the kerb (x), the pumper toward the street (-z).
  for (const sx of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.035, 0.035, 0.09, 6, 1, false).rotateZ(Math.PI / 2).translate(sx * 0.13, 0.46, 0);
    plainUv(g);
    parts.push({ g, colour: red, glow: 0 });
  }
  const pumper = new THREE.CylinderGeometry(0.05, 0.05, 0.09, 6, 1, false).rotateX(Math.PI / 2).translate(0, 0.42, -0.13);
  plainUv(pumper);
  parts.push({ g: pumper, colour: red, glow: 0 });
  return merge(parts);
}

/** Kinds kit-built on Low only, in place of their model (Low's triangle limit: 40,000 for all the furniture in view). */
export const LOW_KIT_BUILDERS: Partial<Record<MiamiFurnitureKind, () => THREE.BufferGeometry>> = {
  'parking-meter': parkingMeter,
  hydrant,
};

/** The kit-built kinds and their geometry builders. */
export const KIT_BUILDERS: Partial<Record<MiamiFurnitureKind, () => THREE.BufferGeometry>> = {
  'bus-shelter': shelter,
  'bus-stop-sign': signPost,
  'pay-station': payStation,
  'newspaper-box': newspaperBox,
  'bike-rack': bikeRack,
};

export { shelterGlass };

/** Triangles of a kit kind's geometry (Low's kit where it has one; tests: the budget). */
export function kitTriangles(kind: MiamiFurnitureKind): number {
  const build = kind === 'bus-shelter' ? () => mergeGeometries([shelter(), shelterGlass()])! : (KIT_BUILDERS[kind] ?? LOW_KIT_BUILDERS[kind]);
  if (!build) return 0;
  const g = build();
  const t = g.attributes.position!.count / 3;
  g.dispose();
  return t;
}
