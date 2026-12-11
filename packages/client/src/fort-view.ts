import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, float, floor, fract, fwidth, hash, max, min, mix, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import {
  CAUSEWAY_WIDTH,
  FORT_APOTHEM,
  FORT_CENTRE,
  FORT_GATE,
  FORT_GATE_SIDE,
  FORT_HALF_SIDE,
  FORT_HEIGHT,
  FORT_MOAT,
  FORT_PARAPET,
  FORT_SIDES,
  FORT_WALKWAY,
  FORT_WALL,
  FORT_FLANK_AT,
  FORT_ROAD_END_Z,
  CASEMATE,
  CASEMATE_LANDING,
  FORT_GUNS,
  FORT_GUN_PIVOT,
  curtainGunsAlong,
  fortGunPivot,
  fortGunRest,
  type FortGun,
  type MannedGun,
  CASEMATE_SIDES,
  fortProps,
  type FortProp,
  bastionMiddle,
  basinInner,
  casemateParts,
  edgeBox,
  fortBastion,
  fortPoint,
  fortPolygon,
  fortSide,
  offsetPolygon,
  type StaticBox,
} from '@game/shared';
import { paint } from './rental-shack-view';

/**
 * Fort Boomer (shared world/fort-boomer.ts has the plan, the moat and the colliders): a brick star fort, five
 * curtain walls in a pentagon and an arrowhead bastion on every corner, with granite trim, gun ports and a parapet,
 * guns on the walkway and the bastions' faces, a stone sentry box on each bastion's point, an arched gate in the south
 * curtain with its doors swung open, casemate arches round the parade ground and a flagstaff; and round it the moat's
 * brick-lined banks and water following the star, with the causeway over it to the gate. Three meshes (brick, the vertex-coloured trim, the water): three draws,
 * hidden past the draw distance; the guns' barrels (one instanced draw); and the casemates' furnishings (one more draw,
 * only within the profile's furniture range).
 */

const GRANITE = 0xb9b4a8;
const GRANITE_DARK = 0x8f8a80;
const SHADOW = 0x1c1714;
const WALKWAY = 0x8d8577;
const PAVING = 0xa29a8c;
const TIMBER = 0x5a3e2a;
const IRON = 0x24262a;
const POLE = 0xe9e6de;
const FLAG = 0x2c4f86;
const FLAG_STRIPE = 0xf1ede2;
const MUD = 0x3a3a2c;
const WOOL = 0x6d6a55;
const LINEN = 0xd9d3c2;
const OAK = 0x7a5a3a;
const CRATE = 0x9a7a52;
const GLASS = 0xffd88a;

/** A brick in the pattern (m): a little larger than life, so the courses still read from across the bay. */
const BRICK_W = 0.46;
const BRICK_H = 0.16;
/** Half a mortar joint's width (m). */
const JOINT = 0.012;

/** The embrasures' width in the curtains' parapets, over each gun (m). */
const EMBRASURE = 1.4;

/** Non-indexed and vertex-coloured, to merge with the trim. */
const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);

/**
 * World-metre UVs for brick: along each face and up it (u across a face, v its height), or x and z on a face that
 * looks up. Non-indexed geometry in world space.
 */
function brickUVs(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.computeVertexNormals();
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  const out = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [nx, ny, nz] = [n.getX(i), n.getY(i), n.getZ(i)];
    const flat = Math.hypot(nx, nz);
    if (Math.abs(ny) > 0.7 || flat < 1e-6) {
      out[i * 2] = x;
      out[i * 2 + 1] = z;
    } else {
      // Along the face: the horizontal direction square to its normal.
      out[i * 2] = (x * -nz + z * nx) / flat;
      out[i * 2 + 1] = y;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(out, 2));
  if (geo.getAttribute('color')) geo.deleteAttribute('color');
  return geo;
}

/** A box of the given size, turned to face side k's normal (its x along the side, z out), at a point in side k's frame. */
function sideBox(k: number, w: number, h: number, d: number, along: number, out: number, y: number): THREE.BufferGeometry {
  const c = fortPoint(k, along, out);
  return new THREE.BoxGeometry(w, h, d).rotateY(-fortSide(k)).translate(c.x, y, c.z);
}

/** A flat shape (x across, y up) standing square to side k's normal, `out` from the middle, facing outward (or inward). */
function sideShape(k: number, shape: THREE.Shape, along: number, out: number, y: number, inward: boolean): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, 6);
  // (Turned onto the side below, +z faces in toward the parade ground: half a turn first to face out.)
  if (!inward) g.rotateY(Math.PI);
  const c = fortPoint(k, along, out);
  // ShapeGeometry faces +z: turned so +z is the side's normal (as sideBox's z).
  return g.translate(0, y, 0).rotateY(-fortSide(k)).translate(c.x, 0, c.z);
}

/** An arch: a rectangle `w` wide and `h` to its springing, under a half circle. */
function archShape(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h);
  s.absarc(0, h, w / 2, 0, Math.PI, false);
  s.lineTo(-w / 2, 0);
  return s;
}

