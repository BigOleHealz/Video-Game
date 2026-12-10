import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TUNNEL_BORE_OFFSET, TUNNEL_BORE_WIDTH, TUNNEL_BORES, TUNNEL_SHORE_Z, TUNNEL_TAPERS, TUNNEL_TO_AIRPORT, TUNNEL_HALF, TUNNEL_HEADROOM, TUNNEL_PARAPET, TUNNEL_WALL, TUNNEL_CUTS, TUNNEL_SITES, tunnelCutAt, tunnelSection, tunnelSigns, tunnelStatics, TUNNEL_NAME, hasBarrier, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, type Viaduct } from '@game/shared';
import { paint } from './rental-shack-view';

/**
 * The Mudshark Tunnel (shared world/mudshark-tunnel.ts has the route and the colliders): each bore's road with its edge
 * lines, the retaining walls and median of the open cuts, the walls and roof of the covered tube (they are its outer
 * shell on the seabed too), a headwall over each portal, and a row of ceiling lights down each covered bore. The
 * Mudshark Tunnel also has a green sign with its name over each way in (one more draw, on its site's group). The
 * concrete is one vertex-coloured mesh, the road a second in the streets' asphalt and the lights a third (unlit), so
 * each tunnel (TUNNEL_SITES: the Mudshark Tunnel, the apron underpass) is three draws, hidden past the draw distance from its own bounds. Under the roof the colours are dimmed: no tier lights the inside by itself (the sun has no
 * shadows on Low), so the dimming stands in for the roof's shade.
 */
const ROAD = 0x45464a;
const LINE = 0xe9e6dc;
/** The left edge line of a one-way roadway is yellow (MUTCD), the right one white. */
const LINE_LEFT = 0xd8a63c;
const CONCRETE = 0xc9c7c0;
const ROOF = 0xa7a6a1;
/** The wall panels under the roof: pale enamel. */
const CLADDING = 0xe4e0d2;
/** How high the panels reach over the road (m). */
const CLADDING_TOP = 3.8;
const LIGHT = 0xfff0cf;
const SIGN_GREEN = 0x0b6b3a;
/** How much of the daylight is left under the roof. */
const SHADE = 0.5;
/** Frames the tunnel is drawn wherever the camera is, once built (like HighwayView's cells). */
const WARM_FRAMES = 3;
const LIGHT_EVERY = 3; // points (VIADUCT_STEP apart): a light every 12 m

const dim = (color: number, shade: number): number => new THREE.Color(color).multiplyScalar(shade).getHex();

/**
 * The way across the road at point `j` of a bore (right of travel), mitred between the segments either side of it: the
 * unit bisector, lengthened so an offset along it keeps its distance from both segments' lines. Adjacent strips share
 * it, so on a curve they meet edge to edge. (Each strip squared off to its own segment left a wedge of nothing between
 * strips on the outside of every bend and an overlap on the inside: a saw-tooth road edge with the bay showing through.)
 */
export function across(v: Viaduct, j: number): [number, number] {
  const dir = (a: number, b: number): [number, number] | undefined => {
    const [p, q] = [v.points[a], v.points[b]];
    if (!p || !q) return undefined;
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    return len > 1e-9 ? [(q.x - p.x) / len, (q.z - p.z) / len] : undefined;
  };
  const [before, after] = [dir(j - 1, j), dir(j, j + 1)];
  const [d0, d1] = [before ?? after!, after ?? before!];
  let [mx, mz] = [d0[0] + d1[0], d0[1] + d1[1]];
  const m = Math.hypot(mx, mz);
  // A hairpin's bisector is undefined: fall back to the segment's own way across.
  if (m < 1e-6) return [-d1[1], d1[0]];
  [mx, mz] = [mx / m, mz / m];
  // cos of half the turn; a 4 m step of a 60 m curve turns under 4 degrees, so this is within a thousandth of 1.
  const k = 1 / Math.max(0.5, mx * d1[0] + mz * d1[1]);
  return [-mz * k, mx * k];
}

