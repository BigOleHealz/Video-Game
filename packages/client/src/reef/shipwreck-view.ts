import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, fract, materialColor, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, time, uv, vec3, vertexColor } from 'three/tsl';
import { sandMaterial } from '../underwater';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BREAK_BOW,
  BULKHEAD,
  BRIDGE_TOP,
  BULWARK,
  COAMING,
  createRng,
  CURRENT_YAW,
  DECK_A_TOP,
  DEEP_WRECK_SITE,
  deepSeabedY,
  FOCSLE_AFT,
  FOCSLE_DECK,
  FOCSLE_ROOM_END,
  HATCHES,
  HOLD_BULKHEAD,
  HOUSE,
  hullHalfBeam,
  keelRise,
  MAIN_DECK,
  SHELL,
  SHIP_HALF_BEAM,
  SHIP_LENGTH,
  TANK_TOP,
  WATER_LEVEL,
  WRECK_BOXES,
  WRECK_SECTIONS,
  sectionToWorld,
  CoralKind,
  type WreckBox,
  type WreckSection,
  STRONGBOX,
  SUNKEN_CAR,
} from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, throughWater } from './water-light';
import { firstMesh, REEF_MODELS, scanMaterial, softMaterial } from './reef-view';
import { seaFan, seaFanTexture, seaRod, tubeSponge } from './soft-corals';
import { wreckFinds } from './wreck-finds';

/**
 * The shipwreck on the deep floor (shared shipwreck.ts): built here in code from the same boxes the server collides
 * with, plus the curved shell of the hull lofted over its side walls, and the clutter that makes it a wreck (king post
 * and derricks, bollards, the windlass and anchor, portholes, the funnel, propeller and rudder, drums and torn plates
 * strewn between the two halves). One merged mesh per section in a rusted-steel texture set, crusted and greened by
 * growth in the shader, and darker inside where little daylight reaches. Sea fans, sponges and a few hard corals grow
 * on its decks and rails. Nothing is built or loaded until the camera first comes within range under water (or low
 * over it on tiers that see through the surface); then it's a handful of draw calls, shown only while near.
 */

/** Built and drawn within this far (m) of the site's centre (the deep water's murk closes in well before). */
export const WRECK_RANGE = 130;

export interface WreckQuality {
  /** Share of the coral dressing kept. */
  keep: number;
  /** Seen from above the surface (tiers that draw the bed through it). */
  fromAbove: boolean;
}

export function wreckQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): WreckQuality {
  if (tier === 'low') return { keep: 0.5, fromAbove: false };
  return { keep: 1, fromAbove: refraction };
}

/** Paint, by part: hull and deck steel rust-brown, the deckhouse's old white, fittings near black. Multiplied over the texture. */
const TINT = {
  hull: [0.62, 0.5, 0.44],
  deck: [0.7, 0.6, 0.52],
  plate: [0.66, 0.56, 0.5],
  house: [1.05, 1.0, 0.92],
  fixture: [0.45, 0.4, 0.37],
  dark: [0.12, 0.12, 0.13],
  funnel: [0.75, 0.32, 0.22],
} as const;
type Tint = readonly [number, number, number];

/**
 * Collects triangles in a section's frame (x = u along the ship, z = v across it, y up from the keel): positions,
 * flat or given normals, uvs in metres (the texture set's tile scales them), a paint colour per vertex.
 */
