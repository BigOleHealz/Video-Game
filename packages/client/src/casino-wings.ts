import * as THREE from 'three/webgpu';
import {
  CASINO_ROOM,
  CASINO_WINGS,
  FAN_HALL_BAR,
  FAN_HALL_LOUNGES,
  SUPPER_BOOTHS,
  SUPPER_CHAIR_REACH,
  SUPPER_PIANO,
  SUPPER_TABLES,
  WINGS_DIVIDER,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { carpetTexture, disposeInstances, goldLettering, instanceModel, InteriorMaterials, MergeBuilder, type Placement } from './interior-kit';

export const label = (text: string, color: string, width: number, height: number, font: string): THREE.CanvasTexture => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

/** Where the wings' two doorways cut the casino's west wall: the gaps, in z, in order. */
export const WING_DOORWAYS: readonly (readonly [number, number])[] = [CASINO_WINGS.fanHall.door, CASINO_WINGS.supperClub.door].map((d) => [d.z - d.halfGap, d.z + d.halfGap] as const);

const H = CASINO_WINGS.height;
/** The casino's ceiling height, shared by the wings and the gaming floor. */
export const INTERIOR_HEIGHT = H;
/** The wings' inner faces. The casino's west wall is 0.5 m thick, its wing side at x -74.5 (where collision has it). */
const WEST = CASINO_WINGS.fanHall.x - CASINO_WINGS.fanHall.hx;
const EAST = CASINO_ROOM.x - CASINO_ROOM.hx - 0.5;
const FAN_N = CASINO_WINGS.fanHall.z - CASINO_WINGS.fanHall.hz;
const FAN_S = WINGS_DIVIDER.z - WINGS_DIVIDER.hz;
const SUP_N = WINGS_DIVIDER.z + WINGS_DIVIDER.hz;
const SUP_S = CASINO_WINGS.supperClub.z + CASINO_WINGS.supperClub.hz;
/** Doorway height in the wings (the casino side's gold lintel sits at the same height). */
const DOOR_H = 3.7;

/** The panelled wall's heights, bottom to top. */
const SKIRT = 0.16;
const RAIL = 1.0;
const RAIL_TOP = 1.06;
const FRIEZE = 4.7;
const CROWN = 5.25;

/** Where each wall's pilasters stand, along it: north, south, west and east. */
export interface Pilasters {
  n: number[];
  s: number[];
  w: number[];
  e: number[];
}

export interface Palette {
  floorField: THREE.Material;
  floorBorder: THREE.Material;
  inlay: THREE.Material;
  walnut: THREE.Material;
  panel: THREE.Material;
  gold: THREE.Material;
  plaster: THREE.Material;
  coffer: THREE.Material;
  blackMarble: THREE.Material;
}

/**
 * A wall face, panelled in the casino's way: a black-marble skirting, a walnut wainscot with raised panels under a
 * gold chair rail, fabric (or whatever `panel` is) between walnut pilasters above it with a gold frame in each bay, a
 * walnut frieze and a stepped gold-and-plaster cornice. The wall runs along `axis` from `from` to `to`; its face is
 * at `at` and the room is on the `inward` side. Doorways are gaps in it, with a walnut casing.
 */
export interface WallSpec {
  axis: 'x' | 'z';
  at: number;
  inward: 1 | -1;
  from: number;
  to: number;
  gaps?: readonly (readonly [number, number])[];
  /** Bays to leave for something else (a wine wall): no fabric or wainscot there, only pilasters, frieze and cornice. */
  open?: readonly (readonly [number, number])[];
}

/** Returns where the pilasters stand (along the wall), for sconces. */
export function panelWall(b: MergeBuilder, p: Palette, w: WallSpec, bayWidth = 2.3): number[] {
  // A box `proud` metres out from the face (starting `set` out), spanning a0..a1 along the wall and y0..y1.
  const piece = (m: THREE.Material, a0: number, a1: number, y0: number, y1: number, proud: number, set = 0): void => {
    const len = a1 - a0;
    const mid = (a0 + a1) / 2;
    const off = w.at + w.inward * (set + proud / 2);
    if (w.axis === 'z') b.slab(m, proud, y0, y1, len, off, mid);
    else b.slab(m, len, y0, y1, proud, mid, off);
  };
  const gaps = [...(w.gaps ?? [])].sort((a, c) => a[0] - c[0]);
  const spans: [number, number][] = [];
  let at = w.from;
  for (const [g0, g1] of gaps) {
    if (g0 > at) spans.push([at, g0]);
    at = g1;
  }
  if (at < w.to) spans.push([at, w.to]);
  const inOpen = (a: number): boolean => (w.open ?? []).some(([o0, o1]) => a > o0 - 1e-3 && a < o1 + 1e-3);
  const pilasters: number[] = [];
  for (const [s0, s1] of spans) {
    const n = Math.max(1, Math.round((s1 - s0) / bayWidth));
    const bay = (s1 - s0) / n;
    for (let i = 0; i <= n; i++) pilasters.push(s0 + i * bay);
    for (let i = 0; i < n; i++) {
      const a0 = s0 + i * bay;
      const a1 = a0 + bay;
      const open = inOpen((a0 + a1) / 2);
      if (!open) {
        piece(p.blackMarble, a0, a1, 0, SKIRT, 0.035);
        piece(p.walnut, a0, a1, SKIRT, RAIL, 0.025);
        // A raised panel in the wainscot, with a gold bead round it.
        piece(p.walnut, a0 + 0.3, a1 - 0.3, 0.3, RAIL - 0.12, 0.02, 0.025);
        piece(p.gold, a0 + 0.26, a1 - 0.26, RAIL - 0.12, RAIL - 0.1, 0.012, 0.025);
        piece(p.gold, a0 + 0.26, a1 - 0.26, 0.28, 0.3, 0.012, 0.025);
        piece(p.gold, a0, a1, RAIL, RAIL_TOP, 0.055);
        piece(p.panel, a0, a1, RAIL_TOP, FRIEZE, 0.015);
        // The bay's gold frame.
        const f0 = a0 + 0.36;
        const f1 = a1 - 0.36;
        piece(p.gold, f0, f1, RAIL_TOP + 0.22, RAIL_TOP + 0.25, 0.012, 0.015);
        piece(p.gold, f0, f1, FRIEZE - 0.25, FRIEZE - 0.22, 0.012, 0.015);
        piece(p.gold, f0, f0 + 0.03, RAIL_TOP + 0.22, FRIEZE - 0.22, 0.012, 0.015);
        piece(p.gold, f1 - 0.03, f1, RAIL_TOP + 0.22, FRIEZE - 0.22, 0.012, 0.015);
      }
    }
  }
  // Pilasters: walnut on a marble plinth, under a gold capital.
  for (const a of pilasters) {
    const a0 = Math.max(w.from, a - 0.17);
    const a1 = Math.min(w.to, a + 0.17);
    piece(p.blackMarble, a0, a1, 0, RAIL_TOP, 0.09);
    piece(p.walnut, a0, a1, RAIL_TOP, FRIEZE - 0.14, 0.075);
    piece(p.gold, a0 - 0.02, a1 + 0.02, FRIEZE - 0.14, FRIEZE, 0.095);
  }
  // Over each doorway the fabric carries on above a walnut casing.
  for (const [g0, g1] of gaps) {
    piece(p.panel, g0, g1, DOOR_H + 0.25, FRIEZE, 0.015);
    piece(p.walnut, g0 - 0.22, g1 + 0.22, DOOR_H, DOOR_H + 0.25, 0.1);
    piece(p.gold, g0 - 0.24, g1 + 0.24, DOOR_H + 0.25, DOOR_H + 0.29, 0.12);
    for (const [c0, c1] of [
      [g0 - 0.22, g0],
      [g1, g1 + 0.22],
    ] as const) {
      piece(p.walnut, c0, c1, 0, DOOR_H, 0.1);
      piece(p.blackMarble, c0 - 0.01, c1 + 0.01, 0, 0.3, 0.115);
    }
  }
  // Frieze and cornice run the whole length.
  piece(p.walnut, w.from, w.to, FRIEZE, CROWN, 0.04);
  piece(p.gold, w.from, w.to, CROWN, CROWN + 0.06, 0.075);
  piece(p.plaster, w.from, w.to, CROWN + 0.06, CROWN + 0.3, 0.14);
  piece(p.plaster, w.from, w.to, CROWN + 0.3, H, 0.24);
  piece(p.gold, w.from, w.to, CROWN + 0.28, CROWN + 0.31, 0.16);
  return pilasters.filter((a) => !gaps.some(([g0, g1]) => a > g0 - 0.3 && a < g1 + 0.3));
}

/**
 * A coffered ceiling: walnut beams on a grid with a gold line under each, a plaster step round the inside of each
 * coffer, and a softly glowing panel at its top, as though lit by a hidden cove.
 */
export function cofferedCeiling(b: MergeBuilder, p: Palette, x0: number, x1: number, z0: number, z1: number, nx: number, nz: number): void {
  const inset = 0.24;
  const ax0 = x0 + inset;
  const ax1 = x1 - inset;
  const az0 = z0 + inset;
  const az1 = z1 - inset;
  // The ceiling itself, out over the walls.
  b.slab(p.plaster, x1 - x0 + 1, H, H + 0.3, z1 - z0 + 1, (x0 + x1) / 2, (z0 + z1) / 2);
  const beam = 0.3;
  const depth = 0.38;
  const xs = Array.from({ length: nx + 1 }, (_, i) => ax0 + ((ax1 - ax0) * i) / nx);
  const zs = Array.from({ length: nz + 1 }, (_, i) => az0 + ((az1 - az0) * i) / nz);
  for (const x of xs.slice(1, -1)) {
    b.slab(p.walnut, beam, H - depth, H, az1 - az0, x, (az0 + az1) / 2);
    b.slab(p.gold, 0.08, H - depth - 0.015, H - depth, az1 - az0, x, (az0 + az1) / 2);
  }
  for (const z of zs.slice(1, -1)) {
    b.slab(p.walnut, ax1 - ax0, H - depth, H, beam, (ax0 + ax1) / 2, z);
    b.slab(p.gold, ax1 - ax0, H - depth - 0.015, H - depth, 0.08, (ax0 + ax1) / 2, z);
  }
  // Each coffer: a plaster step on its four sides and the glowing panel above.
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const cx0 = xs[i]! + (i === 0 ? 0 : beam / 2);
      const cx1 = xs[i + 1]! - (i === nx - 1 ? 0 : beam / 2);
      const cz0 = zs[j]! + (j === 0 ? 0 : beam / 2);
      const cz1 = zs[j + 1]! - (j === nz - 1 ? 0 : beam / 2);
      const s = 0.14;
      const y0 = H - 0.2;
      b.slab(p.plaster, cx1 - cx0, y0, H, s, (cx0 + cx1) / 2, cz0 + s / 2);
      b.slab(p.plaster, cx1 - cx0, y0, H, s, (cx0 + cx1) / 2, cz1 - s / 2);
      b.slab(p.plaster, s, y0, H, cz1 - cz0 - 2 * s, cx0 + s / 2, (cz0 + cz1) / 2);
      b.slab(p.plaster, s, y0, H, cz1 - cz0 - 2 * s, cx1 - s / 2, (cz0 + cz1) / 2);
      b.slab(p.gold, cx1 - cx0 - 2 * s, y0 - 0.01, y0, 0.025, (cx0 + cx1) / 2, cz0 + s);
      b.slab(p.gold, cx1 - cx0 - 2 * s, y0 - 0.01, y0, 0.025, (cx0 + cx1) / 2, cz1 - s);
      b.slab(p.gold, 0.025, y0 - 0.01, y0, cz1 - cz0 - 2 * s, cx0 + s, (cz0 + cz1) / 2);
      b.slab(p.gold, 0.025, y0 - 0.01, y0, cz1 - cz0 - 2 * s, cx1 - s, (cz0 + cz1) / 2);
      b.slab(p.coffer, cx1 - cx0 - 2 * s, H - 0.02, H - 0.01, cz1 - cz0 - 2 * s, (cx0 + cx1) / 2, (cz0 + cz1) / 2);
    }
  }
}