/** One step of a bore's road as a strip from `l0` to `l1` across it (right of travel positive), `lift` over the road. */
export function strip(v: Viaduct, i: number, l0: number, l1: number, lift: number, color: number): THREE.BufferGeometry {
  const [a, b] = [v.points[i]!, v.points[i + 1]!];
  const [ra, rb] = [across(v, i), across(v, i + 1)];
  const at = (p: { x: number; z: number; h: number }, r: [number, number], l: number): number[] => [p.x + r[0] * l, p.h + lift, p.z + r[1] * l];
  // Two triangles: a-left, a-right, b-right and a-left, b-right, b-left (right is +l).
  const quad = [at(a, ra, l0), at(a, ra, l1), at(b, rb, l1), at(a, ra, l0), at(b, rb, l1), at(b, rb, l0)].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(quad, 3));
  g.computeVertexNormals();
  if (g.getAttribute('normal').getY(0) < 0) {
    // Wound the other way for this heading: flip both triangles so the strip faces up.
    const pos = g.getAttribute('position');
    for (const t of [0, 3]) {
      const [x, y, z] = [pos.getX(t + 1), pos.getY(t + 1), pos.getZ(t + 1)];
      pos.setXYZ(t + 1, pos.getX(t + 2), pos.getY(t + 2), pos.getZ(t + 2));
      pos.setXYZ(t + 2, x, y, z);
    }
    g.computeVertexNormals();
  }
  // Metres along the bore and across it, as the highway's and the streets' asphalt is mapped (set after any flip above).
  const pos = g.getAttribute('position');
  const uv: number[] = [];
  for (let k = 0; k < pos.count; k++) {
    const atB = Math.hypot(pos.getX(k) - a.x, pos.getZ(k) - a.z) > Math.hypot(pos.getX(k) - b.x, pos.getZ(k) - b.z);
    const [p, r] = atB ? [b, rb] : [a, ra];
    const l = (pos.getX(k) - p.x) * r[0] + (pos.getZ(k) - p.z) * r[1];
    uv.push(v.s[atB ? i + 1 : i]!, l / (r[0] * r[0] + r[1] * r[1]));
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return paint(g, color);
}

/** The barrier's F-shape across it (m from the road's edge inward, m up): toe, break, the top's road edge, its back. */
const BARRIER_SHAPE: readonly (readonly [number, number])[] = [
  [VIADUCT_BARRIER_WIDTH, 0],
  [VIADUCT_BARRIER_WIDTH - 0.08, 0.08],
  [VIADUCT_BARRIER_WIDTH - 0.17, 0.33],
  [0.2, VIADUCT_BARRIER],
  [0, VIADUCT_BARRIER],
];

/**
 * One step of a bore's barrier on `side` (1 right of travel, -1 left), swept along the road between points i and i+1
 * with the road's mitred way across, so the steps meet on the curves as its strips do. Its back stands against the wall.
 */