class Soup {
  pos: number[] = [];
  nor: number[] = [];
  uvs: number[] = [];
  col: number[] = [];

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, tint: Tint, uv: (p: THREE.Vector3, n: THREE.Vector3) => [number, number] = boxUv): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      const [s, t] = uv(p, n);
      this.uvs.push(s, t);
      this.col.push(tint[0], tint[1], tint[2]);
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, tint: Tint): void {
    this.tri(a, b, c, tint);
    this.tri(a, c, d, tint);
  }

  /** A box: centre, half sizes along its own axes, turned `turn` about +y, then tipped by `pitch` (about its z) and `roll` (about its x). */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, tint: Tint, turn = 0, pitch = 0, roll = 0): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, turn, pitch, 'YZX')), new THREE.Vector3(1, 1, 1));
    const c = (sx: number, sy: number, sz: number) => new THREE.Vector3(sx * hx, sy * hy, sz * hz).applyMatrix4(m);
    const p = [c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1), c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)] as const;
    const f = (a: number, b: number, cc: number, d: number) => this.quad(p[a]!, p[b]!, p[cc]!, p[d]!, tint);
    f(0, 3, 2, 1); // -z
    f(4, 5, 6, 7); // +z
    f(0, 4, 7, 3); // -x
    f(1, 2, 6, 5); // +x
    f(3, 7, 6, 2); // +y
    f(0, 1, 5, 4); // -y
  }

  /** A cylinder of radius `r` from a to b, `sides` around, capped. */
  cylinder(a: THREE.Vector3, b: THREE.Vector3, r: number, tint: Tint, sides = 8, rb = r): void {
    const axis = new THREE.Vector3().subVectors(b, a);
    const len = axis.length();
    if (len < 1e-4) return;
    axis.divideScalar(len);
    const side = Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const e1 = new THREE.Vector3().crossVectors(axis, side).normalize();
    const e2 = new THREE.Vector3().crossVectors(axis, e1);
    const ring = (o: THREE.Vector3, rr: number) =>
      Array.from({ length: sides }, (_v, i) => {
        const t = (i / sides) * Math.PI * 2;
        return o.clone().addScaledVector(e1, Math.cos(t) * rr).addScaledVector(e2, Math.sin(t) * rr);
      });
    const ra = ring(a, r);
    const rbb = ring(b, rb);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(ra[i]!, ra[j]!, rbb[j]!, rbb[i]!, tint);
      this.tri(a, ra[j]!, ra[i]!, tint);
      this.tri(b, rbb[i]!, rbb[j]!, tint);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** Box-mapped uvs in metres: each face takes the two axes it lies across. */
function boxUv(p: THREE.Vector3, n: THREE.Vector3): [number, number] {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return [p.x, p.z];
  if (ax >= az) return [p.z, p.y];
  return [p.x, p.y];
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A seeded 0..1 hash of an integer (the torn edges' jags). */
const hash = (i: number, seed: number) => {
  const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The hull's cross-section at `u` (starboard top round the keel to port top), as (v, y) pairs. */
function hullProfile(u: number, top: number): [number, number][] {
  const B = hullHalfBeam(u);
  const k = keelRise(u);
  const r = Math.min(1.4 + Math.max(0, u - 15) * 0.22, B * 0.85, (top - k) * 0.45);
  const half: [number, number][] = [
    [B, top],
    [B, k + r + (top - k - r) * 0.5],
    [B, k + r],
  ];
  for (let i = 1; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    half.push([B - r + Math.cos(a) * r, k + r - Math.sin(a) * r]);
  }
  half.push([0, k]);
  const port = half.slice(0, -1).reverse().map(([v, y]) => [-v, y] as [number, number]);
  return [...half, ...port];
}

/**
 * The hull's shell over one section, lofted along its stations: the outside, the inside face a shell's thickness in,
 * the top edge of the bulwark, and torn ends where it broke (each point of the last station pulled out by its own
 * jag, so the edge is ragged).
 */
function shell(soup: Soup, s: WreckSection, torn: 'from' | 'to', top: (u: number) => number): void {
  const stations: number[] = [];
  const add = (a: number, b: number, step: number) => {
    for (let u = a; u < b - 1e-6; u += step) stations.push(u);
  };
  const lo = s.from;
  const hi = s.to;
  if (s.name === 'bow') {
    add(lo, 12, 2);
    add(12, FOCSLE_AFT, 0.5);
    stations.push(FOCSLE_AFT - 0.02);
    add(FOCSLE_AFT, hi, 0.5);
    stations.push(hi - 0.05);
  } else {
    add(lo, -19, 0.5);
    add(-19, hi, 2);
    stations.push(hi);
  }
  const rings = stations.map((u, si) => {
    const t = u === FOCSLE_AFT - 0.02 ? MAIN_DECK + BULWARK : top(u);
    const profile = hullProfile(u, t);
    const end = (torn === 'from' && si === 0) || (torn === 'to' && si === stations.length - 1);
    return profile.map(([v, y], i) => {
      // The torn end: pulled out past the break by a ragged amount, and the plates there bent a little outward.
      const jag = end ? (0.15 + hash(i, s.yaw) * 0.85) * (torn === 'from' ? -1 : 1) : 0;
      const bend = end ? 1 + hash(i + 50, s.yaw) * 0.04 : 1;
      const outer = v3(u + jag, y, v * bend);
      // In by the shell's thickness along the profile's inward normal (straight in on the sides).
      const prev = profile[Math.max(0, i - 1)]!;
      const next = profile[Math.min(profile.length - 1, i + 1)]!;
      let nv = -(next[1] - prev[1]);
      let ny = next[0] - prev[0];
      const len = Math.hypot(nv, ny) || 1;
      nv /= len;
      ny /= len;
      // (The profile runs starboard -> over the keel -> port, so (-dy, dv) of its tangent points out.)
      const inner = v3(u + jag, y - ny * SHELL, (v - nv * SHELL) * bend);
      return { outer, inner };
    });
  });
  const tint = TINT.hull;
  for (let si = 0; si < rings.length - 1; si++) {
    const a = rings[si]!;
    const b = rings[si + 1]!;
    for (let i = 0; i < a.length - 1; i++) {
      // Outside (faces out), inside (faces in).
      soup.quad(a[i]!.outer, a[i + 1]!.outer, b[i + 1]!.outer, b[i]!.outer, tint);
      soup.quad(a[i]!.inner, b[i]!.inner, b[i + 1]!.inner, a[i + 1]!.inner, tint);
    }
    // The bulwark's top edge on each side.
    const last = a.length - 1;
    soup.quad(a[0]!.inner, a[0]!.outer, b[0]!.outer, b[0]!.inner, tint);
    soup.quad(a[last]!.outer, a[last]!.inner, b[last]!.inner, b[last]!.outer, tint);
  }
  // The ends: the torn edge's thickness, and where the fo'c'sle's bulwark steps up.
  const capEnd = (ring: (typeof rings)[number], flip: boolean) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const [p, q, r, t] = [ring[i]!.outer, ring[i + 1]!.outer, ring[i + 1]!.inner, ring[i]!.inner];
      if (flip) soup.quad(p, q, r, t, tint);
      else soup.quad(t, r, q, p, tint);
    }
  };
  capEnd(rings[0]!, true);
  capEnd(rings[rings.length - 1]!, false);
  // A rubbing strake along each side at the deck's edge (stepping up with the fo'c'sle).
  for (let si = 0; si < stations.length - 1; si++) {
    const a = stations[si]!;
    const b = stations[si + 1]!;
    if (b - a < 0.1) continue;
    const m = (a + b) / 2;
    const y = s.name === 'bow' && m >= FOCSLE_AFT ? FOCSLE_DECK - 0.15 : MAIN_DECK - 0.15;
    for (const side of [-1, 1]) {
      const va = side * (hullHalfBeam(a) + 0.08);
      const vb = side * (hullHalfBeam(b) + 0.08);
      soup.box(m, y, (va + vb) / 2, Math.hypot(b - a, vb - va) / 2 + 0.02, 0.13, 0.1, TINT.fixture, Math.atan2(-(vb - va), b - a));
    }
  }
}

/** The plates the boxes are drawn as: everything solid but the shell's side walls (the loft covers those). */
function plates(soup: Soup, section: 0 | 1): void {
  for (const b of WRECK_BOXES) {
    if (b.section !== section || b.part === 'shell') continue;
    if (isFunnel(b) || b.part === 'furniture' || b.part === 'prop') continue;
    const tint = b.part === 'house' ? TINT.house : b.part === 'deck' ? TINT.deck : b.part === 'fixture' ? TINT.fixture : TINT.plate;
    soup.box((b.u0 + b.u1) / 2, (b.y0 + b.y1) / 2, (b.v0 + b.v1) / 2, (b.u1 - b.u0) / 2, (b.y1 - b.y0) / 2, (b.v1 - b.v0) / 2, tint, b.turn);
  }
}

const isFunnel = (b: WreckBox) => b.section === 1 && b.part === 'fixture' && b.y0 >= BRIDGE_TOP - 1e-6;

/** A porthole: a dark glassless disc in a rim, on a wall facing +z (or -z) at (u, y), `v` its face. */
function porthole(soup: Soup, u: number, y: number, v: number, facing: 1 | -1, axis: 'v' | 'u' = 'v'): void {
  const r = 0.2;
  const out = 0.02 * facing;
  const at = (a: number, rr: number, d: number) => (axis === 'v' ? v3(u + Math.cos(a) * rr, y + Math.sin(a) * rr, v + d) : v3(v + d, y + Math.sin(a) * rr, u + Math.cos(a) * rr));
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const tri = (p: THREE.Vector3, q: THREE.Vector3, w: THREE.Vector3, tint: Tint) => ((facing > 0) === (axis === 'v') ? soup.tri(p, q, w, tint) : soup.tri(p, w, q, tint));
    tri(at(0, 0, out), at(a0, r, out), at(a1, r, out), TINT.dark);
    // The rim, standing a little proud.
    tri(at(a0, r, out), at(a0, r + 0.07, out * 3), at(a1, r + 0.07, out * 3), TINT.fixture);
    tri(at(a0, r, out), at(a1, r + 0.07, out * 3), at(a1, r, out), TINT.fixture);
  }
}

/** The bow section's fittings and clutter, in its frame. */
function bowDetail(soup: Soup): void {
  const deck = MAIN_DECK;
  // The king post and its crosstree, a derrick still rigged forward over the hatch, and the one lying fallen to port.
  soup.cylinder(v3(HOLD_BULKHEAD, deck, 0), v3(HOLD_BULKHEAD, deck + 9, 0), 0.32, TINT.plate, 10, 0.24);
  soup.box(HOLD_BULKHEAD, deck + 7.6, 0, 0.18, 0.18, 2.3, TINT.plate);
  for (const z of [-2.1, 2.1]) soup.cylinder(v3(HOLD_BULKHEAD, deck + 7.6, z), v3(HOLD_BULKHEAD, deck + 8.4, z), 0.09, TINT.plate, 6);
  soup.cylinder(v3(HOLD_BULKHEAD + 0.3, deck + 0.8, 0.35), v3(10.5, deck + 4.6, 0.9), 0.17, TINT.fixture, 8, 0.12);
  {
    const b = WRECK_BOXES.find((w) => w.section === 0 && w.part === 'fixture' && w.y0 === MAIN_DECK && w.v1 < -3.9)!;
    const cu = (b.u0 + b.u1) / 2;
    const cv = (b.v0 + b.v1) / 2;
    const h = (b.u1 - b.u0) / 2;
    const dx = Math.cos(b.turn) * h;
    const dz = -Math.sin(b.turn) * h;
    soup.cylinder(v3(cu - dx, deck + 0.22, cv - dz), v3(cu + dx, deck + 0.22, cv + dz), 0.21, TINT.fixture, 8, 0.15);
  }
  // Bollards in pairs by the bulwarks, and on the fo'c'sle deck.
  for (const [u, y] of [[-3.5, deck], [12.8, deck], [17, FOCSLE_DECK]] as const) {
    for (const side of [-1, 1]) {
      const v = side * (hullHalfBeam(u) - 0.8);
      for (const du of [-0.35, 0.35]) soup.cylinder(v3(u + du, y, v), v3(u + du, y + 0.55, v), 0.16, TINT.fixture, 8);
      soup.box(u, y + 0.06, v, 0.6, 0.06, 0.25, TINT.fixture);
    }
  }
  // The windlass's drums and its chain running forward to the hawse pipe on the starboard bow, and the anchor hung
  // against the hull below it, its chain carrying on down into the sand.
  soup.cylinder(v3(21.8, FOCSLE_DECK + 0.55, -1.5), v3(21.8, FOCSLE_DECK + 0.55, 1.5), 0.45, TINT.fixture, 10);
  const hawseU = 23.4;
  const hawseV = hullHalfBeam(hawseU) - 0.4;
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    soup.box(21.8 + (hawseU - 21.8) * t, FOCSLE_DECK + 0.12, 0.6 + (hawseV - 0.6) * t, 0.12, 0.05, 0.08, TINT.dark, 0.5);
  }
  const hv = hullHalfBeam(hawseU) + 0.15;
  soup.box(hawseU, FOCSLE_DECK - 1.6, hv, 0.12, 1.1, 0.12, TINT.fixture, 0, 0.12);
  soup.box(hawseU - 0.1, FOCSLE_DECK - 2.7, hv + 0.05, 0.75, 0.16, 0.14, TINT.fixture, 0, -0.1);
  for (const s of [-1, 1]) soup.box(hawseU - 0.1 + s * 0.65, FOCSLE_DECK - 2.45, hv + 0.08, 0.1, 0.3, 0.12, TINT.fixture, 0, s * 0.4);
  for (let i = 0; i < 9; i++) {
    const y = FOCSLE_DECK - 3 - i * 0.55;
    if (y < 1.2) break;
    soup.box(hawseU - 0.2 - i * 0.05, y, hv + 0.25 + i * 0.12, 0.06, 0.16, 0.1, TINT.dark, 0, 0.2);
  }
  // Portholes along the fo'c'sle store, each side, and on its aft face either side of the door.
  for (const u of [15.4, 17, 18.6]) {
    for (const side of [-1, 1] as const) porthole(soup, u, MAIN_DECK + 1.4, side * (hullHalfBeam(u) + 0.005), side);
  }
  for (const v of [-2.6, 2.6]) porthole(soup, v, MAIN_DECK + 1.5, FOCSLE_AFT - 0.005, -1, 'u');
  // Drums spilled in the aft hold, and the hold's hatch-cover pontoon's beams.
  const rng = createRng(0x5ab1);
  for (let i = 0; i < 7; i++) {
    const u = -5 + rng.next() * 8;
    const v = 1.2 + rng.next() * 3.2;
    const lying = rng.next() < 0.6;
    const a = rng.next() * Math.PI;
    if (lying) soup.cylinder(v3(u - Math.cos(a) * 0.45, TANK_TOP + 0.3, v + Math.sin(a) * 0.45), v3(u + Math.cos(a) * 0.45, TANK_TOP + 0.3, v - Math.sin(a) * 0.45), 0.3, TINT.funnel, 10);
    else soup.cylinder(v3(u, TANK_TOP, v), v3(u, TANK_TOP + 0.9, v), 0.3, TINT.funnel, 10);
  }
  // Frames (ribs) showing inside the holds, every 1.5 m down the sides.
  for (let u = -5.25; u < FOCSLE_AFT - 0.3; u += 1.5) {
    if (Math.abs(u - HOLD_BULKHEAD) < 0.4) continue;
    for (const side of [-1, 1]) {
      const v = side * (SHIP_HALF_BEAM - SHELL - 0.12);
      soup.box(u, (TANK_TOP + MAIN_DECK - 0.3) / 2, v, 0.06, (MAIN_DECK - 0.3 - TANK_TOP) / 2, 0.12, TINT.plate);
    }
  }
  // Deck beams under the main deck, across the holds clear of the hatches.
  for (let u = -5.25; u < FOCSLE_AFT - 0.3; u += 1.5) {
    if (HATCHES.some((h) => u > h.u0 - 0.3 && u < h.u1 + 0.3)) continue;
    soup.box(u, MAIN_DECK - 0.42, 0, 0.07, 0.12, SHIP_HALF_BEAM - SHELL, TINT.plate);
  }
  // Torn plates hanging off the deck and tank top where she broke.
  for (let i = 0; i < 5; i++) {
    const v = -4 + i * 2 + rng.next() * 0.6;
    soup.box(-6.3, MAIN_DECK - 0.7 - rng.next() * 0.4, v, 0.03, 0.6 + rng.next() * 0.4, 0.5 + rng.next() * 0.3, TINT.deck, 0, 0.3 + rng.next() * 0.5, rng.next() - 0.5);
  }
  for (let i = 0; i < 4; i++) {
    const v = -3.5 + i * 2.3 + rng.next() * 0.5;
    soup.box(-6.4, TANK_TOP - 0.1, v, 0.5 + rng.next() * 0.3, 0.03, 0.55, TINT.plate, rng.next() * 0.6, -0.4 - rng.next() * 0.4, rng.next() * 0.3);
  }
}