/** Where the moat's banks reach its floor, in from each edge (m). */
const BANK_RUN = -FORT_MOAT.floor / FORT_MOAT.bank;

/** A box from the shared plan's StaticBox (centre, half-sizes, turn about +y). */
function boxOf(b: StaticBox): THREE.BufferGeometry {
  return new THREE.BoxGeometry(2 * b.hx, 2 * b.hy, 2 * b.hz).rotateY(b.ry ?? 0).translate(b.x, b.y, b.z);
}

/** A sloped band between two outlines of the same corners, `top` at height y0 and `bottom` at y1. */
function band(top: readonly (readonly [number, number])[], bottom: readonly (readonly [number, number])[], y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const n = top.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const q = [[...top[i]!, y0], [...top[j]!, y0], [...bottom[j]!, y1], [...bottom[i]!, y1]].map(([x, z, y]) => [x!, y!, z!]);
    pos.push(...q[0]!, ...q[2]!, ...q[1]!, ...q[0]!, ...q[3]!, ...q[2]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** A flat ring between an outer and an inner outline at height y (earcut), facing up. */
function flatRing(outer: readonly (readonly [number, number])[], hole: readonly (readonly [number, number])[], y: number): THREE.BufferGeometry {
  const v = (p: readonly (readonly [number, number])[]) => p.map(([x, z]) => new THREE.Vector2(x, z));
  const shape = new THREE.Shape(v(outer));
  shape.holes.push(new THREE.Path(v(hole)));
  // ShapeGeometry lies in x/y: x/y become x/z, turned to face up.
  const g = new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2).translate(0, y, 0);
  g.deleteAttribute('uv');
  const flip = g.getAttribute('normal').getY(0) < 0;
  if (flip) {
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * A slab along the line p to q, from `from` to `to` metres in from it (negative is out past it), toward `inside`,
 * between heights y0 and y1, a little longer than the line so neighbours meet at the corners.
 */
function slab(p: readonly [number, number], q: readonly [number, number], inside: readonly [number, number], y0: number, y1: number, from: number, to: number): THREE.BufferGeometry {
  const b = edgeBox(p, q, inside, y0, y1, to - from);
  const [ex, ez] = [q[0] - p[0], q[1] - p[1]];
  const len = Math.hypot(ex, ez);
  // edgeBox's box sits from 0 to its depth in: moved out by -from, along the inward normal.
  let [nx, nz] = [ez / len, -ex / len];
  if ((inside[0] - p[0]) * nx + (inside[1] - p[1]) * nz < 0) [nx, nz] = [-nx, -nz];
  return boxOf({ ...b, x: b.x + nx * from, z: b.z + nz * from, hx: b.hx + Math.abs(from) + 0.05 });
}

/** A flat triangle list wound to face up. */
function upward(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i += 3) {
    const [ax, az, bx, bz, cx, cz] = [p.getX(i), p.getZ(i), p.getX(i + 1), p.getZ(i + 1), p.getX(i + 2), p.getZ(i + 2)];
    // Up when (b - a) x (c - a) has +y: three's front faces wind counter-clockwise seen from the normal.
    if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) < 0) {
      const [x, y, z] = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, x, y, z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A gun's timber carriage and its wheels (the barrel is FortView's, turned to the gun's aim), its front at the
 * parapet's inner face: the shared plan's gun (world/fort-guns.ts), raised by its lift to fire over a parapet.
 */
function carriage(g: FortGun): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const [nx, nz] = [Math.sin(g.heading), -Math.cos(g.heading)];
  const [tx, tz] = [Math.cos(g.heading), Math.sin(g.heading)];
  const at = (inward: number, across: number) => [g.x - nx * inward + tx * across, g.z - nz * inward + tz * across] as const;
  const [cx, cz] = at(2.2, 0);
  out.push(solid(new THREE.BoxGeometry(1.1, 0.5 + g.lift, 1.6).rotateY(-g.heading).translate(cx, FORT_WALKWAY + (0.5 + g.lift) / 2 + 0.12, cz), TIMBER));
  for (const s of [-0.5, 0.5]) {
    const [wx, wz] = at(2.2, s * 1.15);
    out.push(solid(new THREE.CylinderGeometry(0.38, 0.38, 0.1, 12).rotateZ(Math.PI / 2).rotateY(-g.heading).translate(wx, FORT_WALKWAY + 0.38, wz), IRON));
  }
  return out;
}

/** A gun's barrel in its own frame: the trunnions at the origin, the muzzle forward (-z), 2.6 m of iron tapering to it. */
function barrelGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.14, 0.24, 2.6, 12).rotateX(-Math.PI / 2);
  // Its middle 1.3 m in from the wall's face, the trunnions FORT_GUN_PIVOT in: that much forward of them.
  g.translate(0, 0, -(FORT_GUN_PIVOT - 1.3));
  // The cascabel's knob at the breech.
  const knob = new THREE.SphereGeometry(0.13, 10, 6).translate(0, 0, 1.3 - (FORT_GUN_PIVOT - 1.3) + 0.05);
  const merged = mergeGeometries([g.toNonIndexed(), knob.toNonIndexed()], false)!;
  g.dispose();
  knob.dispose();
  return merged;
}