export function barrier(v: Viaduct, i: number, side: 1 | -1, color: number): THREE.BufferGeometry {
  const [a, b] = [v.points[i]!, v.points[i + 1]!];
  const [ra, rb] = [across(v, i), across(v, i + 1)];
  const w = v.width / 2;
  const at = (p: { x: number; z: number; h: number }, r: [number, number], [inward, up]: readonly [number, number]): [number, number, number] => {
    const l = side * (w - inward);
    return [p.x + r[0] * l, p.h + up, p.z + r[1] * l];
  };
  const pos: number[] = [];
  // Each face of the shape (its outward side faces the road and the sky), as two triangles turned to face out.
  for (let k = 0; k + 1 < BARRIER_SHAPE.length; k++) {
    const [p0, p1] = [BARRIER_SHAPE[k]!, BARRIER_SHAPE[k + 1]!];
    const quad = [at(a, ra, p0), at(a, ra, p1), at(b, rb, p1), at(a, ra, p0), at(b, rb, p1), at(b, rb, p0)];
    // Which way the face should look: off the shape, towards the road (inward grows) and up.
    const [du, dy] = [p1[0] - p0[0], p1[1] - p0[1]];
    const [ou, oy] = [dy, -du];
    const want = [ra[0] * -side * ou, oy, ra[1] * -side * ou];
    const [q0, q1, q2] = [quad[0]!, quad[1]!, quad[2]!];
    const e1 = [q1[0]! - q0[0]!, q1[1]! - q0[1]!, q1[2]! - q0[2]!];
    const e2 = [q2[0]! - q0[0]!, q2[1]! - q0[1]!, q2[2]! - q0[2]!];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const flip = n[0]! * want[0]! + n[1]! * want[1]! + n[2]! * want[2]! < 0;
    const tris = flip ? [quad[0]!, quad[2]!, quad[1]!, quad[3]!, quad[5]!, quad[4]!] : quad;
    pos.push(...tris.flat());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  return paint(g, color);
}

/** One step of the wall panels on `side`, from the barrier's top to CLADDING_TOP, a couple of centimetres off the wall. */
export function cladding(v: Viaduct, i: number, side: 1 | -1, color: number): THREE.BufferGeometry {
  const [a, b] = [v.points[i]!, v.points[i + 1]!];
  const [ra, rb] = [across(v, i), across(v, i + 1)];
  const l = side * (v.width / 2 - 0.02);
  const at = (p: { x: number; z: number; h: number }, r: [number, number], y: number): number[] => [p.x + r[0] * l, p.h + y, p.z + r[1] * l];
  const [a0, a1, b1, b0] = [at(a, ra, VIADUCT_BARRIER), at(a, ra, CLADDING_TOP), at(b, rb, CLADDING_TOP), at(b, rb, VIADUCT_BARRIER)];
  // Facing the road: its normal points against `side` across the bore.
  const e1 = [a1[0]! - a0[0]!, a1[1]! - a0[1]!, a1[2]! - a0[2]!];
  const e2 = [b1[0]! - a0[0]!, b1[1]! - a0[1]!, b1[2]! - a0[2]!];
  const [nx, nz] = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
  const out = (nx * ra[0] + nz * ra[1]) * -side;
  const tris = out >= 0 ? [a0, a1, b1, a0, b1, b0] : [a0, b1, a1, a0, b0, b1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
  return paint(g, color);
}

/** Whether a bore's segment i..i+1 is part of the tunnel (in a cut or covered), not the street it starts on. */
function drawn(v: Viaduct, i: number): 'cut' | 'covered' | undefined {
  const [a, b] = [v.points[i]!, v.points[i + 1]!];
  const section = tunnelSection((a.x + b.x) / 2, (a.z + b.z) / 2, (a.h + b.h) / 2);
  return section === 'surface' ? undefined : section;
}

/** The tunnel's concrete and road (non-indexed, vertex-coloured, with normals and uvs), to merge into one mesh. */
export function tunnelParts(bores: readonly Viaduct[] = TUNNEL_BORES, cuts: typeof TUNNEL_CUTS = TUNNEL_CUTS): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const w = TUNNEL_BORE_WIDTH / 2;
  for (const v of bores) {
    for (let i = 0; i + 1 < v.points.length; i++) {
      const section = drawn(v, i);
      if (!section) continue;
      const shade = section === 'covered' ? SHADE : 1;
      // Edge lines a hand's width in from each barrier's toe.
      const edge = w - VIADUCT_BARRIER_WIDTH - 0.3;
      for (const l of [-edge, edge]) out.push(strip(v, i, l - 0.08, l + 0.08, 0.03, dim(l < 0 ? LINE_LEFT : LINE, shade)));
    }
  }
  // The concrete safety barriers along each bore's edges, where its colliders have them (viaduct-physics.ts): the
  // highway's F-shape, drawn here in the tunnel's own concrete (the highway's structure material carries barnacles and
  // algae below the waterline, which turned them teal down here).
  for (const v of bores) {
    for (let i = 0; i + 1 < v.points.length; i++) {
      const section = drawn(v, i);
      const shade = section === 'covered' ? SHADE : 1;
      const mid = (v.s[i]! + v.s[i + 1]!) / 2;
      for (const side of [-1, 1] as const) if (hasBarrier(v, side, mid)) out.push(barrier(v, i, side, dim(CONCRETE, shade)));
      // Under the roof the walls are clad over the barriers to about lorry height in pale enamelled panels, as road
      // tunnels are (they reflect the lights and wash clean), with the bare concrete above.
      if (section === 'covered') for (const side of [-1, 1] as const) out.push(cladding(v, i, side, dim(CLADDING, shade)));
    }
  }
  // The edge lines carried down the merge tapers past the airport cut's end.
  if (bores.includes(TUNNEL_TO_AIRPORT)) for (const t of TUNNEL_TAPERS) out.push(...taperLine(t));
  const q = new THREE.Quaternion();
  for (const b of tunnelStatics(bores)) {
    const covered = tunnelCutAt(b.x, b.z) < 0;
    const color = dim(b.kind === 'roof' ? ROOF : CONCRETE, covered ? SHADE : 1);
    const g = new THREE.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2).toNonIndexed();
    g.applyQuaternion(q.set(b.q.x, b.q.y, b.q.z, b.q.w)).translate(b.x, b.y, b.z);
    out.push(paint(g, color));
  }
  // A headwall over each covered portal, from the roof's top up to the cut's parapet, across both bores.
  for (const c of cuts) {
    for (const x of [c.west, c.east]) {
      const z = (c.north + c.south) / 2;
      // Only the deep end of a cut opens into the tube: just outside it the tunnel is covered.
      const beyond = x + (x === c.west ? -1 : 1);
      if (tunnelCutAt(beyond, z) >= 0) continue;
      const h = headwallRoad(bores, x, z);
      if (h === undefined || h > -0.3 - TUNNEL_HEADROOM / 2) continue;
      const y0 = h + TUNNEL_HEADROOM;
      const y1 = TUNNEL_PARAPET;
      const g = new THREE.BoxGeometry(TUNNEL_WALL, y1 - y0, TUNNEL_HALF * 2).toNonIndexed().translate(x, (y0 + y1) / 2, z);
      out.push(paint(g, CONCRETE));
    }
  }
  // Each sign's backing: a green panel a little larger than its face, on the headwall.
  for (const sg of tunnelSigns()) {
    const g = new THREE.BoxGeometry(sg.w + 0.2, sg.h + 0.2, 0.1).toNonIndexed();
    g.rotateY(Math.atan2(sg.nx, sg.nz)).translate(sg.x - sg.nx * 0.05, sg.y, sg.z - sg.nz * 0.05);
    out.push(paint(g, SIGN_GREEN));
  }
  return out;
}