/** The stern section's fittings, in its frame. */
function sternDetail(soup: Soup): void {
  const H = HOUSE;
  // The funnel: an oval stack over its box, with a dark band at the top.
  const f = WRECK_BOXES.find(isFunnel)!;
  const fu = (f.u0 + f.u1) / 2;
  const fh = f.y1 - f.y0;
  {
    const sides = 12;
    const ru = (f.u1 - f.u0) / 2;
    const rv = (f.v1 - f.v0) / 2;
    const ring = (y: number, k: number) => Array.from({ length: sides }, (_v, i) => v3(fu + Math.cos((i / sides) * Math.PI * 2) * ru * k, y, Math.sin((i / sides) * Math.PI * 2) * rv * k));
    const bands: [number, number, Tint][] = [
      [f.y0, f.y0 + fh * 0.72, TINT.funnel],
      [f.y0 + fh * 0.72, f.y1, TINT.dark],
    ];
    for (const [y0, y1, tint] of bands) {
      const a = ring(y0, 1);
      const b = ring(y1, 0.97);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        soup.quad(a[i]!, b[i]!, b[j]!, a[j]!, tint);
      }
    }
    const lip = ring(f.y1, 0.97);
    const inner = ring(f.y1, 0.85);
    const hole = ring(f.y1 - 1, 0.85);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      soup.quad(lip[i]!, inner[i]!, inner[j]!, lip[j]!, TINT.dark);
      soup.quad(inner[i]!, hole[i]!, hole[j]!, inner[j]!, TINT.dark);
    }
  }
  // A mast on the bridge roof, bent over, with its radar platform.
  soup.cylinder(v3(-17, BRIDGE_TOP, 0), v3(-16.6, BRIDGE_TOP + 2.6, 0.2), 0.1, TINT.house, 6);
  soup.cylinder(v3(-16.6, BRIDGE_TOP + 2.6, 0.2), v3(-15.6, BRIDGE_TOP + 3.4, 1.1), 0.08, TINT.house, 6);
  soup.box(-16.6, BRIDGE_TOP + 1.6, 0.15, 0.5, 0.05, 0.5, TINT.house, 0.3);
  // Portholes down deck A's sides and across its after end; windows' frames in the bridge's sides.
  for (const u of [-22.6, -20.9, -19.2, -15.6]) {
    for (const side of [-1, 1] as const) porthole(soup, u, MAIN_DECK + 1.5, side * (side > 0 ? H.v1 + 0.005 : -H.v0 + 0.005), side);
  }
  for (const v of [-2.6, 0, 2.6]) porthole(soup, v, MAIN_DECK + 1.5, H.u0 - 0.005, -1, 'u');
  for (const u of [-22.4, -20.6, -18.8]) {
    for (const side of [-1, 1] as const) porthole(soup, u, DECK_A_TOP + 1.6, side * (side > 0 ? H.v1 + 0.005 : -H.v0 + 0.005), side);
  }
  // The ship's wheel at the console.
  {
    const cu = H.u1 - 1.4;
    const y = DECK_A_TOP + 1.25;
    soup.cylinder(v3(cu + 0.5, y, 0), v3(cu, y, 0), 0.05, TINT.fixture, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      soup.cylinder(v3(cu, y, 0), v3(cu, y + Math.sin(a) * 0.42, Math.cos(a) * 0.42), 0.025, TINT.fixture, 4);
    }
  }
  // Bridge wings: short open platforms off each door, their rails gone but for stanchions.
  for (const side of [-1, 1]) {
    const v = side * (H.v1 + 0.6);
    soup.box(-16.2, DECK_A_TOP - 0.15, v, 1.4, 0.06, 0.6, TINT.house);
    for (const du of [-1.2, 0, 1.2]) soup.cylinder(v3(-16.2 + du, DECK_A_TOP - 0.1, v + side * 0.55), v3(-16.2 + du, DECK_A_TOP + 0.9, v + side * 0.55), 0.035, TINT.house, 5);
  }
  // Empty lifeboat davits on deck A's sides.
  for (const side of [-1, 1]) {
    const v = side * (H.v1 + 0.15);
    for (const u of [-22.6, -19.6]) {
      soup.cylinder(v3(u, MAIN_DECK, v), v3(u, MAIN_DECK + 2.4, v), 0.09, TINT.fixture, 6);
      soup.cylinder(v3(u, MAIN_DECK + 2.4, v), v3(u, MAIN_DECK + 2.9, v + side * 0.8), 0.08, TINT.fixture, 6);
    }
  }
  // Engine: cylinder heads along the top, an exhaust trunk up toward the funnel.
  for (let i = 0; i < 6; i++) soup.box(-18.7 + i * 1.2, 4.25, 0, 0.42, 0.25, 0.7, TINT.fixture);
  soup.cylinder(v3(-19.2, 4.2, -0.6), v3(-21.2, MAIN_DECK - 0.35, -0.6), 0.28, TINT.fixture, 8);
  // Frames inside the engine room.
  for (let u = -23.25; u < -8.3; u += 1.5) {
    for (const side of [-1, 1]) {
      const v = side * (hullHalfBeam(u) - SHELL - 0.12);
      soup.box(u, (TANK_TOP + MAIN_DECK - 0.3) / 2, v, 0.06, (MAIN_DECK - 0.3 - TANK_TOP) / 2, 0.12, TINT.plate);
    }
  }
  // Propeller and rudder astern of the transom, the lower blades in the sand; bollards on the poop.
  const pu = -SHIP_LENGTH / 2 - 0.7;
  soup.cylinder(v3(pu + 0.6, 1.8, 0), v3(pu - 0.3, 1.8, 0), 0.32, TINT.funnel, 10, 0.2);
  for (let i = 0; i < 4; i++) {
    const a = 0.4 + (i / 4) * Math.PI * 2;
    soup.box(pu, 1.8 + Math.sin(a) * 0.85, Math.cos(a) * 0.85, 0.06, 0.62, 0.32, TINT.funnel, 0.35, 0, -a + Math.PI / 2);
  }
  soup.box(pu - 1.1, 2.3, 0, 0.75, 1.5, 0.12, TINT.plate, 0.45);
  for (const side of [-1, 1]) {
    const v = side * (hullHalfBeam(-24.8) - 0.8);
    for (const du of [-0.35, 0.35]) soup.cylinder(v3(-24.8 + du, MAIN_DECK, v), v3(-24.8 + du, MAIN_DECK + 0.55, v), 0.16, TINT.fixture, 8);
  }
}

/** A ladder up a wall: two rails and rungs every 0.3 m, from y0 to y1 at (u, v), the rungs running across `along`. */
function ladder(soup: Soup, u: number, v: number, y0: number, y1: number, along: 'u' | 'v', tint: Tint = TINT.fixture): void {
  const w = 0.22;
  const at = (d: number, y: number) => (along === 'v' ? v3(u, y, v + d) : v3(u + d, y, v));
  for (const d of [-w, w]) soup.cylinder(at(d, y0), at(d, y1), 0.025, tint, 4);
  for (let y = y0 + 0.25; y < y1 - 0.05; y += 0.3) soup.cylinder(at(-w, y), at(w, y), 0.018, tint, 4);
}

/** A coil of rope or hose lying on the floor: a ring of short segments, stacked a few turns high. */
function coil(soup: Soup, u: number, y: number, v: number, r: number, turns: number, tint: Tint): void {
  const n = 10;
  for (let t = 0; t < turns; t++) {
    const yy = y + 0.05 + t * 0.07;
    const rr = r - t * 0.03;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      soup.cylinder(v3(u + Math.cos(a0) * rr, yy, v + Math.sin(a0) * rr), v3(u + Math.cos(a1) * rr, yy, v + Math.sin(a1) * rr), 0.035, tint, 4);
    }
  }
}

/** A valve handwheel facing along +u at a point. */
function handwheel(soup: Soup, at: THREE.Vector3, r: number): void {
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    soup.cylinder(v3(at.x, at.y + Math.sin(a0) * r, at.z + Math.cos(a0) * r), v3(at.x, at.y + Math.sin(a1) * r, at.z + Math.cos(a1) * r), 0.02, TINT.dark, 4);
  }
  soup.cylinder(v3(at.x, at.y - r, at.z), v3(at.x, at.y + r, at.z), 0.015, TINT.dark, 4);
  soup.cylinder(v3(at.x, at.y, at.z - r), v3(at.x, at.y, at.z + r), 0.015, TINT.dark, 4);
}

/** Silt drifted against a wall: a low wedge along u from u0 to u1, `h` high at the wall (v = wall) thinning to nothing `w` out. */
function silt(soup: Soup, u0: number, u1: number, y: number, wall: number, h: number, w: number): void {
  const out = -Math.sign(wall);
  const step = 0.8;
  for (let u = u0; u < u1 - 1e-6; u += step) {
    const e = Math.min(u1, u + step);
    // A wavy crest so the drift reads as heaped, not extruded.
    const hh = (uu: number) => h * (0.65 + 0.35 * Math.sin(uu * 1.9 + wall) ** 2) * Math.min(1, (uu - u0) / 1.2, (u1 - uu) / 1.2);
    const a = [v3(u, y + hh(u), wall), v3(u, y + hh(u) * 0.35, wall + out * w * 0.5), v3(u, y - 0.02, wall + out * w)];
    const b = [v3(e, y + hh(e), wall), v3(e, y + hh(e) * 0.35, wall + out * w * 0.5), v3(e, y - 0.02, wall + out * w)];
    for (let k = 0; k < 2; k++) {
      if (out > 0) soup.quad(a[k]!, a[k + 1]!, b[k + 1]!, b[k]!, SILT);
      else soup.quad(a[k]!, b[k]!, b[k + 1]!, a[k + 1]!, SILT);
    }
  }
}