/** A floor: `field` inside a border band of `border`, with a gold inlay line between them. The slab runs under the walls. */
export function inlaidFloor(b: MergeBuilder, p: Palette, x0: number, x1: number, z0: number, z1: number, band: number): void {
  b.slab(p.floorBorder, x1 - x0 + 0.6, -0.1, 0.02, z1 - z0 + 0.6, (x0 + x1) / 2, (z0 + z1) / 2);
  b.slab(p.floorField, x1 - x0 - band * 2, 0.02, 0.024, z1 - z0 - band * 2, (x0 + x1) / 2, (z0 + z1) / 2);
  const ix0 = x0 + band - 0.06;
  const ix1 = x1 - band + 0.06;
  const iz0 = z0 + band - 0.06;
  const iz1 = z1 - band + 0.06;
  b.slab(p.inlay, ix1 - ix0, 0.02, 0.026, 0.05, (ix0 + ix1) / 2, iz0);
  b.slab(p.inlay, ix1 - ix0, 0.02, 0.026, 0.05, (ix0 + ix1) / 2, iz1);
  b.slab(p.inlay, 0.05, 0.02, 0.026, iz1 - iz0, ix0, (iz0 + iz1) / 2);
  b.slab(p.inlay, 0.05, 0.02, 0.026, iz1 - iz0, ix1, (iz0 + iz1) / 2);
}