/**
 * Each bore's road (non-indexed, with uvs in metres along and across), to merge into one mesh drawn in the streets'
 * asphalt. `tint` colours it: white in an open cut (the texture as it is), dimmed under the roof. Drawn with no
 * texture (`plain`), the tint is the old flat road grey.
 */
export function tunnelRoad(bores: readonly Viaduct[] = TUNNEL_BORES, plain = false): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const w = TUNNEL_BORE_WIDTH / 2;
  for (const v of bores) {
    for (let i = 0; i + 1 < v.points.length; i++) {
      const section = drawn(v, i);
      if (!section) {
        // At street level before the first cut (the mainland's promenade, between avenue 32 and the portal island) the
        // mouth is paved from the centreline out, so the street runs on into the tunnel over the promenade instead of
        // stopping at a sidewalk and a lawn (ground-zones.ts leaves no lawn there, block-view.ts breaks the kerb).
        if (v.tunnel) out.push(strip(v, i, -TUNNEL_BORE_OFFSET, w, 0.025, dim(plain ? ROAD : 0xffffff, 1)));
        continue;
      }
      // The road runs on under the walls' feet: the walls are straight along each run (their colliders), so on a bend
      // their faces wander a few centimetres either side of the road's true edge.
      out.push(strip(v, i, -w - TUNNEL_WALL / 2, w + TUNNEL_WALL / 2, 0.02, dim(plain ? ROAD : 0xffffff, section === 'covered' ? SHADE : 1)));
    }
  }
  // The merge tapers past the airport cut's end (mapped in metres on the plan).
  if (bores.includes(TUNNEL_TO_AIRPORT)) {
    for (const t of TUNNEL_TAPERS) {
      // Mapped as the bores are: metres along the road, and across from the bore's line beside it.
      const line = TUNNEL_SHORE_Z + Math.sign(t[0]![1] - TUNNEL_SHORE_Z) * TUNNEL_BORE_OFFSET;
      out.push(flatTriangle(t, 0.022, dim(plain ? ROAD : 0xffffff, 1), (x, z) => [x, z - line]));
    }
  }
  return out;
}