/** The captain's strongbox: a heavy steel safe, open at the front (its door is a mesh of its own that swings). */
const SAFE_PAINT: Tint = [0.28, 0.33, 0.27];
const SAFE_DARK: Tint = [0.06, 0.06, 0.06];
const BRASS: Tint = [0.95, 0.78, 0.42];
function strongboxBody(soup: Soup): void {
  const B = STRONGBOX;
  const t = 0.06;
  const cu = (B.u0 + B.u1) / 2;
  const hu = (B.u1 - B.u0) / 2;
  const hy = (B.y1 - B.y0) / 2;
  const cy = B.y0 + hy;
  const hv = (B.v1 - B.v0) / 2;
  const cv = (B.v0 + B.v1) / 2;
  // Back, sides, top and bottom; a dark cavity inside, and a plinth bolted to the deck.
  soup.box(cu, cy, B.v0 + t / 2, hu, hy, t / 2, SAFE_PAINT);
  for (const s of [-1, 1]) soup.box(cu + s * (hu - t / 2), cy, cv, t / 2, hy, hv, SAFE_PAINT);
  soup.box(cu, B.y1 - t / 2, cv, hu, t / 2, hv, SAFE_PAINT);
  soup.box(cu, B.y0 + t / 2, cv, hu, t / 2, hv, SAFE_PAINT);
  soup.box(cu, cy, B.v0 + t + 0.005, hu - t, hy - t, 0.004, SAFE_DARK);
  soup.box(cu, B.y0 + t + 0.005, cv, hu - t, 0.004, hv - t, SAFE_DARK);
  soup.box(cu, B.y0 - 0.02, cv, hu + 0.05, 0.04, hv + 0.05, TINT.dark);
}

/** The strongbox's door, built about its hinge (the aft front edge) so the mesh turns it open: a plate, a dial and a handle. */
function strongboxDoor(): Soup {
  const soup = new Soup();
  const B = STRONGBOX;
  const w = B.u1 - B.u0;
  const h = B.y1 - B.y0;
  const t = 0.07;
  // Hinge at (B.u0, B.v1); the door's local x runs along u toward the bow, local z out into the room.
  soup.box(w / 2, h / 2, t / 2, w / 2, h / 2, t / 2, SAFE_PAINT);
  soup.cylinder(v3(w * 0.55, h * 0.58, t), v3(w * 0.55, h * 0.58, t + 0.05), 0.085, BRASS, 14);
  soup.cylinder(v3(w * 0.55, h * 0.58, t + 0.05), v3(w * 0.55, h * 0.58, t + 0.07), 0.02, SAFE_DARK, 6);
  soup.cylinder(v3(w * 0.55, h * 0.3, t), v3(w * 0.55, h * 0.3, t + 0.06), 0.015, BRASS, 6);
  soup.box(w * 0.55, h * 0.3, t + 0.065, 0.11, 0.015, 0.012, BRASS);
  for (const y of [0.15, 0.85]) soup.cylinder(v3(-0.01, h * y - 0.06, t / 2), v3(-0.01, h * y + 0.06, t / 2), 0.025, TINT.dark, 6);
  return soup;
}

/** Paint for the cargo and furniture inside: weathered timber, faded canvas, old enamel. */
const WOOD: Tint = [0.62, 0.5, 0.36];
const CANVAS: Tint = [0.7, 0.66, 0.52];
const ENAMEL: Tint = [0.85, 0.85, 0.8];
const SILT: Tint = [0.78, 0.72, 0.6];

/** The bow's insides: pipe runs and ladders in the holds, crates broken open and spilled cargo, the fo'c'sle store's gear. */
function bowInterior(soup: Soup): void {
  const rng = createRng(0x1a7e);
  const inner = SHIP_HALF_BEAM - SHELL;
  // Pipe runs along both sides of the holds under the deck, on brackets, and a vent trunk down each hold's corner.
  for (const side of [-1, 1]) {
    soup.cylinder(v3(BREAK_BOW + 0.2, 4.75, side * (inner - 0.2)), v3(FOCSLE_AFT - 0.05, 4.75, side * (inner - 0.2)), 0.1, TINT.fixture, 8);
    soup.cylinder(v3(BREAK_BOW + 0.2, 4.45, side * (inner - 0.18)), v3(FOCSLE_AFT - 0.05, 4.45, side * (inner - 0.18)), 0.06, TINT.plate, 6);
    for (let u = -5; u < FOCSLE_AFT; u += 3) soup.box(u, 4.6, side * (inner - 0.1), 0.04, 0.28, 0.12, TINT.fixture);
    soup.box(HOLD_BULKHEAD + 0.5, (TANK_TOP + MAIN_DECK) / 2, side * (inner - 0.35), 0.3, (MAIN_DECK - TANK_TOP) / 2 - 0.3, 0.3, TINT.plate);
  }
  // Ladders down each hold: on the bulkhead between them (aft face) and on the forward hold's end.
  ladder(soup, HOLD_BULKHEAD - BULKHEAD / 2 - 0.06, -3.6, TANK_TOP, MAIN_DECK - 0.3, 'v');
  ladder(soup, FOCSLE_AFT - 0.06, 3.4, TANK_TOP, MAIN_DECK - 0.3, 'v');
  // A cable sagging from the deck beams across the aft hold.
  for (let i = 0; i < 6; i++) {
    const t0 = i / 6;
    const t1 = (i + 1) / 6;
    const y = (t: number) => MAIN_DECK - 0.55 - Math.sin(t * Math.PI) * 1.4;
    soup.cylinder(v3(-3.8 + t0 * 0.4, y(t0), 3.2 + t0 * 1.3), v3(-3.8 + t1 * 0.4, y(t1), 3.2 + t1 * 1.3), 0.03, TINT.dark, 4);
  }
  // The broken-open crate in the aft hold: its lid slid off, and what it held spilled across the floor.
  soup.box(-3.2, TANK_TOP + 0.03, 2.7, 0.55, 0.03, 0.5, WOOD, 0.9, 0.15, 0.1);
  for (let i = 0; i < 16; i++) {
    const u = -5.4 + rng.next() * 3.4;
    const v = 1.5 + rng.next() * 3;
    if (rng.next() < 0.5) soup.box(u, TANK_TOP + 0.1, v, 0.16, 0.1, 0.12, CANVAS, rng.next() * 3, (rng.next() - 0.5) * 0.4);
    else soup.cylinder(v3(u, TANK_TOP + 0.05, v), v3(u + (rng.next() - 0.5) * 0.3, TANK_TOP + 0.05, v + 0.25), 0.05, ENAMEL, 6);
  }
  // Sacks heaped on the pallet in the forward hold, some split.
  for (let i = 0; i < 9; i++) {
    const u = 5.2 + (i % 3) * 0.45 + rng.next() * 0.1;
    const v = 3.1 + Math.floor(i / 3) * 0.42;
    soup.box(u, TANK_TOP + 0.75 + 0.14 + (i % 2) * 0.05, v, 0.24, 0.13, 0.19, CANVAS, rng.next() * 0.5, (rng.next() - 0.5) * 0.3, (rng.next() - 0.5) * 0.3);
  }
  for (let i = 0; i < 4; i++) soup.box(4.4 + rng.next() * 0.5, TANK_TOP + 0.13, 2.4 + rng.next() * 1.5, 0.24, 0.12, 0.18, CANVAS, rng.next() * 3, 0.2, 0.3);
  // Slats on the crates (the boxes in shared are their bulk), so they read as timber.
  for (const b of WRECK_BOXES) {
    if (b.section !== 0 || b.part !== 'fixture' || b.y0 > TANK_TOP + 1.3 || b.y1 - b.y0 > 1.3 || b.u1 - b.u0 > 2) continue;
    const cu = (b.u0 + b.u1) / 2;
    const cv = (b.v0 + b.v1) / 2;
    const hu = (b.u1 - b.u0) / 2;
    const hv = (b.v1 - b.v0) / 2;
    for (const f of [0.15, 0.5, 0.85]) soup.box(cu, b.y0 + (b.y1 - b.y0) * f, cv, hu + 0.02, 0.05, hv + 0.02, WOOD, b.turn);
  }
  // The fo'c'sle store: coils of mooring rope, paint drums, a shelf of tins on the forward wall, and the chain pipes
  // going down to the chain locker.
  coil(soup, 15.4, MAIN_DECK, 2.6, 0.55, 4, CANVAS);
  coil(soup, 16.9, MAIN_DECK, -2.8, 0.5, 3, CANVAS);
  coil(soup, 15.2, MAIN_DECK + 0.25, 2.5, 0.42, 2, CANVAS);
  for (const [u, v, up] of [[18.6, 1.8, true], [19.0, 1.2, true], [18.2, 1.45, false], [17.9, -1.9, true]] as const) {
    if (up) soup.cylinder(v3(u, MAIN_DECK, v), v3(u, MAIN_DECK + 0.7, v), 0.26, TINT.funnel, 16);
    else soup.cylinder(v3(u - 0.35, MAIN_DECK + 0.26, v), v3(u + 0.35, MAIN_DECK + 0.26, v + 0.15), 0.26, TINT.funnel, 16);
  }
  const shelfU = FOCSLE_ROOM_END - 0.25;
  for (const y of [MAIN_DECK + 1.1, MAIN_DECK + 1.7]) {
    soup.box(shelfU, y, 0, 0.2, 0.03, 1.6, WOOD);
    for (let i = 0; i < 7; i++) if (rng.next() < 0.7) soup.cylinder(v3(shelfU, y + 0.03, -1.4 + i * 0.45), v3(shelfU, y + 0.2, -1.4 + i * 0.45), 0.07, ENAMEL, 6);
  }
  for (const v of [-0.6, 0.6]) soup.cylinder(v3(18.8, MAIN_DECK - 0.1, v), v3(18.8, MAIN_DECK + 0.35, v), 0.2, TINT.dark, 8, 0.24);
  // Silt drifted along the holds' sides and into the bulkhead corners, deepest where the current can't reach.
  for (const side of [-1, 1]) {
    silt(soup, BREAK_BOW + 1.5, HOLD_BULKHEAD - 0.2, TANK_TOP, side * (inner - 0.02), 0.28, 1.4);
    silt(soup, HOLD_BULKHEAD + 0.3, FOCSLE_AFT - 0.1, TANK_TOP, side * (inner - 0.02), 0.32, 1.6);
  }
}