/** Where a gun at rest points: along its heading, raised a little. */
const restAim = (g: FortGun): { yaw: number; pitch: number } => ({ yaw: fortGunRest(g).yaw, pitch: 0.05 });

/**
 * A sentry box (garita) on a bastion's salient: a round stone turret corbelled out over the point, with a domed cap,
 * a finial and slit windows looking along both faces and out to sea.
 */
function sentryBox(salient: readonly [number, number], mid: readonly [number, number]): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const [dx, dz] = [salient[0] - mid[0], salient[1] - mid[1]];
  const d = Math.hypot(dx, dz);
  // Its middle just inside the point, so it hangs a little over both faces.
  const [x, z] = [salient[0] - (dx / d) * 0.55, salient[1] - (dz / d) * 0.55];
  const r = 0.85;
  const base = FORT_HEIGHT - 1.3;
  // The corbel: a cone narrowing down the point to the string course.
  out.push(solid(new THREE.CylinderGeometry(r, 0.25, 1.3, 16).translate(x, base + 0.65, z), GRANITE));
  out.push(solid(new THREE.CylinderGeometry(r, r, 2.3, 16).translate(x, FORT_HEIGHT + 1.15, z), GRANITE));
  out.push(solid(new THREE.CylinderGeometry(r + 0.12, r + 0.12, 0.2, 16).translate(x, FORT_HEIGHT + 2.4, z), GRANITE_DARK));
  out.push(solid(new THREE.SphereGeometry(r + 0.05, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, FORT_HEIGHT + 2.5, z), GRANITE));
  out.push(solid(new THREE.SphereGeometry(0.16, 8, 6).translate(x, FORT_HEIGHT + 3.45, z), GRANITE_DARK));
  // Three slits, out along the line of the point and either side of it.
  const out0 = Math.atan2(dx, -dz);
  for (const t of [-0.9, 0, 0.9]) {
    const a = out0 + t;
    out.push(solid(new THREE.BoxGeometry(0.16, 0.7, 0.06).rotateY(-a).translate(x + Math.sin(a) * (r + 0.01), FORT_HEIGHT + 1.4, z - Math.cos(a) * (r + 0.01)), SHADOW));
  }
  // Its doorway, facing back across the bastion.
  const back = out0 + Math.PI;
  out.push(solid(new THREE.BoxGeometry(0.6, 1.7, 0.06).rotateY(-back).translate(x + Math.sin(back) * (r + 0.01), FORT_HEIGHT + 0.85, z - Math.cos(back) * (r + 0.01)), SHADOW));
  return out;
}

/**
 * A casemate curtain's trim (its walls and floors are brick, fortBrick): flagstones on the floors, granite treads, rails
 * and the openings' heads, and a gun port per room on each floor (dark in the outer wall's faces, a granite sill outside).
 */
function casemateTrim(k: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const C = CASEMATE;
  const inner = FORT_APOTHEM - FORT_WALL;
  for (const p of casemateParts(k)) {
    if (p.part === 'tread' || p.part === 'rail') out.push(solid(boxOf(p.box), p.part === 'tread' ? GRANITE : GRANITE_DARK));
    // Flagstones over each floor slab (on the roof, the walkway's own flags lie over it).
    else if (p.part === 'floor' && p.box.y < C.floor) out.push(solid(boxOf({ ...p.box, y: C.floor + 0.01, hy: 0.01 }), PAVING));
  }
  // The ground floor's flags, under the rooms and the stair's foot.
  out.push(solid(sideBox(k, 2 * C.half, 0.03, C.back - inner, 0, (inner + C.back) / 2, 0.015), PAVING));
  for (const along of C.bays) {
    for (const [floor, door] of [[0, C.door], [C.floor, C.upperDoor]] as const) {
      // A granite head over the opening, on the parade-ground face, with a keystone.
      out.push(solid(sideBox(k, C.bay + 0.4, 0.25, 0.12, along, inner - 0.05, door + 0.125), GRANITE_DARK));
      out.push(solid(sideBox(k, 0.45, 0.5, 0.16, along, inner - 0.07, door + 0.2), GRANITE));
      // The gun port through the outer wall, dark on both faces, with a sill outside.
      const sill = floor + 1.1;
      out.push(solid(sideBox(k, 0.7, 0.9, 0.06, along, FORT_APOTHEM + 0.02, sill + 0.45), SHADOW));
      out.push(solid(sideBox(k, 0.7, 0.9, 0.06, along, C.back - 0.02, sill + 0.45), SHADOW));
      out.push(solid(sideBox(k, 1.1, 0.16, 0.3, along, FORT_APOTHEM + 0.1, sill - 0.08), GRANITE));
    }
  }
  return out;
}

/**
 * A piece of furniture (shared world/fort-furniture.ts) drawn inside its box: built in the box's own frame (x along
 * it, +z outward, y up from its foot), then turned and moved onto it.
 */