/** An upward-facing triangle at height y, whichever way its corners wind, vertex-coloured (uvs from `mapped`, or none). */
function flatTriangle(corners: readonly (readonly [number, number])[], y: number, color: number, mapped?: (x: number, z: number) => [number, number]): THREE.BufferGeometry {
  const [a, b, c] = corners as [readonly [number, number], readonly [number, number], readonly [number, number]];
  // Counter-clockwise seen from above (+y up, z south): the cross product's y must be positive.
  const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
  const order = up ? [a, b, c] : [a, c, b];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap(([x, z]) => [x, y, z]), 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(mapped ? order.flatMap(([x, z]) => mapped(x, z)) : new Array(6).fill(0), 2));
  return paint(g, color);
}

/** The edge line down a taper's long side (from the bore's outer edge to the road's), in from it as the bore's line is. */
function taperLine(t: readonly (readonly [number, number])[]): THREE.BufferGeometry[] {
  const [outer, inner, end] = t as [readonly [number, number], readonly [number, number], readonly [number, number]];
  const [dx, dz] = [end[0] - outer[0], end[1] - outer[1]];
  const len = Math.hypot(dx, dz);
  const [nx, nz] = [-dz / len, dx / len];
  // Towards the asphalt (the corner on the road's edge is on that side of the long side).
  const side = Math.sign((inner[0] - outer[0]) * nx + (inner[1] - outer[1]) * nz) || 1;
  const at = (p: readonly [number, number], l: number): [number, number] => [p[0] + nx * side * l, p[1] + nz * side * l];
  const line = [at(outer, 0.27), at(end, 0.27), at(end, 0.43), at(outer, 0.43)] as [number, number][];
  return [flatTriangle([line[0]!, line[1]!, line[2]!], 0.03, LINE), flatTriangle([line[0]!, line[2]!, line[3]!], 0.03, LINE)];
}

/** The signs' faces: a quad each, facing the traffic coming in, mapped to the whole sign texture. */
export function tunnelSignFaces(): THREE.BufferGeometry[] {
  return tunnelSigns().map((sg) => new THREE.PlaneGeometry(sg.w, sg.h).rotateY(Math.atan2(sg.nx, sg.nz)).translate(sg.x + sg.nx * 0.01, sg.y, sg.z + sg.nz * 0.01));
}

/** The sign's face, drawn once on a canvas: white lettering and border on highway green, like the highway's guide signs. */
function signTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  g.fillStyle = '#0b6b3a';
  g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#f4f4ef';
  g.lineWidth = 10;
  g.strokeRect(14, 14, 996, 228);
  g.fillStyle = '#f4f4ef';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 120px "Arial Narrow", Arial, sans-serif';
  g.fillText(TUNNEL_NAME, 512, 134, 940);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The road's height at a cut's end, from the nearest point of either bore. */
function headwallRoad(bores: readonly Viaduct[], x: number, z: number): number | undefined {
  let best: { d: number; h: number } | undefined;
  for (const v of bores) for (const p of v.points) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (!best || d < best.d) best = { d, h: p.h };
  }
  return best && best.d < TUNNEL_HALF + 2 ? best.h : undefined;
}

/** The ceiling lights: a short bright panel down the middle of each covered bore, every few points. */
export function tunnelLights(bores: readonly Viaduct[] = TUNNEL_BORES): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const v of bores) {
    for (let i = 0; i + 1 < v.points.length; i += LIGHT_EVERY) {
      if (drawn(v, i) !== 'covered') continue;
      const g = strip(v, i, -0.25, 0.25, TUNNEL_HEADROOM - 0.06, LIGHT);
      // Face down, at the ceiling.
      const pos = g.getAttribute('position');
      for (const t of [0, 3]) {
        const [x, y, z] = [pos.getX(t + 1), pos.getY(t + 1), pos.getZ(t + 1)];
        pos.setXYZ(t + 1, pos.getX(t + 2), pos.getY(t + 2), pos.getZ(t + 2));
        pos.setXYZ(t + 2, x, y, z);
      }
      g.computeVertexNormals();
      out.push(g);
    }
  }
  return out;
}