/** The stern's insides: engine-room pipework, catwalk rails and gauges; deck A's bunks, lockers and mess; the bridge's instruments. */
function sternInterior(soup: Soup): void {
  const rng = createRng(0x51e4);
  const H = HOUSE;
  // Engine room: pipe runs under the deckhead, a ladder up to each catwalk, catwalk rails, a switchboard with gauges.
  for (const [v, y, r] of [[-1.8, 5.0, 0.12], [-1.4, 4.95, 0.08], [1.7, 5.0, 0.1], [2.1, 4.9, 0.07], [0.3, 5.05, 0.14]] as const) {
    soup.cylinder(v3(-23.6, y, v), v3(-8.4, y, v), r, TINT.fixture, 8);
  }
  for (const u of [-21, -17.5, -14, -10.5]) soup.cylinder(v3(u, 4.2, -2.2), v3(u, 5.0, -1.8), 0.06, TINT.fixture, 6);
  for (const u of [-18.5, -15.5, -12.5]) handwheel(soup, v3(u, 4.75, -1.8), 0.16);
  for (const side of [-1, 1]) {
    const edge = side * 3.6;
    for (let u = -23.2; u < -9.3; u += 1.6) soup.cylinder(v3(u, 3.55, edge), v3(u, 4.5, edge), 0.025, TINT.fixture, 4);
    soup.cylinder(v3(-23.4, 4.5, edge), v3(-9.3, 4.5, edge), 0.03, TINT.fixture, 4);
    soup.cylinder(v3(-23.4, 4.05, edge), v3(-9.3, 4.05, edge), 0.02, TINT.fixture, 4);
    ladder(soup, -9.6, side * 3.85, TANK_TOP, 3.5, 'v');
  }
  soup.box(-23.7, 4.4, -2.4, 0.1, 0.55, 1.1, TINT.plate);
  for (let i = 0; i < 6; i++) {
    const v = -3.2 + (i % 3) * 0.55;
    const y = 4.55 + Math.floor(i / 3) * 0.32;
    soup.cylinder(v3(-23.6, y, v), v3(-23.55, y, v), 0.1, ENAMEL, 8);
  }
  // Generators: their cylinder housings on the frames.
  soup.cylinder(v3(-12.9, 2.4, 3.25), v3(-10.7, 2.4, 3.25), 0.55, TINT.plate, 10);
  // Deck A: two tiers of bunks on each starboard frame, with mattresses; a row of lockers to port, one door hanging
  // open; the mess table and two stools fallen over.
  for (const b of WRECK_BOXES) {
    if (b.section !== 1 || b.part !== 'furniture') continue;
    const cu = (b.u0 + b.u1) / 2;
    const cv = (b.v0 + b.v1) / 2;
    const hu = (b.u1 - b.u0) / 2;
    const hv = (b.v1 - b.v0) / 2;
    const tall = b.y1 - b.y0;
    if (b.y0 >= DECK_A_TOP - 0.01) {
      // The chart table: a cabinet with a sloped top.
      soup.box(cu, b.y0 + 0.42, cv, hu - 0.05, 0.42, hv - 0.05, WOOD);
      soup.box(cu, b.y1 - 0.08, cv, hu, 0.04, hv, WOOD, 0, 0.08);
      soup.box(cu + 0.1, b.y1 - 0.02, cv, hu * 0.7, 0.005, hv * 0.7, ENAMEL, 0.2, 0.08);
    } else if (tall < 1) {
      // The mess table on its pedestal.
      soup.box(cu, b.y1 - 0.03, cv, hu, 0.03, hv, WOOD);
      soup.cylinder(v3(cu, b.y0, cv), v3(cu, b.y1 - 0.06, cv), 0.07, TINT.fixture, 6);
    } else if (hv < 0.3) {
      // Lockers: four tall cabinets against the wall, doors faced to the room, one swung open.
      const face = b.v0 < 0 ? b.v1 : b.v0;
      const n = 4;
      soup.box(cu, b.y0 + tall / 2, cv - Math.sign(cv) * 0.02, hu, tall / 2, hv - 0.02, TINT.plate);
      for (let i = 0; i < n; i++) {
        const u = b.u0 + ((i + 0.5) / n) * (b.u1 - b.u0);
        const w = (b.u1 - b.u0) / n / 2 - 0.03;
        if (i === 2) soup.box(u - w + 0.3 * Math.sin(1.1), b.y0 + tall / 2, face + 0.3 * Math.cos(1.1) * -Math.sign(cv) + 0.0, 0.015, tall / 2 - 0.05, w, TINT.plate, Math.PI / 2 - 1.1);
        else soup.box(u, b.y0 + tall / 2, face, w, tall / 2 - 0.05, 0.015, TINT.plate);
      }
    } else {
      // A bunk frame: posts, lower and upper mattress, the wall-side panel.
      const wall = cv > 0 ? b.v1 : b.v0;
      for (const du of [-hu + 0.04, hu - 0.04]) for (const dv of [-hv + 0.04, hv - 0.04]) soup.box(cu + du, b.y0 + tall / 2, cv + dv, 0.04, tall / 2, 0.04, TINT.fixture);
      for (const y of [b.y0 + 0.35, b.y0 + 1.25]) {
        soup.box(cu, y, cv, hu - 0.02, 0.04, hv - 0.02, TINT.fixture);
        soup.box(cu, y + 0.11, cv, hu - 0.08, 0.07, hv - 0.08, CANVAS, 0, (rng.next() - 0.5) * 0.05);
      }
      soup.box(cu, b.y0 + tall / 2, wall - Math.sign(cv) * 0.03, hu, tall / 2, 0.02, WOOD);
    }
  }
  // Stools tipped over by the table.
  for (const [u, v, a] of [[-21.9, 0.6, 0.4], [-22.2, -1.0, 2.1]] as const) {
    soup.cylinder(v3(u - Math.cos(a) * 0.3, MAIN_DECK + 0.2, v + Math.sin(a) * 0.3), v3(u + Math.cos(a) * 0.3, MAIN_DECK + 0.2, v - Math.sin(a) * 0.3), 0.18, TINT.fixture, 8);
  }
  // Bridge: the engine telegraph and the binnacle by the wheel, the radar's pedestal, a chair on its side.
  const front = H.u1 - BULKHEAD;
  // (Clear of the open window bays either side of the console, which divers swim through.)
  soup.cylinder(v3(front - 1.0, DECK_A_TOP, -0.85), v3(front - 1.0, DECK_A_TOP + 1.0, -0.85), 0.1, TINT.fixture, 8);
  soup.cylinder(v3(front - 1.0, DECK_A_TOP + 1.12, -1.0), v3(front - 1.0, DECK_A_TOP + 1.12, -0.7), 0.2, ENAMEL, 10);
  soup.cylinder(v3(front - 2.1, DECK_A_TOP, 0), v3(front - 2.1, DECK_A_TOP + 1.1, 0), 0.16, TINT.fixture, 8, 0.12);
  soup.cylinder(v3(front - 2.1, DECK_A_TOP + 1.1, 0), v3(front - 2.1, DECK_A_TOP + 1.3, 0), 0.2, TINT.dark, 10, 0.12);
  soup.box(front - 0.4, DECK_A_TOP + 1.3, 0.62, 0.3, 0.25, 0.3, TINT.dark);
  soup.box(-18.4, DECK_A_TOP + 0.3, -2.2, 0.3, 0.3, 0.25, TINT.fixture, 0.6, 1.3);
  strongboxBody(soup);
  // Silt along the engine room's sides, and a skim of it in the corners of deck A.
  for (const side of [-1, 1]) silt(soup, -23.4, -9.4, TANK_TOP, side * (SHIP_HALF_BEAM - SHELL - 0.02), 0.26, 1.2);
  silt(soup, -17.6, -14.6, MAIN_DECK, -(H.v1 - BULKHEAD - 0.02), 0.12, 0.7);
  void rng;
}

/** Debris between the two halves and round the break, on the sand, in the bow section's frame (y over its keel). */
function debris(soup: Soup, sand: number): void {
  const rng = createRng(0xdeb5);
  for (let i = 0; i < 14; i++) {
    const u = -7 - rng.next() * 9;
    const v = -3 + rng.next() * 14;
    const y = sand + 0.05;
    const kind = rng.next();
    if (kind < 0.5) soup.box(u, y + 0.03, v, 0.4 + rng.next() * 0.9, 0.03, 0.3 + rng.next() * 0.6, TINT.plate, rng.next() * 3, (rng.next() - 0.5) * 0.5, (rng.next() - 0.5) * 0.5);
    else if (kind < 0.8) {
      const a = rng.next() * Math.PI;
      soup.cylinder(v3(u - Math.cos(a) * 0.45, y + 0.28, v + Math.sin(a) * 0.45), v3(u + Math.cos(a) * 0.45, y + 0.28, v - Math.sin(a) * 0.45), 0.3, TINT.funnel, 10);
    } else {
      const a = rng.next() * Math.PI;
      const l = 1.5 + rng.next() * 2.5;
      soup.cylinder(v3(u - Math.cos(a) * l, y + 0.12, v + Math.sin(a) * l), v3(u + Math.cos(a) * l, y + 0.12, v - Math.sin(a) * l), 0.12, TINT.fixture, 6);
    }
  }
}

/**
 * How much daylight reaches a point in a section's frame (0..1, kept on the vertices): full outside, a little less
 * low by the sand, and inside the holds, store, engine room and deckhouse dim but for near their openings.
 */
export function daylight(s: WreckSection, u: number, v: number, y: number): number {
  const within = Math.abs(v) < hullHalfBeam(u) - 0.2 && u > s.from + 0.05 && u < s.to - 0.05;
  const near = (d: number, reach: number) => Math.max(0, 1 - d / reach);
  const rect = (r: { u0: number; u1: number; v0: number; v1: number }) => Math.hypot(Math.max(r.u0 - u, 0, u - r.u1), Math.max(r.v0 - v, 0, v - r.v1));
  if (within && y < MAIN_DECK - 0.15) {
    // Below decks: daylight down the hatches (bow) or the companionway (stern), and in at the break.
    let light = s.name === 'bow' ? Math.max(...HATCHES.map((h) => near(rect(h), 4))) : 0;
    light = Math.max(light, s.name === 'bow' ? near(u - s.from, 9) : near(s.to - u, 8));
    return 0.12 + 0.6 * light;
  }
  if (s.name === 'bow' && within && u > FOCSLE_AFT && u < FOCSLE_ROOM_END + 0.1 && y < FOCSLE_DECK - 0.35) return 0.14 + 0.4 * near(u - FOCSLE_AFT, 3) * near(Math.abs(v), 3);
  if (s.name === 'stern' && u > HOUSE.u0 + 0.1 && u < HOUSE.u1 - 0.1 && Math.abs(v) < HOUSE.v1 - 0.1 && y > MAIN_DECK - 0.1 && y < BRIDGE_TOP - 0.35) {
    // Deck A: in at its door; the bridge: in at its windows and side doors.
    const doorA = near(HOUSE.u1 - u, 4) * near(Math.abs(v), 4);
    const bridge = y > DECK_A_TOP - 0.3 ? Math.max(near(HOUSE.u1 - u, 5), near(HOUSE.v1 - Math.abs(v), 2) * near(Math.abs(u + 16.4), 3)) : 0;
    return 0.2 + 0.55 * Math.max(doorA, bridge);
  }
  return 0.62 + 0.38 * Math.min(1, Math.max(0, (y - 1.2) / 3));
}