function propGeometry({ kind, box: b }: FortProp): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const [w, h, d] = [2 * b.hx, 2 * b.hy, 2 * b.hz];
  const put = (g: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void => {
    parts.push(solid(g.translate(x, y, z), color));
  };
  if (kind === 'gun') {
    // A garrison carriage: two cheeks on four iron trucks, the barrel run out to the port in the wall behind it.
    for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.12, 0.5, d - 0.1), TIMBER, s * (w / 2 - 0.12), 0.4, 0);
    put(new THREE.BoxGeometry(w - 0.24, 0.1, d - 0.2), TIMBER, 0, 0.2, 0);
    for (const s of [-1, 1]) for (const t of [-1, 1]) put(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10).rotateZ(Math.PI / 2), IRON, s * (w / 2 - 0.06), 0.15, t * (d / 2 - 0.2));
    put(new THREE.CylinderGeometry(0.1, 0.17, 1.5, 10).rotateX(Math.PI / 2), IRON, 0, 0.62, d / 2 - 0.7);
    put(new THREE.SphereGeometry(0.09, 8, 5), IRON, 0, 0.62, d / 2 - 1.5);
  } else if (kind === 'bunk') {
    // Two tiers: corner posts, a frame for each, a straw mattress, a folded blanket and a pillow.
    for (const s of [-1, 1]) for (const t of [-1, 1]) put(new THREE.BoxGeometry(0.07, h, 0.07), OAK, s * (w / 2 - 0.035), h / 2, t * (d / 2 - 0.035));
    for (const y of [0.32, 1.12]) {
      put(new THREE.BoxGeometry(w, 0.08, d), OAK, 0, y, 0);
      put(new THREE.BoxGeometry(w - 0.16, 0.1, d - 0.1), LINEN, 0, y + 0.09, 0);
      put(new THREE.BoxGeometry(0.6, 0.06, d - 0.12), WOOL, -w / 4, y + 0.17, 0);
      put(new THREE.BoxGeometry(0.34, 0.08, d - 0.3), LINEN, w / 2 - 0.3, y + 0.18, 0);
    }
  } else if (kind === 'kegs') {
    // Powder casks on end, each with iron hoops near its heads.
    const n = 3;
    const r = Math.min(d / 2 - 0.02, w / (2 * n) - 0.02);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n);
      put(new THREE.CylinderGeometry(r * 0.88, r * 0.88, h, 10), OAK, x, h / 2, 0);
      put(new THREE.CylinderGeometry(r, r, h * 0.5, 10), OAK, x, h / 2, 0);
      for (const y of [0.12, h - 0.12]) put(new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.04, 10), IRON, x, y, 0);
    }
  } else if (kind === 'crates') {
    // Two crates and one stacked on them, its corners banded.
    put(new THREE.BoxGeometry(w / 2 - 0.06, 0.6, d - 0.04), CRATE, -w / 4, 0.3, 0);
    put(new THREE.BoxGeometry(w / 2 - 0.1, 0.6, d - 0.08), CRATE, w / 4, 0.3, 0);
    put(new THREE.BoxGeometry(w / 2 - 0.2, h - 0.6, d - 0.14), CRATE, -w / 8, 0.6 + (h - 0.6) / 2, 0);
    for (const x of [-w / 4, w / 4]) put(new THREE.BoxGeometry(0.05, 0.62, d + 0.005), OAK, x, 0.3, 0);
  } else {
    // Round shot stacked in a pyramid: three by three, two by two and one on top.
    const r = Math.min(w, d) / 6;
    for (const [n, y] of [[3, r], [2, r + r * Math.SQRT2], [1, r + 2 * r * Math.SQRT2]] as const) {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) put(new THREE.SphereGeometry(r, 6, 4), IRON, (i - (n - 1) / 2) * 2 * r, y, (j - (n - 1) / 2) * 2 * r);
    }
  }
  // (The box's turn alone carries +z inward, as sideBox's: half a turn more first, so +z is out.)
  return parts.map((g) => g.rotateY((b.ry ?? 0) + Math.PI).translate(b.x, b.y - b.hy, b.z));
}

/** A wall lantern on a bracket, standing out from a face at (x, y, z) whose outward normal is heading h. */
function lantern(x: number, y: number, z: number, h: number): THREE.BufferGeometry[] {
  const [nx, nz] = [Math.sin(h), -Math.cos(h)];
  const at = (out: number, dy: number, g: THREE.BufferGeometry, color: number) => solid(g.rotateY(-h).translate(x + nx * out, y + dy, z + nz * out), color);
  return [
    at(0.03, 0, new THREE.BoxGeometry(0.12, 0.2, 0.06), IRON),
    at(0.16, 0.08, new THREE.BoxGeometry(0.04, 0.04, 0.26), IRON),
    at(0.28, -0.08, new THREE.BoxGeometry(0.16, 0.24, 0.16), GLASS),
    at(0.28, 0.07, new THREE.ConeGeometry(0.13, 0.12, 4).rotateY(Math.PI / 4), IRON),
  ];
}