/** A tunnel's plan bounds (x0, x1, z0, z1). */
function bounds(bores: readonly Viaduct[]): [number, number, number, number] {
  const xs = bores.flatMap((v) => v.points.map((p) => p.x));
  const zs = bores.flatMap((v) => v.points.map((p) => p.z));
  return [Math.min(...xs) - TUNNEL_HALF, Math.max(...xs) + TUNNEL_HALF, Math.min(...zs) - TUNNEL_HALF, Math.max(...zs) + TUNNEL_HALF];
}

export class TunnelView {
  readonly group = new THREE.Group();
  private readonly shell = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  private readonly glow = new THREE.MeshBasicNodeMaterial({ color: LIGHT });
  private readonly signs = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, color: 0xffffff });
  private readonly sheet = signTexture();
  private readonly road: THREE.Material;
  private readonly reach: number;
  /** One group per tunnel, with its plan bounds. */
  private readonly sites: { group: THREE.Group; box: [number, number, number, number] }[] = [];
  private warm = WARM_FRAMES;

  /** Each tunnel is hidden once the camera is `drawDistance` from its plan bounds. */
  constructor(shadows: boolean, drawDistance: number, asphalt?: THREE.Material) {
    this.reach = drawDistance;
    // The road is the streets' asphalt, tinted by vertex colour to dim it under the roof; with no kit (a test), flat grey.
    if (asphalt) {
      const road = (asphalt as THREE.MeshStandardNodeMaterial).clone();
      road.vertexColors = true;
      // The edge lines lie a centimetre over the road in the shell's mesh: push the road back in depth so they win
      // at any distance (the kit's asphalt is offset the other way, to win over the ground it lies on in the streets).
      Object.assign(road, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
      road.name = 'tunnel-road';
      this.road = road;
    } else this.road = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    this.group.name = 'tunnels';
    for (const site of TUNNEL_SITES) {
      const group = new THREE.Group();
      group.name = site.name;
      const add = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string): THREE.Mesh => {
        const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, material);
        for (const p of parts) p.dispose();
        mesh.name = name;
        group.add(mesh);
        return mesh;
      };
      const shell = add(tunnelParts(site.bores, site.cuts), this.shell, 'tunnel-shell');
      shell.castShadow = shadows;
      // Nothing of a tunnel takes the sun's shadows. Under the roof the dimmed colours are the shade; real shadows on
      // top darkened it twice wherever the shadow map reached and not beyond, a hard diagonal edge across the road a
      // few car lengths ahead of whoever drove through.
      shell.receiveShadow = false;
      add(tunnelRoad(site.bores, !asphalt), this.road, 'tunnel-road').receiveShadow = false;
      const lights = tunnelLights(site.bores);
      if (lights.length > 0) add(lights, this.glow, 'tunnel-lights');
      // The Mudshark Tunnel's name over each portal (the underpass has no signs).
      if (site.name === 'mudshark-tunnel') {
        if (this.sheet) this.signs.map = this.sheet;
        else this.signs.color.setHex(SIGN_GREEN);
        add(tunnelSignFaces(), this.signs, 'tunnel-signs');
      }
      this.group.add(group);
      this.sites.push({ group, box: bounds(site.bores) });
    }
  }

  update(camera: THREE.Vector3): void {
    // Drawn wherever the camera is for the first few frames, so its geometry is on the GPU from the start rather than
    // uploaded the first time someone drives near (the soak counts that as growth).
    if (this.warm > 0) {
      this.warm--;
      for (const s of this.sites) s.group.visible = true;
      return;
    }
    for (const s of this.sites) {
      const [x0, x1, z0, z1] = s.box;
      const dx = Math.max(x0 - camera.x, 0, camera.x - x1);
      const dz = Math.max(z0 - camera.z, 0, camera.z - z1);
      s.group.visible = Math.hypot(dx, dz) < this.reach;
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.shell.dispose();
    this.road.dispose();
    this.glow.dispose();
    this.signs.dispose();
    this.sheet?.dispose();
    this.group.removeFromParent();
  }
}