function wreckMaterial(maps: { map: THREE.Texture | null; normal: THREE.Texture | null; orm: THREE.Texture | null }): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0 });
  m.name = 'shipwreck';
  if (maps.map) m.map = maps.map;
  if (maps.normal) {
    m.normalMap = maps.normal;
    m.normalScale.set(1.2, 1.2);
  }
  // (Not the set's roughness: its smooth paint patches caught the light as pale blotches. Growth leaves it all matte.)
  const p = positionWorld;
  // The rust set gives the steel its detail (pitting, flaking paint), at half strength: its pale paint patches would
  // read as camouflage blotches through the growth.
  const tex = maps.map ? materialColor.rgb : vec3(0.42, 0.3, 0.24);
  const detail = mix(float(1), tex.dot(vec3(0.3, 0.55, 0.15)).div(0.36).clamp(0.55, 1.5), 0.5);
  const steel = vec3(0.5, 0.4, 0.33).mul(detail).mul(vertexColor().rgb);
  const shade = attribute('shade', 'float');
  // Decades down: the steel is mostly hidden under a fuzz of growth. Encrusting patches (dull coralline, rust-orange
  // sponge, dark tunicates) over everything, rust bleeding down the sides in streaks, and algae turf on what faces up.
  const patches = mx_noise_float(p.mul(0.38));
  const fine = mx_noise_float(p.mul(2.2));
  const grain = mx_noise_float(p.mul(7.5));
  const crust = mix(mix(vec3(0.5, 0.46, 0.4), vec3(0.62, 0.3, 0.17), smoothstep(0.15, 0.5, fine)), vec3(0.1, 0.1, 0.09), smoothstep(0.4, 0.7, grain.mul(0.6).add(fine.mul(0.5))));
  const blotch = mx_noise_float(p.mul(1.1));
  const streaks = smoothstep(0.1, 0.6, mx_noise_float(vec3(p.x.mul(1.6), p.y.mul(0.12), p.z.mul(1.6))));
  const up = smoothstep(0.35, 0.9, normalWorld.y);
  const turf = mix(vec3(0.16, 0.2, 0.1), vec3(0.27, 0.21, 0.13), smoothstep(-0.3, 0.4, fine));
  let color = mix(steel.mul(0.8), crust, smoothstep(-0.2, 0.3, patches).mul(0.8));
  color = color.mul(float(1).sub(streaks.mul(0.3))).mul(grain.mul(0.22).add(0.92)).mul(blotch.mul(0.35).add(0.95));
  // Turf needs light: in the open it covers what faces up; below decks a pale skim of silt settles there instead.
  const lit = smoothstep(0.3, 0.65, shade);
  const settled = mix(vec3(0.3, 0.27, 0.21), vec3(0.42, 0.38, 0.3), smoothstep(-0.4, 0.5, fine.add(patches.mul(0.6)))).mul(grain.mul(0.18).add(0.93));
  color = mix(color, mix(settled, turf, lit), up.mul(mix(float(0.7), float(0.8), lit)));
  // Plate seams: welded strakes about 1.6 m tall and 6 m long on the hull and bulkheads (uvs are metres).
  const st = uv();
  const seam = smoothstep(0.035, 0.0, fract(st.y.div(1.6)).min(fract(st.y.div(1.6)).oneMinus())).max(smoothstep(0.012, 0.0, fract(st.x.div(6)).min(fract(st.x.div(6)).oneMinus())));
  color = color.mul(float(1).sub(seam.mul(0.35)));
  // Undersides see little of the light coming down.
  color = color.mul(mix(float(1), float(0.4), smoothstep(0.3, 0.9, normalWorld.y.negate())));
  color = color.mul(shade);
  m.colorNode = throughWater(color);
  m.emissiveNode = causticLight(1.1).mul(color).mul(up.mul(0.7).add(0.3)).mul(shade.sub(0.4).max(0).mul(1.6));
  return m;
}

/** Where coral, sponges and fans grow on the wreck: decks, rails and the deckhouse roof, a few in the holds. */
interface Growth {
  kind: CoralKind;
  matrix: THREE.Matrix4;
}

function growths(keep: number): Growth[] {
  const rng = createRng(0x9e7c);
  const out: Growth[] = [];
  const q = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const put = (s: WreckSection, kind: CoralKind, u: number, v: number, y: number, scale: number, lean = 0, leanYaw = 0) => {
    if (rng.next() > keep) return;
    const w = sectionToWorld(s, u, v, y);
    const fan = kind === CoralKind.SeaFan;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), fan ? CURRENT_YAW + (rng.next() - 0.5) * 0.5 : rng.next() * Math.PI * 2);
    tilt.setFromAxisAngle(new THREE.Vector3(Math.cos(leanYaw), 0, Math.sin(leanYaw)), lean);
    q.premultiply(tilt);
    out.push({ kind, matrix: new THREE.Matrix4().compose(new THREE.Vector3(w.x, w.y, w.z), q, new THREE.Vector3(scale, scale, scale)) });
  };
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng.next() * xs.length)]!;
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const openDeck = (u: number, v: number) => !HATCHES.some((h) => u > h.u0 - 0.5 && u < h.u1 + 0.5 && v > h.v0 - 0.5 && v < h.v1 + 0.5) && Math.abs(u - HOLD_BULKHEAD) > 0.6;
  // Main deck of the bow: sponges and fans scattered, thicker toward the rails.
  for (let i = 0; i < 46; i++) {
    const u = -5.6 + rng.next() * 19;
    const side = rng.next() < 0.5 ? -1 : 1;
    const v = side * (1 + Math.sqrt(rng.next()) * (SHIP_HALF_BEAM - SHELL - 1.4));
    if (!openDeck(u, v)) continue;
    const kind = pick([CoralKind.BarrelSponge, CoralKind.TubeSponge, CoralKind.TubeSponge, CoralKind.SeaRod, CoralKind.SeaFan, CoralKind.BoulderStar, CoralKind.BrainCoral]);
    put(bow, kind, u, v, MAIN_DECK, 0.5 + rng.next() * 0.7);
  }
  // Fans and rods along the bulwark tops, leaning out into the current.
  for (const s of [bow, stern]) {
    for (let u = s.from + 1; u < s.to - 1; u += 1.1 + rng.next() * 2.2) {
      const side = rng.next() < 0.5 ? -1 : 1;
      const top = s.name === 'bow' && u >= FOCSLE_AFT ? FOCSLE_DECK + BULWARK * 0.9 : MAIN_DECK + BULWARK;
      const kind = rng.next() < 0.65 ? CoralKind.SeaFan : CoralKind.SeaRod;
      put(s, kind, u, side * (hullHalfBeam(u) - SHELL / 2), top, 0.6 + rng.next() * 0.7, rng.next() * 0.3, rng.next() * Math.PI * 2);
    }
  }
  // The fo'c'sle deck and the deckhouse's roofs.
  for (let i = 0; i < 12; i++) {
    const u = FOCSLE_AFT + 0.6 + rng.next() * 9;
    const v = (rng.next() - 0.5) * 2 * (hullHalfBeam(u) - 0.8);
    if (Math.abs(u - 21.8) < 1.2 && Math.abs(v) < 2) continue;
    put(bow, pick([CoralKind.BarrelSponge, CoralKind.SeaFan, CoralKind.TubeSponge, CoralKind.BoulderStar]), u, v, FOCSLE_DECK, 0.5 + rng.next() * 0.6);
  }
  for (let i = 0; i < 14; i++) {
    const u = HOUSE.u0 + 0.5 + rng.next() * 9;
    const v = (rng.next() - 0.5) * 2 * (HOUSE.v1 - 0.6);
    if (u > -23 && u < -19.4 && Math.abs(v) < 1.6) continue;
    put(stern, pick([CoralKind.SeaFan, CoralKind.TubeSponge, CoralKind.BarrelSponge, CoralKind.SeaRod]), u, v, BRIDGE_TOP, 0.5 + rng.next() * 0.6);
  }
  // The stern's open deck forward of the house.
  for (let i = 0; i < 12; i++) {
    const u = HOUSE.u1 + 0.6 + rng.next() * 5;
    const v = (rng.next() - 0.5) * 2 * (SHIP_HALF_BEAM - 1);
    put(stern, pick([CoralKind.BarrelSponge, CoralKind.TubeSponge, CoralKind.SeaRod, CoralKind.BrainCoral]), u, v, MAIN_DECK, 0.5 + rng.next() * 0.6);
  }
  // Coaming tops: tube sponges.
  for (const h of HATCHES) {
    for (let i = 0; i < 4; i++) {
      const alongU = rng.next() < 0.5;
      const u = alongU ? h.u0 + rng.next() * (h.u1 - h.u0) : rng.next() < 0.5 ? h.u0 - 0.12 : h.u1 + 0.12;
      const v = alongU ? (rng.next() < 0.5 ? h.v0 - 0.12 : h.v1 + 0.12) : h.v0 + rng.next() * (h.v1 - h.v0);
      if (h === HATCHES[0] && v > 0.4 && alongU) continue;
      put(bow, CoralKind.TubeSponge, u, v, MAIN_DECK + COAMING, 0.45 + rng.next() * 0.3);
    }
  }
  // A few sponges on the holds' floors under the hatches, where light gets in.
  for (const h of HATCHES) {
    for (let i = 0; i < 3; i++) put(bow, pick([CoralKind.BarrelSponge, CoralKind.TubeSponge]), h.u0 + rng.next() * (h.u1 - h.u0), -1.8 + rng.next() * 3.2, TANK_TOP, 0.45 + rng.next() * 0.35);
  }
  return out;
}