/**
 * The fort's furnishings, near enough to see into its rooms: the casemates' guns, bunks, casks and crates, the round
 * shot by every gun, and a lantern on each arcade pier's face, both floors, and either side of the gate.
 */
export function fortFurniture(): THREE.BufferGeometry[] {
  const out = fortProps().flatMap(propGeometry);
  const inside = FORT_APOTHEM - FORT_WALL;
  for (const k of CASEMATE_SIDES) {
    // The piers between the arches, facing the parade ground.
    const piers = CASEMATE.bays.slice(1).map((b, i) => (b + CASEMATE.bays[i]!) / 2);
    for (const along of piers) {
      for (const y of [2.1, CASEMATE.floor + 2]) {
        const p = fortPoint(k, along, inside);
        out.push(...lantern(p.x, y, p.z, fortSide(k) + Math.PI));
      }
    }
  }
  for (const s of [-1, 1]) {
    const p = fortPoint(FORT_GATE_SIDE, s * (FORT_GATE.width / 2 + 1.2), FORT_APOTHEM + 0.02);
    out.push(...lantern(p.x, FORT_GATE.height - 0.4, p.z, fortSide(FORT_GATE_SIDE)));
  }
  return out.map((geo) => {
    const n = geo.index ? geo.toNonIndexed() : geo;
    if (n.getAttribute('uv')) n.deleteAttribute('uv');
    return n;
  });
}