/**
 * Sweeps a profile (radius from the centre, height) round an arc about (cx, cz), from angle a0 to a1 (radians, x = cos,
 * z = sin). `bulge(angle, arcLength, index)` pushes each profile point out (negative pulls it in), for folds and
 * tufting. UVs run in metres: round the arc at the profile's outer radius, and along the profile.
 */
export function sweep(profile: readonly (readonly [number, number])[], cx: number, cz: number, a0: number, a1: number, segments: number, bulge?: (a: number, s: number, i: number) => number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const rMax = Math.max(...profile.map(([r]) => r));
  const along: number[] = [0];
  for (let i = 1; i < profile.length; i++) along.push(along[i - 1]! + Math.hypot(profile[i]![0] - profile[i - 1]![0], profile[i]![1] - profile[i - 1]![1]));
  for (let k = 0; k <= segments; k++) {
    const a = a0 + ((a1 - a0) * k) / segments;
    const s = (a - a0) * rMax;
    for (let i = 0; i < profile.length; i++) {
      const [r, y] = profile[i]!;
      const rr = r + (bulge ? bulge(a, s, i) : 0);
      pos.push(cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr);
      uv.push(s, along[i]!);
    }
  }
  const n = profile.length;
  for (let k = 0; k < segments; k++) {
    for (let i = 0; i < n - 1; i++) {
      const v0 = k * n + i;
      const v1 = v0 + 1;
      const v2 = v0 + n;
      const v3 = v2 + 1;
      index.push(v0, v2, v1, v1, v2, v3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A flat cap closing the end of a swept profile at angle `a`. */
function sweepCap(profile: readonly (readonly [number, number])[], cx: number, cz: number, a: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const r = pos.getX(i);
    const y = pos.getY(i);
    pos.setXYZ(i, cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
}

/** A round table under a floor-length cloth that falls in soft folds. */
function linenTable(b: MergeBuilder, cloth: THREE.Material, x: number, z: number, r: number): void {
  const top = 0.76;
  const profile: [number, number][] = [
    [0.001, top],
    [r * 0.5, top],
    [r - 0.02, top],
    [r + 0.01, top - 0.02],
    [r + 0.03, top - 0.12],
    [r + 0.06, top * 0.5],
    [r + 0.1, 0.03],
    [r + 0.11, 0.005],
  ];
  // Folds grow from nothing at the table's edge to full at the floor.
  const fold = [0, 0, 0, 0, 0.15, 0.6, 1, 1];
  b.add(cloth, sweep(profile, x, z, 0, Math.PI * 2, 72, (a, _s, i) => 0.028 * Math.sin(a * 13 + x) * fold[i]!));
}

/** A small brass table lamp with a glowing pleated shade, the supper club's mark. */
function tableLamp(b: MergeBuilder, brass: THREE.Material, shade: THREE.Material, x: number, y: number, z: number): void {
  b.cyl(brass, 0.06, 0.07, 0.02, x, y, z, 12);
  b.cyl(brass, 0.012, 0.012, 0.24, x, y + 0.02, z, 6);
  b.add(shade, sweep([[0.11, y + 0.2], [0.07, y + 0.33]], x, z, 0, Math.PI * 2, 16, (a) => 0.006 * Math.cos(a * 12)));
}

/** A simple wine or spirit bottle: body, shoulder and neck. */
function bottle(b: MergeBuilder, glass: THREE.Material, x: number, y: number, z: number, h: number, wide = 1): void {
  const r = 0.036 * wide;
  b.add(glass, sweep([[0.001, y], [r, y], [r, y + h * 0.62], [r * 0.4, y + h * 0.74], [r * 0.32, y + h], [0.001, y + h]], x, z, 0, Math.PI * 2, 7));
}

/** The wings' textured surfaces and plain finishes, made once per room. */
export function materials(m: InteriorMaterials) {
  const gold = m.plain(0xc9a24e, { roughness: 0.28, metalness: 1 });
  const walnut = m.surface('walnut', 0x4a2c1a, { color: 0xd8b090, roughness: 0.4 });
  const plaster = m.plain(0xe6dac4, { roughness: 0.85 });
  const blackMarble = m.surface('marble-black', 0x1b1a1c, { roughness: 0.12 });
  const whiteMarble = m.surface('marble-white', 0xe8e2d8, { roughness: 0.12 });
  return {
    gold,
    walnut,
    plaster,
    blackMarble,
    whiteMarble,
    coffer: m.plain(0xfff1d6, { roughness: 0.8, emissive: 0xffd6a0, emissiveIntensity: 0.55 }),
    brass: m.plain(0xb8893c, { roughness: 0.32, metalness: 1 }),
    linen: m.plain(0xf4efe6, { roughness: 0.92 }),
    porcelain: m.plain(0xfbf8f2, { roughness: 0.25 }),
    shade: Object.assign(m.plain(0xffe8c4, { roughness: 0.9, emissive: 0xffc070, emissiveIntensity: 1.6 }), { side: THREE.DoubleSide }),
    wineGlow: m.plain(0x8a5a30, { roughness: 0.6, emissive: 0xff9a40, emissiveIntensity: 0.45 }),
    greenGlass: m.plain(0x0f2a18, { roughness: 0.15, metalness: 0.3 }),
    redGlass: m.plain(0x3a0a10, { roughness: 0.15, metalness: 0.3 }),
    amberGlass: m.plain(0xb8661a, { roughness: 0.12, metalness: 0.1, emissive: 0x7a3a08, emissiveIntensity: 0.6 }),
    clearGlass: m.plain(0xd8e4e0, { roughness: 0.05, metalness: 0.2, emissive: 0x5a5040, emissiveIntensity: 0.5 }),
  };
}

/**
 * The resort's two wings as interiors: the Fan Hall (a lounge bar off the gaming floor) and the Supper Club (a dining
 * room off the lobby). They are part of the casino room: built when it is and freed with it. Surfaces are merged per
 * material, and furniture from the library is drawn as instances, so each room costs a few dozen draws.
 */
export class CasinoWings {
  readonly group = new THREE.Group();
  /** Library models live here, so freeing the room leaves the library's shared geometry alone. */
  readonly props = new THREE.Group();
  private readonly mats: InteriorMaterials;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(lights: boolean, assets: AssetLibrary | null = null, textureSize: 512 | 1024 = 1024, lod = 0) {
    this.group.name = 'casino-wings';
    this.mats = new InteriorMaterials(assets, textureSize, textureSize === 512 ? 2 : 8);
    const m = this.mats;
    const k = materials(m);
    const f = CASINO_WINGS.fanHall;
    const s = CASINO_WINGS.supperClub;
    const b = new MergeBuilder();

    // The walls' cores: the outer walls, the divider and the casino's west wall with its two doorways.
    const core = k.walnut;
    b.slab(core, 0.5, 0, H, SUP_S - FAN_N + 1, WEST - 0.25, (FAN_N + SUP_S) / 2);
    b.slab(core, EAST - WEST + 1, 0, H, 0.5, (WEST + EAST) / 2, FAN_N - 0.25);
    b.slab(core, EAST - WEST + 1, 0, H, 0.5, (WEST + EAST) / 2, SUP_S + 0.25);
    b.slab(core, EAST - WEST, 0, H, SUP_N - FAN_S, (WEST + EAST) / 2, WINGS_DIVIDER.z);
    const { z: cz, hz: chz } = CASINO_ROOM;
    const edges = [cz - chz - 0.5, ...WING_DOORWAYS.flatMap(([a, c]) => [a, c]), cz + chz + 0.5];
    for (let i = 0; i < edges.length; i += 2) b.slab(core, 0.5, 0, H, edges[i + 1]! - edges[i]!, EAST + 0.25, (edges[i]! + edges[i + 1]!) / 2);
    for (const [a, c] of WING_DOORWAYS) {
      b.slab(core, 0.5, DOOR_H, H, c - a, EAST + 0.25, (a + c) / 2);
      // A marble threshold.
      b.slab(k.blackMarble, 0.6, 0.0, 0.026, c - a, EAST + 0.25, (a + c) / 2);
    }

    this.supperClub(b, m, k, lights);
    this.fanHall(b, m, k, lights);
    this.sconces = [...sconcePlaces(this.supperPilasters, SUP_N, SUP_S), ...sconcePlaces(this.fanPilasters, FAN_N, FAN_S)];
    // Each sconce washes the wall round it with warm light: a soft additive glow, so it reads on every tier.
    const wash = m.own(
      new THREE.MeshBasicNodeMaterial({ map: m.own(glowTexture()), color: 0xffa858, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 }),
    );
    for (const sc of this.sconces) {
      const back = 0.03;
      b.add(wash, new THREE.PlaneGeometry(1.5, 2.4), sc.x - Math.sin(sc.yaw!) * back, sc.y! + 0.2, sc.z - Math.cos(sc.yaw!) * back, sc.yaw!);
    }

    this.geometries.push(...b.build(this.group));

    // Signs over each doorway, facing into the casino.
    const sign = (text: string, z: number, y: number): void => {
      const tex = m.own(goldLettering(text, 1024, 190, 118));
      const mat = m.own(new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true, depthWrite: false }));
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.52), mat);
      mesh.position.set(EAST + 0.62, y, z);
      mesh.rotation.y = Math.PI / 2;
      this.group.add(mesh);
      this.geometries.push(mesh.geometry);
    };
    sign('FAN HALL', f.door.z, 4.35);
    sign('SUPPER CLUB', s.door.z, 4.35);

    this.group.add(this.props);
    if (assets) this.dress(assets, lod);
  }

  /** The Supper Club: checkerboard marble, panelled walls in walnut and gold silk, booths, a wine wall and the piano. */
  private supperClub(b: MergeBuilder, m: InteriorMaterials, k: ReturnType<typeof materials>, lights: boolean): void {
    const silk = m.surface('velvet', 0x9c8058, { roughness: 0.6, normalScale: 0.5, reliefOnly: true });
    const booth = m.surface('velvet', 0x7a121c, { color: 0xd04050, roughness: 0.55 });
    // The booths' end caps face either way.
    booth.side = THREE.DoubleSide;
    const checker = m.surface('marble-checker', 0x8a7a68, { roughness: 0.14 });
    const p: Palette = { floorField: checker, floorBorder: k.blackMarble, inlay: k.gold, walnut: k.walnut, panel: silk, gold: k.gold, plaster: k.plaster, coffer: k.coffer, blackMarble: k.blackMarble };
    inlaidFloor(b, p, WEST, EAST, SUP_N, SUP_S, 0.7);

    // The wine wall fills the north wall east of the piano.
    const wine0 = -91.2;
    const wine1 = EAST - 0.2;
    const pilN = panelWall(b, p, { axis: 'x', at: SUP_N, inward: 1, from: WEST, to: EAST, open: [[wine0, wine1]] });
    const pilS = panelWall(b, p, { axis: 'x', at: SUP_S, inward: -1, from: WEST, to: EAST });
    const pilW = panelWall(b, p, { axis: 'z', at: WEST, inward: 1, from: SUP_N, to: SUP_S });
    const door = CASINO_WINGS.supperClub.door;
    const pilE = panelWall(b, p, { axis: 'z', at: EAST, inward: -1, from: SUP_N, to: SUP_S, gaps: [[door.z - door.halfGap, door.z + door.halfGap]] });
    cofferedCeiling(b, p, WEST, EAST, SUP_N, SUP_S, 9, 5);
    this.wineWall(b, k, wine0, wine1);

    // Free-standing tables under their cloths, each with a lamp, four settings and a bottle.
    for (const t of SUPPER_TABLES) {
      linenTable(b, k.linen, t.x, t.z, t.r);
      tableLamp(b, k.brass, k.shade, t.x, 0.765, t.z);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const px = t.x + Math.cos(a) * (t.r - 0.22);
        const pz = t.z + Math.sin(a) * (t.r - 0.22);
        b.cyl(k.gold, 0.155, 0.155, 0.006, px, 0.765, pz, 20);
        b.cyl(k.porcelain, 0.13, 0.11, 0.016, px, 0.771, pz, 20);
      }
    }
    // Horseshoe booths along the south wall in red velvet, each round its own table.
    for (const bt of SUPPER_BOOTHS) {
      const a0 = -0.2;
      const a1 = Math.PI + 0.2;
      const rf = bt.seat - 0.42;
      const rb = bt.back - 0.2;
      const seat: [number, number][] = [
        [rf, 0.1],
        [rf, 0.4],
        [rf + 0.05, 0.47],
        [rb - 0.05, 0.47],
        [rb, 0.5],
        [rb + 0.05, 1.12],
        [rb + 0.1, 1.2],
        [bt.back - 0.04, 1.22],
        [bt.back, 1.12],
        [bt.back, 0.1],
      ];
      // Channel tufting down the back: a groove every 24 cm.
      const tufted = new Set([5, 6]);
      b.add(booth, sweep(seat, bt.x, bt.z, a0, a1, 96, (_a, s2, i) => (tufted.has(i) ? -0.022 * Math.pow(Math.abs(Math.cos((s2 / 0.24) * Math.PI)), 12) : 0)));
      b.add(booth, sweepCap(seat, bt.x, bt.z, a0));
      b.add(booth, sweepCap([...seat].reverse(), bt.x, bt.z, a1));
      // A walnut plinth under it and gold piping along the top roll.
      b.add(k.walnut, sweep([[rf + 0.02, 0], [rf + 0.02, 0.1], [bt.back - 0.02, 0.1]], bt.x, bt.z, a0, a1, 48));
      const pipe = new THREE.TorusGeometry(rb + 0.1, 0.018, 6, 64, a1 - a0);
      pipe.rotateX(Math.PI / 2);
      pipe.rotateY(-a0);
      b.add(k.gold, pipe, bt.x, 1.205, bt.z);
      linenTable(b, k.linen, bt.x, bt.z, bt.r);
      tableLamp(b, k.brass, k.shade, bt.x, 0.765, bt.z + 0.25);
      for (let i = 0; i < 3; i++) {
        const a = Math.PI / 2 + (i - 1) * 0.9;
        const px = bt.x + Math.cos(a) * (bt.r - 0.2);
        const pz = bt.z + Math.sin(a) * (bt.r - 0.2);
        b.cyl(k.gold, 0.15, 0.15, 0.006, px, 0.765, pz, 20);
        b.cyl(k.porcelain, 0.125, 0.105, 0.016, px, 0.771, pz, 20);
      }
    }
    // The piano's dais: black marble with a gold edge.
    const pd = SUPPER_PIANO;
    b.cyl(k.blackMarble, pd.r, pd.r, pd.height, pd.x, 0, pd.z, 40);
    const edge = new THREE.TorusGeometry(pd.r, 0.025, 6, 64);
    edge.rotateX(Math.PI / 2);
    b.add(k.gold, edge, pd.x, pd.height, pd.z);

    this.supperPilasters = { n: pilN, s: pilS, w: pilW, e: pilE };
    if (lights) {
      for (const t of SUPPER_TABLES) {
        const light = new THREE.PointLight(0xffc98a, 18, 7, 2);
        light.position.set(t.x, 3.2, t.z);
        if (t !== SUPPER_TABLES[1]) this.group.add(light);
      }
    }
  }

  private sconces: Placement[] = [];
  private supperPilasters: Pilasters = { n: [], s: [], w: [], e: [] };
  private fanPilasters: Pilasters = { n: [], s: [], w: [], e: [] };

  /** Backlit racks of bottles behind gold mullions, from the wainscot to the frieze. */
  private wineWall(b: MergeBuilder, k: ReturnType<typeof materials>, x0: number, x1: number): void {
    const z = SUP_N;
    // A walnut cabinet base with a white-marble top, the lit back and the racks above it.
    b.slab(k.walnut, x1 - x0, 0, 0.95, 0.5, (x0 + x1) / 2, z + 0.25);
    b.slab(k.blackMarble, x1 - x0, 0, 0.12, 0.53, (x0 + x1) / 2, z + 0.265);
    b.slab(k.whiteMarble, x1 - x0 + 0.06, 0.95, 1.0, 0.56, (x0 + x1) / 2, z + 0.28);
    b.slab(k.wineGlow, x1 - x0, 1.0, FRIEZE, 0.02, (x0 + x1) / 2, z + 0.01);
    const bays = Math.round((x1 - x0) / 1.4);
    const bay = (x1 - x0) / bays;
    for (let i = 0; i <= bays; i++) b.slab(k.gold, 0.06, 1.0, FRIEZE, 0.36, x0 + i * bay, z + 0.18);
    for (let y = 1.32; y < FRIEZE - 0.2; y += 0.42) {
      b.slab(k.gold, x1 - x0, y - 0.02, y, 0.34, (x0 + x1) / 2, z + 0.17);
      let n = 0;
      for (let x = x0 + 0.1; x < x1 - 0.06; x += 0.085) {
        const inBay = (x - x0) % bay;
        if (inBay < 0.07 || inBay > bay - 0.07) continue;
        n++;
        bottle(b, (n + Math.round(y * 10)) % 3 === 0 ? k.greenGlass : k.redGlass, x, y, z + 0.17, 0.32, 1.1);
      }
    }
    // Bottles and a decanter on the cabinet top.
    for (let x = x0 + 0.6; x < x1 - 0.3; x += 1.9) {
      bottle(b, k.amberGlass, x, 1.0, z + 0.3, 0.26, 1.6);
      bottle(b, k.clearGlass, x + 0.25, 1.0, z + 0.32, 0.3);
    }
  }

  /** The Fan Hall: patterned carpet, emerald silk panels, a fluted walnut bar before a backlit onyx back-bar, and lounges. */
  private fanHall(b: MergeBuilder, m: InteriorMaterials, k: ReturnType<typeof materials>, lights: boolean): void {
    const emerald = m.surface('velvet', 0x1e4d3c, { roughness: 0.6, normalScale: 0.5, reliefOnly: true });
    const carpet = m.relief('carpet', carpetTexture({ ground: '#5a1420', field: '#23463a', accent: '#b88f45', line: '#7a5a2a', dot: '#d8b46a' }, 0.9, 8), { roughness: 0.95, normalScale: 0.8 });
    const p: Palette = { floorField: carpet, floorBorder: k.blackMarble, inlay: k.gold, walnut: k.walnut, panel: emerald, gold: k.gold, plaster: k.plaster, coffer: k.coffer, blackMarble: k.blackMarble };
    inlaidFloor(b, p, WEST, EAST, FAN_N, FAN_S, 0.6);
    // A black-marble apron along the bar.
    b.slab(k.blackMarble, FAN_HALL_BAR.hx * 2 + 3, 0.024, 0.028, 2.0, FAN_HALL_BAR.x, FAN_HALL_BAR.z + FAN_HALL_BAR.hz + 0.9);
    // The back-bar fills the north wall's middle; panels either side of it.
    const bar = FAN_HALL_BAR;
    const back0 = bar.x - bar.hx - 0.4;
    const back1 = bar.x + bar.hx + 0.4;
    const pilN = panelWall(b, p, { axis: 'x', at: FAN_N, inward: 1, from: WEST, to: EAST, open: [[back0, back1]] });
    const pilS = panelWall(b, p, { axis: 'x', at: FAN_S, inward: -1, from: WEST, to: EAST });
    const pilW = panelWall(b, p, { axis: 'z', at: WEST, inward: 1, from: FAN_N, to: FAN_S });
    const door = CASINO_WINGS.fanHall.door;
    const pilE = panelWall(b, p, { axis: 'z', at: EAST, inward: -1, from: FAN_N, to: FAN_S, gaps: [[door.z - door.halfGap, door.z + door.halfGap]] });
    cofferedCeiling(b, p, WEST, EAST, FAN_N, FAN_S, 9, 5);
    this.fanPilasters = { n: pilN, s: pilS, w: pilW, e: pilE };

    // The bar: black-marble kick, fluted walnut front, gold foot rail, white-marble top with a gold edge.
    const front = bar.z + bar.hz;
    b.slab(k.blackMarble, bar.hx * 2, 0, 0.14, bar.hz * 2 - 0.08, bar.x, bar.z - 0.04);
    b.slab(k.walnut, bar.hx * 2, 0.14, bar.height - 0.06, bar.hz * 2, bar.x, bar.z);
    for (let x = bar.x - bar.hx + 0.08; x <= bar.x + bar.hx - 0.07; x += 0.13) b.cyl(k.walnut, 0.04, 0.04, bar.height - 0.26, x, 0.16, front, 8);
    b.slab(k.gold, bar.hx * 2, 0.14, 0.17, 0.06, bar.x, front + 0.01);
    b.slab(k.gold, bar.hx * 2, bar.height - 0.1, bar.height - 0.07, 0.07, bar.x, front + 0.01);
    b.slab(k.whiteMarble, bar.hx * 2 + 0.24, bar.height - 0.06, bar.height, bar.hz * 2 + 0.3, bar.x, bar.z + 0.07);
    b.slab(k.gold, bar.hx * 2 + 0.26, bar.height - 0.065, bar.height - 0.055, 0.02, bar.x, front + 0.23);
    const rail = new THREE.CylinderGeometry(0.028, 0.028, bar.hx * 2, 10);
    rail.rotateZ(Math.PI / 2);
    b.add(k.brass, rail, bar.x, 0.24, front + 0.24);
    for (let x = bar.x - bar.hx + 0.4; x <= bar.x + bar.hx; x += 1.5) b.box(k.brass, 0.03, 0.03, 0.24, x, 0.24, front + 0.12);
    // The back-bar: a walnut cabinet, then backlit onyx with glass shelves of bottles and a gold frame.
    const onyx = m.surface('onyx', 0xe0b070, { color: 0xf0c890, roughness: 0.2, emissive: 0xffb050, emissiveIntensity: 0.9, backlit: true });
    b.slab(k.walnut, back1 - back0, 0, 1.0, 0.55, bar.x, FAN_N + 0.275);
    b.slab(k.whiteMarble, back1 - back0, 1.0, 1.05, 0.6, bar.x, FAN_N + 0.3);
    b.slab(onyx, back1 - back0 - 0.6, 1.05, FRIEZE - 0.1, 0.04, bar.x, FAN_N + 0.02);
    for (const x of [back0 + 0.15, back1 - 0.15]) b.slab(k.walnut, 0.3, 1.05, FRIEZE, 0.3, x, FAN_N + 0.15);
    b.slab(k.gold, back1 - back0 - 0.3, FRIEZE - 0.1, FRIEZE, 0.3, bar.x, FAN_N + 0.15);
    const shelves = [1.55, 2.1, 2.65, 3.2];
    let n = 0;
    for (const y of shelves) {
      b.slab(k.clearGlass, back1 - back0 - 0.7, y - 0.015, y, 0.26, bar.x, FAN_N + 0.17);
      for (let x = back0 + 0.5; x < back1 - 0.45; x += 0.16) {
        n++;
        const glass = n % 4 === 0 ? k.greenGlass : n % 4 === 1 ? k.clearGlass : k.amberGlass;
        bottle(b, glass, x, y, FAN_N + 0.17, 0.28 + (n % 3) * 0.03, n % 5 === 0 ? 1.4 : 1);
      }
    }
    // Rugs under the lounges and a low marble table in each.
    const rug = m.relief('carpet', carpetTexture({ ground: '#1d3d33', field: '#4a0f1a', accent: '#d6ac58', line: '#a07c34', dot: '#f0d48a' }, 1.2, 8), { roughness: 0.95, normalScale: 0.8 });
    for (const l of FAN_HALL_LOUNGES) {
      b.slab(rug, l.hx * 2 + 0.4, 0.024, 0.04, l.hz * 2 + 0.2, l.x, l.z);
      b.slab(k.gold, l.hx * 2 + 0.5, 0.024, 0.036, l.hz * 2 + 0.3, l.x, l.z);
      b.slab(k.whiteMarble, 1.3, 0.38, 0.44, 0.7, l.x, l.z - 0.15);
      b.slab(k.gold, 1.2, 0.04, 0.38, 0.6, l.x, l.z - 0.15);
      b.slab(k.blackMarble, 1.24, 0.03, 0.06, 0.64, l.x, l.z - 0.15);
      tableLamp(b, k.brass, k.shade, l.x - 0.4, 0.44, l.z - 0.15);
    }
    if (lights) {
      const barLight = new THREE.PointLight(0xffc98a, 24, 9, 2);
      barLight.position.set(bar.x, 3.2, bar.z + 2);
      const lounge = new THREE.PointLight(0xffc98a, 16, 9, 2);
      lounge.position.set(CASINO_WINGS.fanHall.x, 3.2, 154.5);
      this.group.add(barLight, lounge);
    }
  }

  /** The library's furniture, drawn as instances: chairs, booths' bottles, the piano, sofas, stools, lamps and sconces. */
  private dress(assets: AssetLibrary, lod: number): void {
    const add = (id: string, places: readonly Placement[], fit: Parameters<typeof instanceModel>[3]): void => {
      void instanceModel(assets, id, places, fit, lod)
        .then((group) => {
          if (!group) return;
          if (this.disposed) disposeInstances(group);
          else this.props.add(group);
        })
        .catch((e: unknown) => console.warn(`${id} failed to load`, e));
    };
    // Supper Club: four leather tub chairs round each free table, facing it.
    const chairs: Placement[] = [];
    for (const t of SUPPER_TABLES) {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const d = t.r + SUPPER_CHAIR_REACH * 0.62;
        chairs.push({ x: t.x + Math.cos(a) * d, z: t.z + Math.sin(a) * d, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
      }
    }
    add('props/casino/supper-tub-chair', chairs, { height: 0.78, turn: CHAIR_TURN });
    // A bottle and glass on every table.
    const wine: Placement[] = [...SUPPER_TABLES.map((t) => ({ x: t.x + 0.22, y: 0.765, z: t.z - 0.18, yaw: 0.6 })), ...SUPPER_BOOTHS.map((t) => ({ x: t.x - 0.25, y: 0.765, z: t.z + 0.05, yaw: 2.2 }))];
    add('props/casino/wine-bottle-glass', wine, { height: 0.31 });
    // The piano on its dais, keys toward the room, with a brass lamp beside it.
    const pd = SUPPER_PIANO;
    add('props/casino/grand-piano', [{ x: pd.x + 0.1, y: pd.height, z: pd.z, yaw: PIANO_YAW }], { length: 2.2 });
    add('props/casino/floor-lamp-brass', [{ x: pd.x + 1.15, y: pd.height, z: pd.z - 1.05 }], { height: 1.65 });
    add('props/casino/chandelier-deco', SUPPER_TABLES.map((t) => ({ x: t.x, y: H - 0.38 - 1.9, z: t.z })), { height: 1.9 });
    add('props/estate/plant-potted', [{ x: EAST - 0.6, z: SUP_S - 0.6 }, { x: WEST + 0.6, z: SUP_S - 0.6 }], { height: 1.5 });

    // Fan Hall: stools along the bar, two lounge groups, lamps and chandeliers.
    const bar = FAN_HALL_BAR;
    const stools: Placement[] = [];
    for (let i = 0; i < 8; i++) stools.push({ x: bar.x - 5.25 + i * 1.5, z: bar.z + bar.hz + 0.62, yaw: Math.PI });
    add('props/casino/bar-stool-leather', stools, { height: 1.0, turn: STOOL_TURN });
    const sofasGreen: Placement[] = [];
    const sofasRed: Placement[] = [];
    const armchairs: Placement[] = [];
    const lamps: Placement[] = [];
    FAN_HALL_LOUNGES.forEach((l, i) => {
      // A sofa with its back to the wall, facing a pair of armchairs across the table.
      (i === 0 ? sofasGreen : sofasRed).push({ x: l.x, z: l.z + 1.05, yaw: Math.PI });
      armchairs.push({ x: l.x - 1.75, z: l.z - 0.4, yaw: Math.PI / 2 }, { x: l.x + 1.75, z: l.z - 0.4, yaw: -Math.PI / 2 });
      lamps.push({ x: l.x + 1.55, z: l.z + 1.2 });
    });
    add('props/casino/lounge-sofa-green', sofasGreen, { length: 2.1, turn: SOFA_TURN });
    add('props/casino/lounge-sofa-red', sofasRed, { length: 2.1, turn: SOFA_TURN });
    add('props/casino/lounge-armchair-green', armchairs, { height: 0.98, turn: ARMCHAIR_TURN });
    add('props/casino/floor-lamp-brass', lamps, { height: 1.65 });
    add('props/casino/chandelier-deco', [-92, -86, -80].map((x) => ({ x, y: H - 0.38 - 1.9, z: 149.5 })), { height: 1.9 });
    add('props/estate/plant-potted', [{ x: WEST + 0.6, z: FAN_N + 0.7 }, { x: EAST - 0.6, z: FAN_S - 0.6 }], { height: 1.5 });

    // Sconces on the pilasters of both rooms, facing out from the wall.
    add('props/casino/sconce-deco', this.sconces, { height: 0.62, centre: 'middle' });
  }

  dispose(): void {
    this.disposed = true;
    for (const child of [...this.props.children]) disposeInstances(child);
    for (const g of this.geometries) g.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}

/** A sconce on every pilaster that stands clear of the room's corners, a little out from its face. */
export function sconcePlaces(pl: Pilasters, north: number, south: number, west = WEST, east = EAST): Placement[] {
  const out: Placement[] = [];
  const y = 2.55;
  const d = 0.11;
  for (const x of pl.n) if (x > west + 0.5 && x < east - 0.5) out.push({ x, y, z: north + d, yaw: 0 });
  for (const x of pl.s) if (x > west + 0.5 && x < east - 0.5) out.push({ x, y, z: south - d, yaw: Math.PI });
  for (const z of pl.w) if (z > north + 0.5 && z < south - 0.5) out.push({ x: west + d, y, z, yaw: Math.PI / 2 });
  for (const z of pl.e) if (z > north + 0.5 && z < south - 0.5) out.push({ x: east - d, y, z, yaw: -Math.PI / 2 });
  return out;
}

/** A soft round falloff, white in the middle to nothing at the edge. */
export function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.15)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Turns that bring each library model's front round to +Z (measured from the models). */
const CHAIR_TURN = 0;
const STOOL_TURN = 0;
const SOFA_TURN = 0;
const ARMCHAIR_TURN = -Math.PI / 2;
const PIANO_YAW = 0;