/** The fish schools that live round the wreck: over its decks, in the forward hold, by the bridge and in the lee of the break. */
export function wreckSchools(): { x: number; y: number; z: number; radius: number; species: number; count: number; room?: number }[] {
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const at = (s: WreckSection, u: number, v: number, y: number) => sectionToWorld(s, u, v, y);
  return [
    { ...at(bow, 8, 0, MAIN_DECK + 4), radius: 3.5, species: 4, count: 26 },
    { ...at(bow, 0, 0, MAIN_DECK + 2.2), radius: 2.4, species: 2, count: 20 },
    { ...at(bow, 9, 2.2, TANK_TOP + 1.5), radius: 1.6, species: 1, count: 12, room: 1.2 },
    { ...at(bow, -9, 3, TANK_TOP + 1.2), radius: 2.2, species: 2, count: 18 },
    { ...at(stern, -12, 0, BRIDGE_TOP + 2.5), radius: 3, species: 3, count: 34 },
    { ...at(bow, 20, 0, FOCSLE_DECK + 2), radius: 2.2, species: 0, count: 14 },
    // Small ones inside: the aft hold under its hatch, the fo'c'sle store, the engine room's port passage, deck A and the bridge.
    { ...at(bow, -1.2, 1.4, TANK_TOP + 2.1), radius: 1.4, species: 3, count: 14, room: 1 },
    { ...at(bow, 16.6, 0.2, MAIN_DECK + 1.3), radius: 0.8, species: 1, count: 8, room: 0.4 },
    { ...at(stern, -14.5, -2.9, TANK_TOP + 1.1), radius: 0.8, species: 1, count: 8, room: 0.4 },
    { ...at(stern, -18.6, 0.4, MAIN_DECK + 1.6), radius: 0.9, species: 3, count: 10, room: 0.5 },
    { ...at(stern, -18.2, 0, DECK_A_TOP + 1.6), radius: 0.9, species: 3, count: 8, room: 0.5 },
    // Round the outside: a bait ball of chromis over the forward hatch, jacks wheeling over the bridge, grunts and
    // spadefish along the hull, snapper by the stern and in the debris, groupers in the shadows at the break and the
    // forefoot, and barracuda hanging over it all.
    { ...at(bow, 6, 0, MAIN_DECK + 7), radius: 3, species: 3, count: 90 },
    { ...at(stern, -16, 0, BRIDGE_TOP + 6), radius: 5, species: 4, count: 40 },
    { ...at(bow, 0, 8.5, TANK_TOP + 1.2), radius: 2.2, species: 2, count: 28 },
    { ...at(bow, 12, -8.5, TANK_TOP + 1.5), radius: 2.2, species: 2, count: 24 },
    { ...at(bow, 16, -7.5, MAIN_DECK + 1), radius: 2.4, species: 8, count: 16 },
    { ...at(stern, -20, 8.5, TANK_TOP + 2), radius: 2, species: 6, count: 12 },
    { ...at(bow, -10, -6, TANK_TOP + 2.5), radius: 2, species: 6, count: 10 },
    { ...at(bow, -8.2, 2, TANK_TOP + 0.9), radius: 1.2, species: 5, count: 2, room: 0.8 },
    { ...at(stern, -6, 4, TANK_TOP + 1), radius: 1, species: 5, count: 1, room: 0.8 },
    { ...at(bow, 23, 5, TANK_TOP + 1.2), radius: 0.8, species: 5, count: 1, room: 0.8 },
    { ...at(bow, 2, 0, MAIN_DECK + 11), radius: 4, species: 7, count: 4 },
    { ...at(stern, -14, 7.5, MAIN_DECK + 3), radius: 3, species: 7, count: 3 },
  ];
}