/** The fort's brick (walls, parapets, the moat's lining, the causeway's sides), with world-metre UVs. */
export function fortBrick(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const body = FORT_APOTHEM - FORT_WALL / 2;
  const parapet = FORT_HEIGHT - FORT_WALKWAY;
  for (let k = 0; k < FORT_SIDES; k++) {
    if (k === FORT_GATE_SIDE) {
      const g = FORT_GATE.width / 2;
      const half = (FORT_HALF_SIDE - g) / 2;
      out.push(sideBox(k, FORT_HALF_SIDE - g, FORT_WALKWAY, FORT_WALL, -g - half, body, FORT_WALKWAY / 2));
      out.push(sideBox(k, FORT_HALF_SIDE - g, FORT_WALKWAY, FORT_WALL, g + half, body, FORT_WALKWAY / 2));
      out.push(sideBox(k, 2 * g, FORT_WALKWAY - FORT_GATE.height, FORT_WALL, 0, body, (FORT_WALKWAY + FORT_GATE.height) / 2));
    } else {
      // The casemates' walls and floors (the floors' undersides are the rooms' ceilings).
      for (const p of casemateParts(k)) if (p.part === 'wall' || p.part === 'floor') out.push(boxOf(p.box));
    }
    // The curtain's parapet between its bastions' flanks, cut by an embrasure over each gun.
    const gaps = curtainGunsAlong(k);
    const stops = [-FORT_FLANK_AT, ...gaps.flatMap((a) => [a - EMBRASURE / 2, a + EMBRASURE / 2]), FORT_FLANK_AT];
    for (let i = 0; i + 1 < stops.length; i += 2) {
      const [a, b] = [stops[i]!, stops[i + 1]!];
      out.push(sideBox(k, b - a, parapet, FORT_PARAPET, (a + b) / 2, FORT_APOTHEM - FORT_PARAPET / 2, FORT_WALKWAY + parapet / 2));
    }
    // The embrasures' sills, a little lower than the parapet.
    for (const a of gaps) out.push(sideBox(k, EMBRASURE, parapet * 0.45, FORT_PARAPET, a, FORT_APOTHEM - FORT_PARAPET / 2, FORT_WALKWAY + parapet * 0.225));
  }
  // The bastions: their flanks and faces in brick from the ground to the walkway, and their parapets (the plan's own).
  for (let k = 0; k < FORT_SIDES; k++) {
    const b = fortBastion(k);
    const pos: number[] = [];
    for (let i = 0; i + 1 < b.length; i++) {
      const [p, q] = [b[i]!, b[i + 1]!];
      pos.push(p[0], 0, p[1], q[0], FORT_WALKWAY, q[1], q[0], 0, q[1], p[0], 0, p[1], p[0], FORT_WALKWAY, p[1], q[0], FORT_WALKWAY, q[1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.push(g);
    const mid = bastionMiddle(b);
    for (let i = 0; i + 1 < b.length; i++) out.push(boxOf(edgeBox(b[i]!, b[i + 1]!, mid, FORT_WALKWAY, FORT_HEIGHT, FORT_PARAPET)));
  }
  // The moat's lining: brick banks from the grass down to the floor, inside along the scarp and outside along the
  // counterscarp (under the causeway too, out of sight between its walls).
  const scarp = basinInner(FORT_MOAT);
  out.push(band(scarp, offsetPolygon(scarp, BANK_RUN), 0, FORT_MOAT.floor));
  out.push(band(fortPolygon(FORT_MOAT.outer), fortPolygon(FORT_MOAT.outer - BANK_RUN), 0, FORT_MOAT.floor));
  // The causeway's sides: brick from its paving down to the moat's floor, each side of it.
  const k = FORT_GATE_SIDE;
  const c = CAUSEWAY_WIDTH / 2;
  for (const along of [-c, c]) {
    const [p0, p1] = [fortPoint(k, along, FORT_MOAT.inner), fortPoint(k, along, FORT_MOAT.outer)];
    const y = FORT_MOAT.floor;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([p0.x, 0, p0.z, p1.x, y, p1.z, p1.x, 0, p1.z, p0.x, 0, p0.z, p0.x, y, p0.z, p1.x, y, p1.z], 3));
    out.push(g);
  }
  return out.map(brickUVs);
}

/** The granite, timber, iron and shadows: coping, plinth, gun ports, casemate arches, the gate, the guns and the flag. */
export function fortTrim(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < FORT_SIDES; k++) {
    const gate = k === FORT_GATE_SIDE;
    // The walkway's flags along the top, the coping on the parapet and a granite string course under it between the
    // bastions' flanks, and a granite plinth course at the foot.
    const F = FORT_FLANK_AT;
    const deck = FORT_WALL - FORT_PARAPET;
    const deckMid = FORT_APOTHEM - FORT_PARAPET - deck / 2;
    if (gate) out.push(solid(sideBox(k, 2 * FORT_HALF_SIDE, 0.12, deck, 0, deckMid, FORT_WALKWAY + 0.06), WALKWAY));
    else {
      // Round the roof's well over the stair: across the curtain inside the stair's lane, and along the lane beside it.
      const lane = CASEMATE.back - CASEMATE.lane;
      const inner = FORT_APOTHEM - FORT_WALL;
      out.push(solid(sideBox(k, 2 * FORT_HALF_SIDE, 0.12, lane - inner, 0, (inner + lane) / 2, FORT_WALKWAY + 0.06), WALKWAY));
      const outer = FORT_APOTHEM - FORT_PARAPET;
      for (const [a, b] of [[-FORT_HALF_SIDE, CASEMATE_LANDING.to], [CASEMATE.half, FORT_HALF_SIDE]] as const) {
        out.push(solid(sideBox(k, b - a, 0.12, outer - lane, (a + b) / 2, (lane + outer) / 2, FORT_WALKWAY + 0.06), WALKWAY));
      }
      out.push(...casemateTrim(k));
    }
    // (The coping stops at each embrasure, so a gun's barrel can rise through it.)
    const cuts = [-F, ...curtainGunsAlong(k).flatMap((a) => [a - EMBRASURE / 2, a + EMBRASURE / 2]), F];
    for (let i = 0; i + 1 < cuts.length; i += 2) out.push(solid(sideBox(k, cuts[i + 1]! - cuts[i]!, 0.18, FORT_PARAPET + 0.2, (cuts[i]! + cuts[i + 1]!) / 2, FORT_APOTHEM - FORT_PARAPET / 2 + 0.05, FORT_HEIGHT + 0.09), GRANITE));
    out.push(solid(sideBox(k, 2 * F, 0.25, 0.3, 0, FORT_APOTHEM + 0.1, FORT_WALKWAY - 0.6), GRANITE));
    for (const [a, b] of gate ? [[-F, -FORT_GATE.width / 2 - 0.6], [FORT_GATE.width / 2 + 0.6, F]] : [[-F, F]]) {
      out.push(solid(sideBox(k, b! - a!, 0.7, 0.24, (a! + b!) / 2, FORT_APOTHEM + 0.1, 0.35), GRANITE_DARK));
    }
    // Gun ports in the gate curtain's outer face: narrow, dark openings with granite sills (the casemates have their own).
    for (const along of gate ? [-0.5, 0.5].map((f) => f * FORT_HALF_SIDE) : []) {
      out.push(solid(sideBox(k, 0.8, 1.1, 0.06, along, FORT_APOTHEM + 0.02, 3.4), SHADOW));
      out.push(solid(sideBox(k, 1.2, 0.18, 0.3, along, FORT_APOTHEM + 0.1, 2.78), GRANITE));
    }
    // Blind arches either side of the gate passage, on the gate curtain's inner face.
    const inner = FORT_APOTHEM - FORT_WALL;
    const innerHalf = inner * Math.tan(Math.PI / FORT_SIDES);
    for (const f of gate ? [-0.62, 0.62] : []) {
      out.push(solid(sideShape(k, archShape(2.6, 2.4), f * innerHalf, inner - 0.02, 0, true), SHADOW));
      out.push(solid(sideShape(k, archShape(3.2, 2.4), f * innerHalf, inner - 0.01, -0.01, true), GRANITE_DARK));
    }

  }
  // The bastions: the walkway's flags over each, coping, string course and plinth along its flanks and faces, a gun
  // on each face over the parapet, and a sentry box on the salient.
  for (let b = 0; b < FORT_SIDES; b++) {
    const line = fortBastion(b);
    const mid = bastionMiddle(line);
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3, 0, 3, 4].flatMap((i) => [line[i]![0], FORT_WALKWAY + 0.12, line[i]![1]]), 3));
    out.push(solid(upward(top), WALKWAY));
    for (let i = 0; i + 1 < line.length; i++) {
      const [p, q] = [line[i]!, line[i + 1]!];
      out.push(solid(slab(p, q, mid, FORT_HEIGHT, FORT_HEIGHT + 0.18, -0.15, FORT_PARAPET + 0.05), GRANITE));
      out.push(solid(slab(p, q, mid, FORT_WALKWAY - 0.725, FORT_WALKWAY - 0.475, -0.25, 0.05), GRANITE));
      out.push(solid(slab(p, q, mid, 0, 0.7, -0.22, 0.02), GRANITE_DARK));
    }
    out.push(...sentryBox(line[2]!, mid));
  }
  // The guns' carriages, on the curtains behind their embrasures and on the bastions' faces (fort-guns.ts).
  for (const g of FORT_GUNS) out.push(...carriage(g));
  // The gate: granite pilasters and an arched head over the opening, and its oak doors swung back against the passage.
  const g = FORT_GATE.width / 2;
  const k = FORT_GATE_SIDE;
  for (const s of [-1, 1]) out.push(solid(sideBox(k, 0.7, FORT_GATE.height + 0.4, 0.4, s * (g + 0.35), FORT_APOTHEM + 0.15, (FORT_GATE.height + 0.4) / 2), GRANITE));
  out.push(solid(sideBox(k, FORT_GATE.width + 1.4, 0.9, 0.4, 0, FORT_APOTHEM + 0.15, FORT_GATE.height + 0.85), GRANITE));
  // A blank tablet over the gate (where a fort carries its name and year).
  out.push(solid(sideBox(k, 3.4, 1.1, 0.12, 0, FORT_APOTHEM + 0.06, FORT_GATE.height + 2.1), GRANITE_DARK));
  for (const s of [-1, 1]) out.push(solid(sideBox(k, 0.12, FORT_GATE.height - 0.1, 1.9, s * (g - 0.08), FORT_APOTHEM - 1.1, (FORT_GATE.height - 0.1) / 2), TIMBER));
  // The passage's floor, the causeway's paving and the path on from it to the road's turning circle.
  const c = CAUSEWAY_WIDTH / 2;
  out.push(solid(sideBox(k, FORT_GATE.width, 0.04, FORT_WALL, 0, FORT_APOTHEM - FORT_WALL / 2, 0.02), PAVING));
  const pathEnd = FORT_ROAD_END_Z - FORT_CENTRE.z + 1;
  out.push(solid(sideBox(k, 2 * c, 0.04, pathEnd - FORT_APOTHEM, 0, (FORT_APOTHEM + pathEnd) / 2, 0.025), PAVING));
  // Granite kerbs along the causeway's edges over the water.
  for (const s of [-1, 1]) out.push(solid(sideBox(k, 0.35, 0.45, FORT_MOAT.outer - FORT_MOAT.inner + 0.6, s * (c - 0.175), (FORT_MOAT.inner + FORT_MOAT.outer) / 2, 0.225), GRANITE));
  // The moat's floor, dark under the water.
  out.push(solid(flatRing(fortPolygon(FORT_MOAT.outer - BANK_RUN), offsetPolygon(basinInner(FORT_MOAT), BANK_RUN), FORT_MOAT.floor + 0.01), MUD));
  // The flagstaff in the parade ground, and its flag.
  const C = FORT_CENTRE;
  out.push(solid(new THREE.CylinderGeometry(0.09, 0.16, 15, 10).translate(C.x, 7.5, C.z + 4), POLE));
  out.push(solid(new THREE.SphereGeometry(0.22, 10, 6).translate(C.x, 15.1, C.z + 4), GRANITE));
  out.push(solid(new THREE.BoxGeometry(3.2, 2, 0.04).translate(C.x + 1.7, 13.6, C.z + 4), FLAG));
  out.push(solid(new THREE.BoxGeometry(3.2, 0.36, 0.06).translate(C.x + 1.7, 13.6, C.z + 4), FLAG_STRIPE));
  return out.map((geo) => {
    const n = geo.index ? geo.toNonIndexed() : geo;
    if (!n.getAttribute('normal')) n.computeVertexNormals();
    // Vertex colour carries the trim: no UVs, so every part merges alike.
    if (n.getAttribute('uv')) n.deleteAttribute('uv');
    return n;
  });
}

/** The moat's water: the ring at its level, from the scarp out to the counterscarp (the causeway stands over it). */
export function moatWater(): THREE.BufferGeometry {
  return flatRing(fortPolygon(FORT_MOAT.outer), basinInner(FORT_MOAT), FORT_MOAT.surface);
}

/** Old red brick in running bond: each brick its own shade, the mortar's joints antialiased. */
function brickMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const p = uv().div(vec2(BRICK_W, BRICK_H));
  const row = floor(p.y);
  const shifted = vec2(p.x.add(row.mod(2).mul(0.5)), p.y);
  const cell = floor(shifted);
  const f = fract(shifted);
  // Metres to the nearest joint's middle, against how far a pixel spans: the joints soften into the brick far off.
  const toJoint = min(float(0.5).sub(abs(f.x.sub(0.5))).mul(BRICK_W), float(0.5).sub(abs(f.y.sub(0.5))).mul(BRICK_H));
  const w = max(fwidth(p.x).mul(BRICK_W), fwidth(p.y).mul(BRICK_H));
  const mortar = float(1).sub(smoothstep(float(JOINT).sub(w), float(JOINT).add(w), toJoint));
  const shade = hash(cell.x.add(cell.y.mul(131.7)));
  const brick = mix(vec3(0.42, 0.17, 0.11), vec3(0.58, 0.27, 0.17), shade);
  m.colorNode = mix(brick, vec3(0.62, 0.58, 0.52), mortar);
  m.name = 'fort-brick';
  return m;
}