export class ShipwreckView {
  readonly group = new THREE.Group();
  private requested = false;
  private disposed = false;
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private textures: THREE.Texture[] = [];
  private held: THREE.Texture[] = [];
  private instanced: THREE.InstancedMesh[] = [];
  /** Built (for tests and the debug hook). */
  built = false;
  private strongboxDoor: THREE.Mesh | null = null;
  private doorTarget = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly quality: WreckQuality,
    private readonly tier: 'low' | 'medium' | 'high',
  ) {
    this.group.name = 'shipwreck';
    this.group.visible = false;
  }

  /** Each frame with the camera. */
  update(camera: THREE.Camera): void {
    const c = camera.position;
    const near = Math.hypot(c.x - DEEP_WRECK_SITE.x, c.z - DEEP_WRECK_SITE.z) < WRECK_RANGE;
    const visible = near && (c.y < WATER_LEVEL || (this.quality.fromAbove && c.y < WATER_LEVEL + 40));
    this.group.visible = visible;
    if (visible && !this.requested) this.load();
    // The door swings to where it should be (a cracked box's falls open slowly, as heavy steel does under water).
    const d = this.strongboxDoor;
    if (d && d.rotation.y !== this.doorTarget) d.rotation.y += (this.doorTarget - d.rotation.y) * 0.05 + Math.sign(this.doorTarget - d.rotation.y) * Math.min(0.002, Math.abs(this.doorTarget - d.rotation.y));
  }

  private load(): void {
    this.requested = true;
    const set = this.assets?.material('rust') ?? null;
    if (!this.assets || !set) {
      this.build({ map: null, normal: null, orm: null });
      return;
    }
    const assets = this.assets;
    const maps = assets.setMaps(set, this.tier === 'low' ? 512 : 1024);
    const load = (file: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
      if (!file) return Promise.resolve(null);
      return assets.setTexture(file, { srgb, tile: set.tile, anisotropy: this.tier === 'low' ? 2 : 8 }).then((t) => {
        if (this.disposed) assets.releaseTexture(t);
        else this.held.push(t);
        return t;
      });
    };
    void Promise.all([load(maps.color, true), load(maps.normal, false), Promise.resolve(null)])
      .then(([map, normal, orm]) => {
        if (!this.disposed) this.build({ map, normal, orm });
      })
      .catch((e: unknown) => {
        console.warn('shipwreck textures failed to load', e);
        if (!this.disposed) this.build({ map: null, normal: null, orm: null });
      });
  }

  private build(maps: { map: THREE.Texture | null; normal: THREE.Texture | null; orm: THREE.Texture | null }): void {
    const material = wreckMaterial(maps);
    this.materials.push(material);
    const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
    const sections: [WreckSection, 0 | 1][] = [
      [bow, 0],
      [stern, 1],
    ];
    for (const [s, index] of sections) {
      const soup = new Soup();
      shell(soup, s, s.name === 'bow' ? 'from' : 'to', (u) => (s.name === 'bow' && u >= FOCSLE_AFT ? FOCSLE_DECK + BULWARK * 0.9 : MAIN_DECK + BULWARK));
      plates(soup, index);
      if (s.name === 'bow') {
        bowDetail(soup);
        bowInterior(soup);
        // The debris field lies by the bow's break; its sand is the seabed under it.
        const mid = sectionToWorld(s, -11, 4, 0);
        debris(soup, deepSeabedY(mid.x, mid.z) - s.y);
      } else {
        sternDetail(soup);
        sternInterior(soup);
      }
      const g = soup.geometry();
      const pos = g.attributes.position as THREE.BufferAttribute;
      const shade = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) shade[i] = daylight(s, pos.getX(i), pos.getZ(i), pos.getY(i));
      g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
      g.computeBoundingSphere();
      this.geometries.push(g);
      const mesh = new THREE.Mesh(g, material);
      mesh.name = `shipwreck-${s.name}`;
      mesh.position.set(s.x, s.y, s.z);
      mesh.rotation.y = s.yaw;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    this.berm();
    this.shafts();
    this.finds();
    this.door(material);
    this.car(material);
    this.dress();
    this.built = true;
  }

  /**
   * Sand banked against the hull where the current has piled it (a scour berm), so the sections sit in the bed rather
   * than on it: a skirt from a little up each side down and out onto the seabed, in the seabed's own sand.
   */
  private berm(): void {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of WRECK_SECTIONS) {
      const pos: number[] = [];
      const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(1, 1, 1));
      const sandAt = (u: number, v: number) => {
        const w = sectionToWorld(s, u, v, 0);
        return deepSeabedY(w.x, w.z) - s.y;
      };
      const step = 1;
      const from = s.from + 0.3;
      // The bow's forefoot lifts clear of the sand: the berm stops where the keel comes up out of it.
      const to = s.name === 'bow' ? 22 : s.to - 0.3;
      for (const side of [-1, 1]) {
        for (let u = from; u < to - 1e-6; u += step) {
          const e = Math.min(to, u + step);
          const ring = (uu: number) => {
            const B = hullHalfBeam(uu);
            const sand = sandAt(uu, side * (B + 2.4));
            const lift = 0.35 + 0.25 * Math.sin(uu * 0.7 + side) ** 2;
            return [v3(uu, sand + lift, side * (B - 0.05)), v3(uu, sand + lift * 0.45, side * (B + 0.9)), v3(uu, sand - 0.12, side * (B + 2.6))];
          };
          const a = ring(u);
          const b = ring(e);
          for (let k = 0; k < 2; k++) {
            const quad = side > 0 ? [a[k]!, a[k + 1]!, b[k + 1]!, b[k]!] : [a[k]!, b[k]!, b[k + 1]!, a[k + 1]!];
            for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...quad[i]!.clone().applyMatrix4(m).toArray());
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      parts.push(g);
    }
    const merged = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (!merged) return;
    this.geometries.push(merged);
    const material = sandMaterial(null);
    this.materials.push(material);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = 'shipwreck-berm';
    this.group.add(mesh);
  }

  /**
   * Shafts of daylight down through the open hatches onto the hold floors: additive, slanted a little with the sun,
   * brightest at the top and fading out on the way down, shimmering as the surface moves, and gone with distance.
   */
  private shafts(): void {
    const [bow] = WRECK_SECTIONS as [WreckSection];
    const pos: number[] = [];
    const fade: number[] = [];
    const edge: number[] = [];
    const top = MAIN_DECK + COAMING;
    const bottom = TANK_TOP + 0.05;
    // The sun's lean in the section frame: the light comes down a little forward and to starboard.
    const du = 0.9;
    const dv = 0.7;
    // Hatch 1 is half covered by its pontoon (v 0.6 on), hatch 2 is open. A few sheets across each, inset.
    const openings = [
      { u0: HATCHES[0]!.u0 + 0.3, u1: HATCHES[0]!.u1 - 0.3, v0: HATCHES[0]!.v0 + 0.3, v1: 0.4 },
      { u0: HATCHES[1]!.u0 + 0.3, u1: HATCHES[1]!.u1 - 0.3, v0: HATCHES[1]!.v0 + 0.3, v1: HATCHES[1]!.v1 - 0.3 },
    ];
    const m = new THREE.Matrix4().compose(new THREE.Vector3(bow.x, bow.y, bow.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bow.yaw), new THREE.Vector3(1, 1, 1));
    const drop = v3(du, bottom - top, dv);
    // Each sheet in two halves, clear at its sides and full down its middle, so no hard edge shows.
    const sheet = (a: THREE.Vector3, b: THREE.Vector3) => {
      const mid = a.clone().lerp(b, 0.5);
      for (const [l, r, el, er] of [[a, mid, 0, 1], [mid, b, 1, 0]] as const) {
        const lb = l.clone().add(drop);
        const rb = r.clone().add(drop);
        for (const [p, f, e] of [[l, 1, el], [r, 1, er], [rb, 0, er], [l, 1, el], [rb, 0, er], [lb, 0, el]] as const) {
          pos.push(...p.clone().applyMatrix4(m).toArray());
          fade.push(f);
          edge.push(e);
        }
      }
    };
    for (const o of openings) {
      // Sheets along u at a few v, and across at a few u: crossing, so the shaft has body from any side.
      for (const t of [0.2, 0.5, 0.8]) {
        const v = o.v0 + (o.v1 - o.v0) * t;
        sheet(v3(o.u0, top, v), v3(o.u1, top, v));
        const u = o.u0 + (o.u1 - o.u0) * t;
        sheet(v3(u, top, o.v0), v3(u, top, o.v1));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('fade', new THREE.Float32BufferAttribute(fade, 1));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.computeBoundingSphere();
    this.geometries.push(g);
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    material.name = 'shipwreck-shafts';
    const p = positionWorld;
    const f = attribute('fade', 'float');
    // Streaks that drift slowly, as the surface ripples move the light above.
    const streak = smoothstep(-0.2, 0.6, mx_noise_float(vec3(p.x.mul(1.3).add(time.mul(0.25)), p.y.mul(0.08), p.z.mul(1.3).sub(time.mul(0.18)))));
    const near = smoothstep(32, 6, p.distance(cameraPosition));
    // Soft at the top too, where it comes in under the coaming, and nothing at the floor.
    const body = smoothstep(0, 1, attribute('edge', 'float')).mul(smoothstep(1, 0.85, f)).mul(f.mul(f).mul(0.8).add(0.08)).mul(smoothstep(0, 0.12, f));
    material.colorNode = vec3(0.32, 0.5, 0.52).mul(body).mul(streak.mul(0.8).add(0.2)).mul(near).mul(0.26);
    this.materials.push(material);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'shipwreck-shafts';
    mesh.renderOrder = 2;
    mesh.frustumCulled = true;
    this.group.add(mesh);
  }

  /** The strongbox's door: shut, or swung open once it has been cracked (setStrongboxOpen). */
  private door(material: THREE.Material): void {
    const stern = WRECK_SECTIONS[1]!;
    const g = strongboxDoor().geometry();
    const pos = g.attributes.position as THREE.BufferAttribute;
    const shade = new Float32Array(pos.count);
    // Lit as the bridge is where the door stands.
    shade.fill(daylight(stern, STRONGBOX.u0 + 0.3, STRONGBOX.v1 + 0.2, STRONGBOX.y0 + 0.4));
    g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
    g.computeBoundingSphere();
    this.geometries.push(g);
    const hinge = new THREE.Group();
    hinge.name = 'shipwreck-strongbox';
    hinge.position.copy(sectionToWorld(stern, STRONGBOX.u0, STRONGBOX.v1, STRONGBOX.y0));
    hinge.rotation.y = stern.yaw;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'shipwreck-strongbox-door';
    hinge.add(mesh);
    this.strongboxDoor = mesh;
    mesh.rotation.y = this.doorTarget;
    this.group.add(hinge);
  }

  /** The strongbox cracked and emptied (its door hangs open) or restocked and shut. */
  setStrongboxOpen(open: boolean): void {
    this.doorTarget = open ? -1.9 : 0;
  }

  /** The skeleton, the bales, the moray and the octopus (wreck-finds.ts): one mesh. */
  private finds(): void {
    const { geometry, material } = wreckFinds(daylight);
    this.geometries.push(geometry);
    this.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'shipwreck-finds';
    this.group.add(mesh);
  }

  /**
   * A car that went down with the ship as deck cargo, in the forward hold under the hatch: the traffic compact's model,
   * fitted to its collision box (SUNKEN_CAR), settled nose-down a little, in the wreck's own rusted, fouled steel.
   */
  private car(material: THREE.Material): void {
    const id = 'traffic-compact';
    if (!this.assets?.has(id)) return;
    void this.assets
      .gltf(id, 1)
      .then((gltf) => {
        if (this.disposed) return;
        gltf.scene.updateMatrixWorld(true);
        const parts: THREE.BufferGeometry[] = [];
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const g = new THREE.BufferGeometry();
          const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
          // As floats: the built models' positions are quantized (normalized int16), which transforms would clamp.
          const a = src.attributes.position!;
          const xyz = new Float32Array(a.count * 3);
          for (let i = 0; i < a.count; i++) xyz.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
          g.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
          g.applyMatrix4(mesh.matrixWorld);
          if (src !== mesh.geometry) src.dispose();
          parts.push(g);
        });
        const merged = parts.length ? mergeGeometries(parts) : null;
        for (const g of parts) g.dispose();
        if (!merged) return;
        merged.computeBoundingBox();
        const bb = merged.boundingBox!;
        const size = bb.getSize(new THREE.Vector3());
        // Length along u: turn the model if it's longer in z than in x.
        if (size.z > size.x) {
          merged.rotateY(Math.PI / 2);
          merged.computeBoundingBox();
          bb.copy(merged.boundingBox!);
          bb.getSize(size);
        }
        const C = SUNKEN_CAR;
        const fit = Math.min((C.u1 - C.u0) / size.x, (C.v1 - C.v0) / size.z, (C.y1 - C.y0) / size.y);
        const centre = bb.getCenter(new THREE.Vector3());
        merged.translate(-centre.x, -bb.min.y, -centre.z);
        merged.scale(fit, fit, fit);
        // Settled: sunk an inch into the silt, a slight lean, turned with its box.
        merged.rotateX(0.04);
        merged.rotateY(C.turn);
        merged.translate((C.u0 + C.u1) / 2, C.y0 - 0.04, (C.v0 + C.v1) / 2);
        merged.computeVertexNormals();
        const pos = merged.attributes.position as THREE.BufferAttribute;
        const nor = merged.attributes.normal as THREE.BufferAttribute;
        const n = pos.count;
        const uvs = new Float32Array(n * 2);
        const colors = new Float32Array(n * 3);
        const shade = new Float32Array(n);
        const bow = WRECK_SECTIONS[0]!;
        const p = new THREE.Vector3();
        const q = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
          p.fromBufferAttribute(pos, i);
          q.fromBufferAttribute(nor, i);
          const [a, b] = boxUv(p, q);
          uvs[i * 2] = a;
          uvs[i * 2 + 1] = b;
          // Its paint long gone to rust, a little redder than the ship's steel.
          colors.set([0.72, 0.5, 0.4], i * 3);
          shade[i] = daylight(bow, p.x, p.z, p.y);
        }
        merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        merged.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
        merged.computeBoundingSphere();
        this.geometries.push(merged);
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = 'shipwreck-car';
        mesh.position.set(bow.x, bow.y, bow.z);
        mesh.rotation.y = bow.yaw;
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      })
      .catch((e: unknown) => console.warn('shipwreck car failed to load', e));
  }

  /** The coral, sponges and fans: one instanced mesh per kind. */
  private dress(): void {
    const all = growths(this.quality.keep);
    const byKind = new Map<CoralKind, THREE.Matrix4[]>();
    for (const g of all) {
      const list = byKind.get(g.kind);
      if (list) list.push(g.matrix);
      else byKind.set(g.kind, [g.matrix]);
    }
    // (The fans' texture is drawn on a canvas: none outside a browser, as in unit tests.)
    const fanTexture = byKind.has(CoralKind.SeaFan) && canDraw2d() ? seaFanTexture() : null;
    if (fanTexture) this.textures.push(fanTexture);
    for (const [kind, matrices] of byKind) {
      const model = REEF_MODELS[kind];
      if (model) {
        if (!this.assets?.has(model)) continue;
        void this.assets
          .gltf(model, 1)
          .then((gltf) => {
            if (this.disposed) return;
            const src = firstMesh(gltf.scene);
            const material = scanMaterial(src.material as THREE.MeshStandardMaterial);
            this.materials.push(material);
            this.addInstances(`shipwreck-${model}`, src.geometry, material, matrices, src.matrixWorld);
          })
          .catch((e: unknown) => console.warn(`shipwreck coral ${model} failed to load`, e));
        continue;
      }
      const geometry = kind === CoralKind.SeaFan ? seaFan(777) : kind === CoralKind.SeaRod ? seaRod(778) : tubeSponge(779);
      this.geometries.push(geometry);
      const material = softMaterial(kind, kind === CoralKind.SeaFan ? fanTexture : null);
      this.materials.push(material);
      this.addInstances(`shipwreck-kind-${kind}`, geometry, material, matrices, new THREE.Matrix4());
    }
  }

  private addInstances(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[], base: THREE.Matrix4): void {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    mesh.name = name;
    const m = new THREE.Matrix4();
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, m.multiplyMatrices(matrix, base)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.instanced.push(mesh);
    this.group.add(mesh);
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.instanced) m.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    if (this.assets) for (const t of this.held) this.assets.releaseTexture(t);
    this.group.clear();
  }
}

/** A 2D canvas to paint the fan texture on (not in the unit tests, whose DOM shims may lack one). */
function canDraw2d(): boolean {
  if (typeof document === 'undefined') return false;
  const c = document.createElement('canvas') as { getContext?: unknown };
  return typeof c.getContext === 'function';
}