export class FortView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly reach: number;
  /** The furnishings (fortFurniture), drawn only this near (the profile's furniture range, plus the rooms' reach). */
  private readonly furniture: THREE.Mesh;
  private readonly furnitureReach: number;
  /** The guns' barrels, one instance a gun, turned to its aim. */
  private readonly barrels: THREE.InstancedMesh;
  /** Each gun's aim as drawn, and where it's heading (the gunner's, or rest). */
  private readonly drawn = FORT_GUNS.map((g) => restAim(g));
  private readonly target = FORT_GUNS.map((g) => restAim(g));
  private dirty = true;
  private readonly matrix = new THREE.Matrix4();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly quat = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly at = new THREE.Vector3();

  /** Hidden past `drawDistance` (plus the flagstaff's height); its furnishings past `furnitureRange` from its walls. */
  constructor(shadows: boolean, drawDistance: number, furnitureRange = Infinity) {
    this.reach = drawDistance + 16;
    this.furnitureReach = furnitureRange + FORT_APOTHEM + 6;
    this.group.name = 'fort-boomer';
    const brick = brickMaterial();
    const trim = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide });
    const water = new THREE.MeshStandardNodeMaterial({ color: 0x2b463f, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.9 });
    this.materials.push(brick, trim, water);
    const add = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string, cast: boolean): void => {
      const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, material);
      for (const p of parts) p.dispose();
      mesh.name = name;
      mesh.castShadow = cast && shadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    add(fortBrick(), brick, 'fort-brick', true);
    add(fortTrim(), trim, 'fort-trim', true);
    add([moatWater()], water, 'fort-moat', false);
    add(fortFurniture(), trim, 'fort-furniture', true);
    this.furniture = this.group.children[this.group.children.length - 1] as THREE.Mesh;
    const iron = new THREE.MeshStandardNodeMaterial({ color: IRON, roughness: 0.55, metalness: 0.6 });
    this.materials.push(iron);
    this.barrels = new THREE.InstancedMesh(barrelGeometry(), iron, FORT_GUNS.length);
    this.barrels.name = 'fort-guns';
    this.barrels.castShadow = shadows;
    this.barrels.receiveShadow = true;
    this.group.add(this.barrels);
    this.place();
  }

  /** The manned guns (FortGunsMessage): theirs turn to their gunners' aims, the rest go back to rest. */
  setGuns(manned: readonly MannedGun[]): void {
    FORT_GUNS.forEach((g, i) => Object.assign(this.target[i]!, restAim(g)));
    for (const m of manned) if (this.target[m.gun]) Object.assign(this.target[m.gun]!, { yaw: m.yaw, pitch: m.pitch });
  }

  update(camera: THREE.Vector3, dt = 0): void {
    this.group.visible = Math.hypot(camera.x - FORT_CENTRE.x, camera.z - FORT_CENTRE.z) < this.reach;
    if (!this.group.visible) return;
    this.furniture.visible = Math.hypot(camera.x - FORT_CENTRE.x, camera.z - FORT_CENTRE.z) < this.furnitureReach;
    // The barrels ease toward their aims (the server sends them a few times a second).
    const k = 1 - Math.exp(-dt * 12);
    for (let i = 0; i < FORT_GUNS.length; i++) {
      const d = this.drawn[i]!;
      const t = this.target[i]!;
      const dy = Math.atan2(Math.sin(t.yaw - d.yaw), Math.cos(t.yaw - d.yaw));
      const dp = t.pitch - d.pitch;
      if (Math.abs(dy) < 1e-4 && Math.abs(dp) < 1e-4) continue;
      d.yaw += dy * k;
      d.pitch += dp * k;
      this.dirty = true;
    }
    if (this.dirty) this.place();
  }

  /** Where each gun points: as drawn. */
  aim(gun: number): { yaw: number; pitch: number } | undefined {
    return this.drawn[gun];
  }

  private place(): void {
    this.dirty = false;
    FORT_GUNS.forEach((g, i) => {
      const p = fortGunPivot(g);
      const a = this.drawn[i]!;
      this.quat.setFromEuler(this.euler.set(a.pitch, a.yaw, 0, 'YXZ'));
      this.barrels.setMatrixAt(i, this.matrix.compose(this.at.set(p.x, p.y, p.z), this.quat, this.one));
    });
    this.barrels.instanceMatrix.needsUpdate = true;
    this.barrels.computeBoundingSphere();
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
