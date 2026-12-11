import * as THREE from 'three/webgpu';
import {
  colourOf,
  createRng,
  faceFrames,
  outlineArea,
  recordRoofM,
  storeyBase,
  volumeRoofM,
  wingVertices,
  type Bay,
  type ColourRef,
  type FaceFrame,
  type FaceSpec,
  type FacadeRecord,
  type Feature,
  type Rng,
  type SignSpec,
  type RooftopSpec,
  type SiteItem,
  type Volume,
  type WindowKind,
} from '@game/shared';
import { hexToLinear } from '../kit/assemble';

/**
 * The Deco kit (docs/MIAMI-ISLAND.md MI5, docs/miami/facades.md): builds a hero facade record (shared
 * world/miami/deco-facade.ts) on its real footprint into geometry buffers, one per material slot. Pure geometry: no
 * GPU, no DOM. The view (deco-heroes-view.ts) turns the buffers into meshes, one per slot for every hero together.
 *
 * What it builds: the footprint's walls up to the record's roof, each face dressed by its FaceSpec (bays, windows set
 * into the wall with reveals, frames, mullions and sills; ribbons, corner wraps, portholes, glass block, doors,
 * shopfronts, arches), rounded Streamline corners, every Feature type, site items, a parapet with its coping and the
 * roof's AC units and stair bulkhead (placed from the building id: no Math.random).
 *
 * Slots and their vertex colour: `wall` (stucco, tinted, with baked shading: walls, trim and the roof deck), `glass` (r:
 * night glow 0..1, g/b: the vertex's place up and across its pane, as the city kit's glass; `tint` attribute: the glass
 * colour by day), `metal` (tinted), `tile` (terrazzo, tinted), `paint` (awning canvas, umbrellas, furniture), `neon`
 * (tubes and sign letters: uv into the sign atlas; colour: the neon's; `glow` attribute: strength, and 1 on sign art),
 * `halo` (additive night glow cards: sidewalk light pools and neon halos),
 * `water` (pools). Each slot's index list is ordered base first, then detail (`baseCount` indices): a far view draws
 * only the base (frames, mullions, rails, furniture and rooftop units are detail).
 */

export const DECO_SLOTS = ['wall', 'glass', 'metal', 'tile', 'paint', 'neon', 'halo', 'water'] as const;
export type DecoSlot = (typeof DECO_SLOTS)[number];

/**
 * Floats per vertex in a slot's `extra` attribute (glass: tint rgb; neon: glow and 1 on sign art, 0 on tubes; wall: the
 * night's uplight wash, rgb and strength, stored as bytes: `unorm8`).
 */
export const DECO_EXTRA: Record<DecoSlot, { name: string; size: number; unorm8?: true } | null> = {
  wall: { name: 'wash', size: 4, unorm8: true },
  glass: { name: 'tint', size: 3 },
  metal: null,
  tile: null,
  paint: null,
  neon: { name: 'glow', size: 2 },
  halo: null,
  water: null,
};

export interface DecoPart {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  extra: Float32Array | null;
  index: Uint32Array;
  /** Indices of the base (far) geometry; the rest are detail. */
  baseCount: number;
}

/** A palm a record's site stands: its foot (world), height (m) and turn. */
export interface DecoPalm {
  x: number;
  y: number;
  z: number;
  h: number;
  yaw: number;
}

/** A sign's lettering, resolved to colours. */
export interface DecoSignArt {
  text: string;
  colour: string;
  style: 'letters' | 'panel';
  glow: number;
  vertical: boolean;
  panel: string;
  /** The letters' painted face by day (channel letters); the neon tube round them is `colour`. */
  day: string;
}

/** Where things are in the sign atlas, as uv rects [u0, v0, u1, v1] (v0 the bottom). */
export interface DecoAtlas {
  /** A plain white texel (tubes, flat neon). */
  white: [number, number];
  /** A soft bar (white on black, falls off across v and at the ends): neon tube halos. */
  bar: [number, number, number, number];
  /** A soft round spot: light pools and sign halos. */
  spot: [number, number, number, number];
  /** Places a sign's art of this size (m) and returns its rect. */
  sign(art: DecoSignArt, wM: number, hM: number): [number, number, number, number];
}

/** A stand-in atlas (tests, or a build with no canvas): every sign maps the whole texture. */
export const PLAIN_ATLAS: DecoAtlas = { white: [0.5, 0.5], bar: [0, 0, 1, 1], spot: [0, 0, 1, 1], sign: () => [0, 0, 1, 1] };

export interface DecoOptions {
  /** Ground height under a point (Miami's land is flat at 0 for now). */
  groundY?: (x: number, z: number) => number;
  atlas?: DecoAtlas;
  /** Additive halo cards round neon and signs. Light pools are drawn either way. */
  halos?: boolean;
  /** The halos' strength (1 on Low, which has no bloom; less where bloom adds its own). */
  haloGain?: number;
}

type V3 = [number, number, number];
type Rgb = [number, number, number];

/** A face's frame lifted to 3D: P(u, y, o) = origin + U u + Y y + N o. */
interface Frame {
  ox: number;
  oy: number;
  oz: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
}

const P = (f: Frame, u: number, y: number, o: number): V3 => [f.ox + f.ux * u + f.nx * o, f.oy + y, f.oz + f.uz * u + f.nz * o];
const D = (f: Frame, du: number, dy: number, dO: number): V3 => [f.ux * du + f.nx * dO, dy, f.uz * du + f.nz * dO];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** One slot's growing buffers. */
class Acc {
  pos: number[] = [];
  nrm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  ext: number[] = [];
  base: number[] = [];
  det: number[] = [];
  constructor(readonly extra: number) {}
  get count(): number {
    return this.pos.length / 3;
  }
}

// --- Dimensions (metres) -------------------------------------------------------------------------------------------

/** How deep windows sit in the wall (the glass plane behind the face). */
const WIN_DEPTH = 0.17;
const DOOR_DEPTH = 0.26;
const FRAME = 0.055;
const MULLION = 0.05;
const SILL_OUT = 0.07;
const SILL_H = 0.07;
/** Walls go this far below the ground so no gap shows on a slope. */
const SINK = 0.3;
const PARAPET_T = 0.25;
const TUBE = 0.045;

const WINDOW_W: Partial<Record<WindowKind, number>> = { single: 0.9, pair: 1.75, triple: 2.6, wide: 2.3, glassblock: 1.2, door: 1.8, arch: 1.6 };

/** Slots whose vertex colour is an albedo tint (so baked shading may darken it); glass and neon carry data there. */
const SHADED = new Set<DecoSlot>(['wall', 'tile', 'paint']);
/** How much a face pointing down is darkened (1 for a face pointing up or sideways, UNDERSIDE straight down). */
const UNDERSIDE = 0.62;
const underside = (n: V3): number => (n[1] < -0.3 ? 1 - (1 - UNDERSIDE) * Math.min(1, (-n[1] - 0.3) / 0.6) : 1);

const hexNum = (hex: string) => parseInt(hex.slice(1), 16);
const lin = (hex: string): Rgb => hexToLinear(hexNum(hex));
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** One bay laid out on a face, clipped to the face's visible run. */
interface LaidBay {
  u0: number;
  u1: number;
  out: number;
  top: number;
  setback: number;
  colour: Rgb;
  spec: Bay;
  /** Touches a rounded corner at its left / right end. */
  roundL: boolean;
  roundR: boolean;
}

/** An opening cut in a wall panel. */
interface Opening {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
  kind: WindowKind;
  /** Lit value for the glass at night (0 dark). */
  lit: number;
  /** Mullions: vertical bars (u) and horizontal (y). */
  vbars: number[];
  hbars: number[];
  /** The opening runs on past this end (ribbon into the next bay or round a corner): no reveal there. */
  openL: boolean;
  openR: boolean;
}

/** Added to a lit ground-floor pane's glow value to mark it a shopfront (glass vertex colour red over 1.5). */
export const SHOP_LIT = 2;

/** The warm white of the street's floodlights (about 3500 K, linear) and how far a hotel's own colour tints them. */
const WASH_WARM: Rgb = [1, 0.9, 0.78];
const WASH_TINT = 0.2;

/**
 * A hero's uplight wash colour (rgb, brightest channel 1) and strength: Ocean Drive's hotels are floodlit from the
 * pavement at night, in a warm white tinted a little by the hotel's own accent (or neon). The tint is a pale wash of
 * the hue times the warm white, not a mix of the two (a warm white mixed with a blue turns pink).
 */
export function washOf(r: FacadeRecord): [number, number, number, number] {
  const norm = (c: Rgb): Rgb => {
    const m = Math.max(c[0], c[1], c[2], 1e-3);
    return [c[0] / m, c[1] / m, c[2] / m];
  };
  const hue = norm(lin(r.colours.accent ?? r.colours.neon ?? r.colours.trim));
  const c = norm([0, 1, 2].map((k) => WASH_WARM[k]! * (1 - WASH_TINT + hue[k]! * WASH_TINT)) as Rgb);
  return [c[0], c[1], c[2], 1];
}

/**
 * Something standing out of a face over its wall (an eyebrow, canopy, awning, deep band): the wall under it is baked
 * darker, most just under it and fading over `fall` metres down (ambient occlusion in the vertex colour, as the sky's
 * image light can't shade it). `wraps`: it carries on round a rounded corner at its end.
 */
interface Occluder {
  u0: number;
  u1: number;
  y: number;
  fall: number;
  k: number;
  wraps: boolean;
}

/** The grime along a wall's foot: this much darker at the ground, fading out by GRIME_H metres up. */
const GRIME = 0.2;
const GRIME_H = 1.1;
/** Per-face tint jitter (fraction): no two faces of a building are quite the same paint or weathering. */
const FACE_JITTER = 0.035;

/** A rounded corner resolved: its arc in x/z. */
interface Arc {
  vertex: number;
  cx: number;
  cz: number;
  r: number;
  a0: number;
  a1: number;
  /** Tangent distance from the vertex along each edge. */
  t: number;
}

/**
 * Accumulates any number of heroes into one set of slot buffers (so all of them draw in one mesh per material). Add a
 * hero with `add`; `finish` returns the merged parts, base indices first.
 */
export class DecoBuilder {
  private readonly acc = new Map<DecoSlot, Acc>();
  private detail = false;
  private atlas: DecoAtlas = PLAIN_ATLAS;
  private halos = false;
  private haloGain = 1;
  /** Heroes added. */
  heroes = 0;
  /** Palms the site items stand (the game's palm model: the view instances it; the kit only places them). */
  readonly palms: DecoPalm[] = [];

  private slot(s: DecoSlot): Acc {
    let a = this.acc.get(s);
    if (!a) {
      a = new Acc(DECO_EXTRA[s]?.size ?? 0);
      this.acc.set(s, a);
    }
    return a;
  }

  // --- Primitive emitters ------------------------------------------------------------------------------------------

  private vert(s: Acc, p: V3, n: V3, uv: [number, number], c: Rgb, ext: readonly number[]): number {
    const i = s.count;
    s.pos.push(p[0], p[1], p[2]);
    s.nrm.push(n[0], n[1], n[2]);
    s.uv.push(uv[0], uv[1]);
    s.col.push(c[0], c[1], c[2]);
    for (let k = 0; k < s.extra; k++) s.ext.push(ext[k] ?? 0);
    return i;
  }

  private tri(slot: DecoSlot, a: number, b: number, c: number): void {
    const s = this.slot(slot);
    (this.detail ? s.det : s.base).push(a, b, c);
  }

  /** A quad a-b-c-d (a loop) facing `n`, wound to match. `cols` per corner overrides `c`. */
  private quad(slot: DecoSlot, p: [V3, V3, V3, V3], n: V3, uvs: [number, number][], c: Rgb, ext: readonly number[] = [], cols?: Rgb[]): void {
    const s = this.slot(slot);
    const flip = dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), n) < 0;
    // Undersides (eyebrows, canopies, sills, window heads) see only the ground: baked darker, so a ledge reads by day
    // even in the shade, where the sky's image light alone left it as bright as the wall (MI5 review: flat massing).
    const k = SHADED.has(slot) ? underside(n) : 1;
    const ids = p.map((q, i) => this.vert(s, q, n, uvs[i]!, k === 1 ? (cols?.[i] ?? c) : shade(cols?.[i] ?? c, k), ext));
    if (flip) {
      this.tri(slot, ids[0]!, ids[2]!, ids[1]!);
      this.tri(slot, ids[0]!, ids[3]!, ids[2]!);
    } else {
      this.tri(slot, ids[0]!, ids[1]!, ids[2]!);
      this.tri(slot, ids[0]!, ids[2]!, ids[3]!);
    }
  }

  /** A triangle facing `n`. */
  private tri3(slot: DecoSlot, p: [V3, V3, V3], n: V3, uvs: [number, number][], c: Rgb, ext: readonly number[] = []): void {
    const s = this.slot(slot);
    const flip = dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), n) < 0;
    const cc = SHADED.has(slot) ? shade(c, underside(n)) : c;
    const ids = p.map((q, k) => this.vert(s, q, n, uvs[k]!, cc, ext));
    if (flip) this.tri(slot, ids[0]!, ids[2]!, ids[1]!);
    else this.tri(slot, ids[0]!, ids[1]!, ids[2]!);
  }

  /** A face-plane rectangle (u0..u1, y0..y1) at depth o, facing +o (or -o with `back`). uv in metres (u, y). */
  private front(f: Frame, slot: DecoSlot, u0: number, u1: number, y0: number, y1: number, o: number, c: Rgb, back = false, ext: readonly number[] = []): void {
    if (u1 - u0 < 1e-4 || y1 - y0 < 1e-4) return;
    const n = D(f, 0, 0, back ? -1 : 1);
    this.quad(slot, [P(f, u0, y0, o), P(f, u1, y0, o), P(f, u1, y1, o), P(f, u0, y1, o)], n, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], c, ext);
  }

  /** A box in a face's frame. `skip` leaves faces out ('back', 'bottom', 'top', 'left', 'right', 'front'). */
  private box(f: Frame, slot: DecoSlot, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, c: Rgb, skip: readonly string[] = [], ext: readonly number[] = []): void {
    const q = (pts: [number, number, number][], n: V3, uvs: [number, number][]) =>
      this.quad(slot, pts.map(([u, y, o]) => P(f, u, y, o)) as [V3, V3, V3, V3], n, uvs, c, ext);
    if (!skip.includes('front')) q([[u0, y0, o1], [u1, y0, o1], [u1, y1, o1], [u0, y1, o1]], D(f, 0, 0, 1), [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]);
    if (!skip.includes('back')) q([[u0, y0, o0], [u1, y0, o0], [u1, y1, o0], [u0, y1, o0]], D(f, 0, 0, -1), [[u0, y0], [u1, y0], [u1, y1], [u0, y1]]);
    if (!skip.includes('top')) q([[u0, y1, o0], [u1, y1, o0], [u1, y1, o1], [u0, y1, o1]], [0, 1, 0], [[u0, o0], [u1, o0], [u1, o1], [u0, o1]]);
    if (!skip.includes('bottom')) q([[u0, y0, o0], [u1, y0, o0], [u1, y0, o1], [u0, y0, o1]], [0, -1, 0], [[u0, o0], [u1, o0], [u1, o1], [u0, o1]]);
    if (!skip.includes('left')) q([[u0, y0, o0], [u0, y0, o1], [u0, y1, o1], [u0, y1, o0]], D(f, -1, 0, 0), [[o0, y0], [o1, y0], [o1, y1], [o0, y1]]);
    if (!skip.includes('right')) q([[u1, y0, o0], [u1, y0, o1], [u1, y1, o1], [u1, y1, o0]], D(f, 1, 0, 0), [[o0, y0], [o1, y0], [o1, y1], [o0, y1]]);
  }

  /** A world-space box: centre, half sizes along its own yawed axes (yaw about +y, 0 = x along world x). */
  private wbox(slot: DecoSlot, x: number, y0: number, z: number, hw: number, h: number, hd: number, yaw: number, c: Rgb, skip: readonly string[] = ['bottom'], ext: readonly number[] = []): void {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // A frame whose u is the box's width axis and o its depth axis (right-handed: u x y = o).
    const f: Frame = { ox: x, oy: y0, oz: z, ux: cy, uz: -sy, nx: sy, nz: cy };
    this.box(f, slot, -hw, hw, 0, h, -hd, hd, c, skip, ext);
  }

  /** A tube (6-sided prism) from a to b, radius r. */
  private tube(slot: DecoSlot, a: V3, b: V3, r: number, c: Rgb, sides = 6, ext: readonly number[] = []): void {
    const axis = sub(b, a);
    const len = Math.hypot(...axis);
    if (len < 1e-4) return;
    const ax: V3 = [axis[0] / len, axis[1] / len, axis[2] / len];
    const ref: V3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let e1 = cross(ax, ref);
    const l1 = Math.hypot(...e1);
    e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
    const e2 = cross(ax, e1);
    for (let k = 0; k < sides; k++) {
      const t0 = (k / sides) * Math.PI * 2;
      const t1 = ((k + 1) / sides) * Math.PI * 2;
      const d0: V3 = [e1[0] * Math.cos(t0) + e2[0] * Math.sin(t0), e1[1] * Math.cos(t0) + e2[1] * Math.sin(t0), e1[2] * Math.cos(t0) + e2[2] * Math.sin(t0)];
      const d1: V3 = [e1[0] * Math.cos(t1) + e2[0] * Math.sin(t1), e1[1] * Math.cos(t1) + e2[1] * Math.sin(t1), e1[2] * Math.cos(t1) + e2[2] * Math.sin(t1)];
      const tm = (t0 + t1) / 2;
      const n: V3 = [e1[0] * Math.cos(tm) + e2[0] * Math.sin(tm), e1[1] * Math.cos(tm) + e2[1] * Math.sin(tm), e1[2] * Math.cos(tm) + e2[2] * Math.sin(tm)];
      const p = (o: V3, d: V3): V3 => [o[0] + d[0] * r, o[1] + d[1] * r, o[2] + d[2] * r];
      this.quad(slot, [p(a, d0), p(a, d1), p(b, d1), p(b, d0)], n, [[k / sides, 0], [(k + 1) / sides, 0], [(k + 1) / sides, len], [k / sides, len]], c, ext);
    }
  }

  /** A neon tube: emissive in the neon slot, plus a halo card on Low. `n` is the wall's normal (the halo faces it). */
  private neonTube(a: V3, b: V3, colour: Rgb, n: V3, glow = 1): void {
    const w = this.atlas.white;
    const s = this.slot('neon');
    const before = s.count;
    this.tube('neon', a, b, TUBE / 2, colour, 6, [glow, 0]);
    for (let k = before * 2; k < s.uv.length; k += 2) {
      s.uv[k] = w[0];
      s.uv[k + 1] = w[1];
    }
    if (this.halos) this.haloBar(a, b, n, 0.8, shade(colour, 0.9 * glow * this.haloGain));
  }

  /** A soft additive bar along a-b in the plane facing `n`, `width` across. */
  private haloBar(a: V3, b: V3, n: V3, width: number, c: Rgb): void {
    const axis = sub(b, a);
    const len = Math.hypot(...axis);
    if (len < 1e-4) return;
    const ax: V3 = [axis[0] / len, axis[1] / len, axis[2] / len];
    let across = cross(n, ax);
    const la = Math.hypot(...across) || 1;
    across = [(across[0] / la) * width * 0.5, (across[1] / la) * width * 0.5, (across[2] / la) * width * 0.5];
    const ext = width * 0.35;
    const a2: V3 = [a[0] - ax[0] * ext + n[0] * 0.03, a[1] - ax[1] * ext + n[1] * 0.03, a[2] - ax[2] * ext + n[2] * 0.03];
    const b2: V3 = [b[0] + ax[0] * ext + n[0] * 0.03, b[1] + ax[1] * ext + n[1] * 0.03, b[2] + ax[2] * ext + n[2] * 0.03];
    const [u0, v0, u1, v1] = this.atlas.bar;
    this.quad('halo', [sub(a2, across), sub(b2, across), [b2[0] + across[0], b2[1] + across[1], b2[2] + across[2]], [a2[0] + across[0], a2[1] + across[1], a2[2] + across[2]]], n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], c);
  }

  /** A soft round light pool / halo card centred at c, spanning axes ea and eb (half sizes), facing n. */
  private spot(c: V3, ea: V3, eb: V3, n: V3, col: Rgb): void {
    const [u0, v0, u1, v1] = this.atlas.spot;
    const p = (sa: number, sb: number): V3 => [c[0] + ea[0] * sa + eb[0] * sb, c[1] + ea[1] * sa + eb[1] * sb, c[2] + ea[2] * sa + eb[2] * sb];
    this.quad('halo', [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], col);
  }

  /** A sign's art on a quad centred at c facing n (horizontal), w by h. Reads left to right from in front. */
  private signQuad(c: V3, n: V3, w: number, h: number, art: DecoSignArt): void {
    const [u0, v0, u1, v1] = this.atlas.sign(art, w, h);
    // The viewer looks along -n; their right is (-n) x up = (nz, 0, -nx).
    const r: V3 = [n[2] * (w / 2), 0, -n[0] * (w / 2)];
    const up = h / 2;
    const p = (sr: number, su: number): V3 => [c[0] + r[0] * sr, c[1] + up * su, c[2] + r[2] * sr];
    // The vertex colour is the tube's (what glows); the art's own colours are the letters' paint by day.
    this.quad('neon', [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], n, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], lin(art.colour), [art.glow / 3, 1]);
    if (this.halos && art.glow > 0) {
      const glowC = shade(lin(art.colour), 0.6 * Math.min(1.5, art.glow / 3) * this.haloGain);
      const k = (w / 2 + 0.5) / (w / 2);
      this.spot([c[0] + n[0] * 0.04, c[1], c[2] + n[2] * 0.04], [r[0] * k, 0, r[2] * k], [0, up + 0.5, 0], n, glowC);
    }
  }

  // --- The building --------------------------------------------------------------------------------------------------

  /** Builds one hero on its footprint (world metres). `roofM` is the footprint's measured roof (the record's is used). */
  add(r: FacadeRecord, outline: readonly (readonly [number, number])[], opts: DecoOptions = {}): void {
    const steps = this.addSteps(r, outline, opts);
    while (!steps.next().done);
  }

  /** As `add`, one face (or the corners, roof, site) per step, so a caller can spread a hero over frames. */
  *addSteps(r: FacadeRecord, outline: readonly (readonly [number, number])[], opts: DecoOptions = {}): Generator<void> {
    this.atlas = opts.atlas ?? PLAIN_ATLAS;
    this.halos = !!opts.halos;
    this.haloGain = opts.haloGain ?? 1;
    this.heroes++;
    const wall = this.slot('wall');
    const from = wall.ext.length;
    yield* new HeroBuild(this, r, outline, opts).build();
    // Every wall vertex of this hero carries its uplight wash (the night's floodlit stucco, deco-heroes-view.ts).
    const wash = washOf(r);
    for (let i = from; i < wall.ext.length; i += 4) for (let k = 0; k < 4; k++) wall.ext[i + k] = wash[k]!;
  }

  /** The merged buffers, base indices first. */
  finish(): Map<DecoSlot, DecoPart> {
    const out = new Map<DecoSlot, DecoPart>();
    for (const [slot, a] of this.acc) {
      if (!a.base.length && !a.det.length) continue;
      const index = new Uint32Array(a.base.length + a.det.length);
      index.set(a.base);
      index.set(a.det, a.base.length);
      out.set(slot, {
        position: new Float32Array(a.pos),
        normal: new Float32Array(a.nrm),
        uv: new Float32Array(a.uv),
        color: new Float32Array(a.col),
        extra: a.extra ? new Float32Array(a.ext) : null,
        index,
        baseCount: a.base.length,
      });
    }
    return out;
  }

  // The hero build reaches the emitters through these (kept on the builder so buffers are shared).
  /** @internal */ _quad = this.quad.bind(this);
  /** @internal */ _tri3 = this.tri3.bind(this);
  /** @internal */ _front = this.front.bind(this);
  /** @internal */ _box = this.box.bind(this);
  /** @internal */ _wbox = this.wbox.bind(this);
  /** @internal */ _tube = this.tube.bind(this);
  /** @internal */ _neonTube = this.neonTube.bind(this);
  /** @internal */ _spot = this.spot.bind(this);
  /** @internal */ _signQuad = this.signQuad.bind(this);
  /** @internal */ _setDetail(on: boolean): boolean {
    const was = this.detail;
    this.detail = on;
    return was;
  }
  /** @internal */ get _halos(): boolean {
    return this.halos;
  }
}

/** Builds a single hero into a DecoBuilder's buffers. */
class HeroBuild {
  private readonly frames: FaceFrame[];
  private readonly n: number;
  /** The roof, deck and storeys of the volume being built (the record's, or a wing's or block's: see `use`). */
  private roof: number;
  private deck: number;
  private floors: number;
  /** Per edge, the wing its face belongs to (undefined: the main volume). */
  private readonly edgeVol: (Volume | undefined)[] = [];
  /** Outline vertices at the ends of wings (their chords start there). */
  private readonly wingEnds = new Set<number>();
  /** Blocks standing on the roof being furnished (its AC units and bulkhead keep off them). */
  private blocks: [number, number][][] = [];
  private readonly y0: number;
  private readonly rng: Rng;
  private readonly arcs = new Map<number, Arc>();
  /** Per edge, the run of the face left after rounded corners: [ua, ub]. */
  private readonly runs: [number, number][] = [];
  /** Per edge, the u of outline[i] (its start) and of outline[i + 1]. */
  private readonly uStart: number[] = [];
  private readonly specs: (FaceSpec | undefined)[] = [];
  /** Per edge, the laid-out bays (for corner wraps). */
  private readonly laid: LaidBay[][] = [];
  private readonly c: { wall: Rgb; trim: Rgb; glass: Rgb; frame: Rgb; base: Rgb | null };
  private readonly sign: number;
  /** What shades the wall being built (its face's occluders; empty on volume walls and roofs). */
  private occ: Occluder[] = [];
  /** Per edge, its occluders (a rounded corner takes its neighbours' wrapping ones). */
  private readonly faceOcc: Occluder[][] = [];

  constructor(
    private readonly b: DecoBuilder,
    private readonly r: FacadeRecord,
    private readonly outline: readonly (readonly [number, number])[],
    opts: DecoOptions,
  ) {
    this.n = outline.length;
    this.frames = faceFrames(outline);
    this.sign = outlineArea(outline) > 0 ? 1 : -1;
    this.roof = recordRoofM(r);
    this.deck = this.roof - r.parapetM;
    this.floors = r.floors;
    for (const v of r.volumes ?? []) {
      if (v.from === undefined || v.to === undefined) continue;
      const vs = wingVertices(v, this.n);
      for (let k = 0; k + 1 < vs.length; k++) this.edgeVol[vs[k]!] = v;
      this.wingEnds.add(v.from).add(v.to);
    }
    const g = opts.groundY ?? (() => 0);
    this.y0 = Math.min(...outline.map(([x, z]) => g(x, z)));
    this.rng = createRng(hashString(r.buildingId));
    this.c = {
      wall: lin(r.colours.wall),
      trim: lin(r.colours.trim),
      glass: lin(r.colours.glass),
      frame: lin(r.colours.frame),
      base: r.colours.base ? lin(r.colours.base) : null,
    };
    for (const f of r.faces ?? []) for (const e of Array.isArray(f.edge) ? f.edge : [f.edge]) if (e >= 0 && e < this.n) this.specs[e] = f;
    this.resolveCorners();
  }

  private col(ref: ColourRef | undefined, fallback: 'wall' | 'trim' | 'accent' | 'neon' | 'frame' | 'glass' | 'awning' | 'porch' | 'base' = 'wall'): Rgb {
    return lin(colourOf(this.r, ref, fallback));
  }

  /** A frame for edge i: origin at its left end on the ground. */
  private frame(i: number): Frame {
    const f = this.frames[i]!;
    return { ox: f.x, oy: this.y0, oz: f.z, ux: f.ux, uz: f.uz, nx: f.nx, nz: f.nz };
  }

  private resolveCorners(): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const f = this.frames[i]!;
      const [x0, z0] = this.outline[i]!;
      this.uStart[i] = Math.abs(f.x - x0) < 1e-6 && Math.abs(f.z - z0) < 1e-6 ? 0 : f.length;
      this.runs[i] = [0, f.length];
    }
    for (const c of this.r.corners ?? []) {
      const v = c.at;
      if (!(v >= 0 && v < n)) continue;
      const [vx, vz] = this.outline[v]!;
      const [px, pz] = this.outline[(v - 1 + n) % n]!;
      const [qx, qz] = this.outline[(v + 1) % n]!;
      const la = Math.hypot(px - vx, pz - vz);
      const lb = Math.hypot(qx - vx, qz - vz);
      const da = [(px - vx) / la, (pz - vz) / la];
      const db = [(qx - vx) / lb, (qz - vz) / lb];
      const cosA = da[0]! * db[0]! + da[1]! * db[1]!;
      const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
      // Convex corners only: the turn must go the outline's way round.
      const turn = (vx - px) * (qz - vz) - (vz - pz) * (qx - vx);
      if (turn * this.sign <= 0 || alpha < 0.2 || alpha > Math.PI - 0.05) continue;
      let t = c.radius / Math.tan(alpha / 2);
      t = Math.min(t, la * 0.5, lb * 0.5);
      const rad = t * Math.tan(alpha / 2);
      const bis = [da[0]! + db[0]!, da[1]! + db[1]!];
      const bl = Math.hypot(bis[0]!, bis[1]!);
      const dist = rad / Math.sin(alpha / 2);
      const cx = vx + (bis[0]! / bl) * dist;
      const cz = vz + (bis[1]! / bl) * dist;
      const t1 = [vx + da[0]! * t, vz + da[1]! * t];
      const t2 = [vx + db[0]! * t, vz + db[1]! * t];
      const a0 = Math.atan2(t1[1]! - cz, t1[0]! - cx);
      let a1 = Math.atan2(t2[1]! - cz, t2[0]! - cx);
      // The short way round (the arc spans pi - alpha).
      let d = a1 - a0;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      a1 = a0 + d;
      if (Math.abs(d) < 1e-3) continue;
      this.arcs.set(v, { vertex: v, cx, cz, r: rad, a0, a1, t });
      // Trim the two edges' runs at this vertex. Edge v-1 ends at v; edge v starts at v.
      const ein = (v - 1 + n) % n;
      const uEnd = this.uStart[ein] === 0 ? this.frames[ein]!.length : 0;
      this.trimRun(ein, uEnd, t);
      this.trimRun(v, this.uStart[v]!, t);
    }
  }

  private trimRun(e: number, uAtVertex: number, t: number): void {
    const run = this.runs[e]!;
    if (uAtVertex === 0) run[0] = Math.max(run[0], t);
    else run[1] = Math.min(run[1], this.frames[e]!.length - t);
  }

  /** The u on edge e of outline vertex v (one of its two ends). */
  private uAtVertex(e: number, v: number): number {
    const start = this.uStart[e]!;
    return v === e ? start : start === 0 ? this.frames[e]!.length : 0;
  }

  /** The rounded corner at the left (u 0) or right end of edge e, if any. */
  private arcAt(e: number, end: 'L' | 'R'): Arc | undefined {
    const atStart = (this.uStart[e] === 0) === (end === 'L');
    return this.arcs.get(atStart ? e : (e + 1) % this.n);
  }

  /** Build to a volume's storeys and roof from here on (undefined: the record's own). */
  private use(v: Volume | undefined): void {
    this.floors = v ? v.floors : this.r.floors;
    this.roof = v ? volumeRoofM(this.r, v) : recordRoofM(this.r);
    this.deck = this.roof - (v?.parapetM ?? this.r.parapetM);
  }

  *build(): Generator<void> {
    for (let e = 0; e < this.n; e++) {
      this.use(this.edgeVol[e]);
      this.buildFace(e);
      yield;
    }
    for (const arc of this.arcs.values()) {
      this.use(this.edgeVol[arc.vertex]);
      this.buildArc(arc);
    }
    this.use(undefined);
    this.buildVolumes();
    yield;
    for (const it of this.r.site ?? []) this.buildSite(it);
  }

  // --- Storeys and windows ---------------------------------------------------------------------------------------------

  private storeyTop(s: number): number {
    return s === 0 ? this.r.groundM : storeyBase(this.r, s) + this.r.floorToFloorM;
  }

  /** Sill and head of a storey's window of this kind (m above ground). */
  private windowSpan(s: number, kind: WindowKind, windowH?: number): [number, number] {
    const b = storeyBase(this.r, s);
    const h = this.storeyTop(s) - b;
    if (s === 0) {
      const head = Math.max(2.2, h - 0.8);
      // Ground-floor corner glazing (round a rounded corner) is shopfront glass.
      if (kind === 'shopfront' || kind === 'corner') return [0.45, head];
      if (kind === 'door') return [0, Math.min(head, 3.0)];
      if (kind === 'arch') return [0, Math.max(2.4, h - 0.35)];
      if (kind === 'porthole') return [b + h * 0.55, b + h * 0.55];
      const sill = Math.min(0.9, h * 0.3);
      return [sill, windowH ? sill + windowH : head];
    }
    if (kind === 'ribbon' || kind === 'corner') {
      const sill = b + Math.min(0.95, h * 0.32);
      return [sill, windowH ? sill + windowH : b + h - Math.max(0.5, h * 0.18)];
    }
    if (kind === 'glassblock') return [b + 0.25, b + h - 0.35];
    if (kind === 'porthole') return [b + h * 0.55, b + h * 0.55];
    if (kind === 'arch') return [b + 0.7, b + h - 0.35];
    const sill = b + Math.min(0.88, h * 0.3);
    return [sill, windowH ? sill + windowH : b + h - Math.max(0.45, h * 0.16)];
  }

  /** The head of a storey's punched windows: where an eyebrow over them sits. */
  private eyebrowY(s: number): number {
    return this.windowSpan(s, 'single')[1] + 0.12;
  }

  private kindAt(w: WindowKind | WindowKind[] | undefined, s: number): WindowKind {
    if (w === undefined) return 'none';
    if (!Array.isArray(w)) return w;
    return w[Math.min(s, w.length - 1)] ?? 'none';
  }

  /**
   * A pane's night glow (the glass vertex colour's red): 0 dark, 0.55 to 1 a lit room; a lit ground-floor shopfront,
   * door or arcade is SHOP_LIT plus its glow (the glass shader draws a café's interior there, not a room's).
   */
  private litValue(s: number, kind: WindowKind): number {
    if (s === 0 && (kind === 'shopfront' || kind === 'door' || kind === 'arch' || kind === 'corner')) {
      const use = this.r.groundUse;
      const v = use === 'cafe' || use === 'bar' || use === 'restaurant' ? 1 : use === 'lobby' ? 0.85 : use === 'shop' ? 0.8 : 0;
      this.rng.next();
      return v > 0 ? SHOP_LIT + v : 0;
    }
    const share = this.r.litShare ?? 0.35;
    const roll = this.rng.next();
    const bright = this.rng.next();
    return roll < share ? 0.55 + bright * 0.45 : 0;
  }

  // --- Faces --------------------------------------------------------------------------------------------------------

  /** Edge e's tint jitter: a slight brightness and warmth shift, the same for a building id every time. */
  private jitter(e: number): (c: Rgb) => Rgb {
    const h = hashString(`${this.r.buildingId}:face${e}`);
    const a = ((h & 1023) / 1023 - 0.5) * 2 * FACE_JITTER;
    const w = (((h >>> 10) & 1023) / 1023 - 0.5) * FACE_JITTER;
    return (c) => [c[0] * (1 + a + w), c[1] * (1 + a), c[2] * (1 + a - w)];
  }

  /** What shades a face's wall: its eyebrows, canopies, awnings and deep bands. */
  private occluders(spec: FaceSpec | undefined, ua: number, ub: number): Occluder[] {
    const out: Occluder[] = [];
    const add = (u0: number, u1: number, y: number, depth: number, wraps = false) => {
      if (depth < 0.12) return;
      out.push({ u0, u1, y, fall: Math.min(2.4, Math.max(0.4, depth * 1.5)), k: Math.min(0.42, 0.16 + depth * 0.2), wraps });
    };
    for (const ft of spec?.features ?? []) {
      if (ft.type === 'eyebrow') for (const y of [...(ft.y ?? []), ...(ft.storeys ?? []).map((s) => this.eyebrowY(s))]) add(ft.u0 ?? ua, ft.u1 ?? ub, y, ft.out, !!ft.wrap);
      else if (ft.type === 'canopy') add(ft.u0, ft.u1, ft.y, ft.out);
      else if (ft.type === 'awning') add(ft.u0, ft.u1, ft.y - (ft.drop ?? ft.out * 0.55) * 0.5, ft.out);
      else if (ft.type === 'band' && (ft.out ?? 0) >= 0.12) add(ft.u0 ?? ua, ft.u1 ?? ub, ft.y0, ft.out ?? 0);
    }
    return out;
  }

  /** The baked shading at (u, y) on the wall being built: grime at the foot, darker under what stands out over it. */
  private ao(u: number, y: number, occ: Occluder[] = this.occ): number {
    let k = 1 - GRIME * Math.min(1, Math.max(0, 1 - y / GRIME_H));
    for (const o of occ) if (u >= o.u0 - 1e-3 && u <= o.u1 + 1e-3 && y <= o.y + 1e-3) k *= 1 - o.k * Math.min(1, Math.max(0, 1 - (o.y - y) / o.fall));
    return k;
  }

  /** Heights between y0 and y1 where the baked shading bends (so a wall panel is cut there and its colours ramp true). */
  private aoCuts(y0: number, y1: number, occ: Occluder[] = this.occ): number[] {
    const ys = [0, GRIME_H, ...occ.flatMap((o) => [o.y, o.y - o.fall])];
    return ys.filter((y) => y > y0 + 1e-3 && y < y1 - 1e-3);
  }

  /** A wall rectangle in the face plane, its corners shaded by `ao`, cut where an occluder's run starts or ends. */
  private wallRect(f: Frame, u0: number, u1: number, y0: number, y1: number, o: number, c: Rgb): void {
    if (u1 - u0 < 1e-4 || y1 - y0 < 1e-4) return;
    const us = [u0, ...this.occ.filter((x) => x.y > y0 && x.y - x.fall < y1).flatMap((x) => [x.u0, x.u1]).filter((u) => u > u0 + 1e-3 && u < u1 - 1e-3).sort((a, b) => a - b), u1];
    const n = D(f, 0, 0, 1);
    for (let i = 0; i + 1 < us.length; i++) {
      const [a, z] = [us[i]!, us[i + 1]!];
      if (z - a < 1e-4) continue;
      const cols: Rgb[] = [shade(c, this.ao(a, y0)), shade(c, this.ao(z, y0)), shade(c, this.ao(z, y1)), shade(c, this.ao(a, y1))];
      this.b._quad('wall', [P(f, a, y0, o), P(f, z, y0, o), P(f, z, y1, o), P(f, a, y1, o)], n, [[a, y0], [z, y0], [z, y1], [a, y1]], c, [], cols);
    }
  }

  private layBays(e: number): LaidBay[] {
    const f = this.frames[e]!;
    const spec = this.specs[e] ?? (this.r.defaultFace as FaceSpec | undefined);
    const [ua, ub] = this.runs[e]!;
    const jit = this.jitter(e);
    const faceColour = jit(this.col(spec?.colour));
    const roundL = !!this.arcAt(e, 'L');
    const roundR = !!this.arcAt(e, 'R');
    let bays: Bay[];
    if (spec?.bays?.length) {
      bays = spec.bays;
    } else {
      // No bays: windows spaced along the run.
      const pattern = this.r.windowPattern;
      const windows = spec?.windows ?? (pattern === 'punched' ? 'single' : 'ribbon');
      const spacing = spec?.spacing ?? (pattern === 'punched' ? 3.1 : 4.2);
      const run = ub - ua;
      const k = run < 1.6 ? 0 : Math.max(1, Math.round(run / spacing));
      const lead: Bay[] = ua > 0 ? [{ w: ua }] : [];
      const tail: Bay[] = ub < f.length ? [{ w: f.length - ub }] : [];
      const mid: Bay[] = [];
      for (let i = 0; i < k; i++) {
        let w: WindowKind | WindowKind[] = windows;
        if (pattern === 'corner-wrap' && !spec?.windows && ((i === 0 && roundL) || (i === k - 1 && roundR))) w = 'corner';
        mid.push({ w: run / k, windows: w, ...(spec?.windowW !== undefined ? { windowW: spec.windowW } : {}), ...(spec?.windowH !== undefined ? { windowH: spec.windowH } : {}) });
      }
      bays = k ? [...lead, ...mid, ...tail] : [{ w: f.length }];
    }
    const fixed = bays.reduce((s, x) => s + x.w, 0);
    const shares = bays.filter((x) => x.w === 0).length;
    const share = shares ? Math.max(0, (f.length - fixed) / shares) : 0;
    const scale = shares ? 1 : f.length / Math.max(fixed, 1e-6);
    const out: LaidBay[] = [];
    let u = 0;
    for (const bay of bays) {
      const w = (bay.w === 0 ? share : bay.w) * scale;
      const u0 = Math.max(u, ua);
      const u1 = Math.min(u + w, ub);
      if (u1 - u0 > 0.02) {
        out.push({
          u0,
          u1,
          out: bay.out ?? 0,
          top: bay.top ?? this.roof,
          setback: bay.setback ?? 2.5,
          colour: bay.colour ? jit(this.col(bay.colour)) : faceColour,
          spec: bay,
          roundL: roundL && Math.abs(u0 - ua) < 1e-6,
          roundR: roundR && Math.abs(u1 - ub) < 1e-6,
        });
      }
      u += w;
    }
    return out;
  }

  /** The openings of one bay over the storeys, plus feature holes. */
  private bayOpenings(bay: LaidBay, prev: LaidBay | undefined, next: LaidBay | undefined): Opening[] {
    const ops: Opening[] = [];
    const w = bay.u1 - bay.u0;
    for (let s = 0; s < this.floors; s++) {
      const kind = this.kindAt(bay.spec.windows, s);
      if (kind === 'none') continue;
      const [sill, head] = this.windowSpan(s, kind, bay.spec.windowH);
      const lit = this.litValue(s, kind);
      const mid = (bay.u0 + bay.u1) / 2;
      const strip = kind === 'ribbon' || kind === 'corner' || kind === 'shopfront';
      if (kind === 'porthole') {
        const rr = Math.min(0.45, w / 2 - 0.15, (this.storeyTop(s) - storeyBase(this.r, s)) * 0.22);
        if (rr > 0.12) ops.push({ u0: mid - rr, u1: mid + rr, y0: sill - rr, y1: sill + rr, kind, lit, vbars: [], hbars: [], openL: false, openR: false });
        continue;
      }
      if (strip) {
        // Runs to the bay's edge where the neighbour's opening at this storey runs on (or round a rounded corner).
        const joins = (o: LaidBay | undefined) => !!o && o.out === bay.out && ['ribbon', 'corner'].includes(this.kindAt(o.spec.windows, s)) && (kind === 'ribbon' || kind === 'corner');
        const openL = joins(prev) || (kind === 'corner' && bay.roundL);
        const openR = joins(next) || (kind === 'corner' && bay.roundR);
        const shop = kind === 'shopfront' || (kind === 'corner' && s === 0);
        const margin = shop ? 0.25 : 0.3;
        const u0 = openL ? bay.u0 : bay.u0 + Math.min(margin, w * 0.2);
        const u1 = openR ? bay.u1 : bay.u1 - Math.min(margin, w * 0.2);
        if (u1 - u0 < 0.3) continue;
        const pitch = shop ? 1.6 : 1.15;
        const k = Math.max(1, Math.round((u1 - u0) / pitch));
        const vbars = Array.from({ length: k - 1 }, (_, i) => u0 + ((i + 1) * (u1 - u0)) / k);
        const hbars = shop ? [Math.max(sill + 0.5, head - 0.6)] : [];
        ops.push({ u0, u1, y0: sill, y1: head, kind, lit, vbars, hbars, openL, openR });
        continue;
      }
      const ww = Math.min(bay.spec.windowW ?? WINDOW_W[kind] ?? 0.9, w - 0.3);
      if (ww < 0.3) continue;
      const u0 = mid - ww / 2;
      const u1 = mid + ww / 2;
      const vbars: number[] = [];
      const hbars: number[] = [];
      if (kind === 'pair' || kind === 'door') vbars.push(mid);
      if (kind === 'triple' || kind === 'wide') vbars.push(u0 + ww / 3, u0 + (2 * ww) / 3);
      if (kind === 'single' || kind === 'pair' || kind === 'triple') hbars.push(sill + (head - sill) * 0.68);
      if (kind === 'door') hbars.push(Math.min(head - 0.35, 2.3));
      if (kind === 'glassblock') {
        for (let x = u0 + 0.2; x < u1 - 0.05; x += 0.2) vbars.push(x);
        for (let y = sill + 0.2; y < head - 0.05; y += 0.2) hbars.push(y);
      }
      ops.push({ u0, u1, y0: sill, y1: head, kind, lit, vbars, hbars, openL: false, openR: false });
    }
    return ops;
  }

  /** Portholes and glass-block panels given as face features become openings in whichever bay they sit in. */
  private featureOpenings(spec: FaceSpec | undefined): Opening[] {
    const ops: Opening[] = [];
    for (const ft of spec?.features ?? []) {
      if (ft.type === 'porthole' && ft.lit !== false) ops.push({ u0: ft.u - ft.r, u1: ft.u + ft.r, y0: ft.y - ft.r, y1: ft.y + ft.r, kind: 'porthole', lit: this.litValue(1, 'porthole'), vbars: [], hbars: [], openL: false, openR: false });
      if (ft.type === 'glassblock') {
        const vbars: number[] = [];
        const hbars: number[] = [];
        for (let x = ft.u0 + 0.2; x < ft.u1 - 0.05; x += 0.2) vbars.push(x);
        for (let y = ft.y0 + 0.2; y < ft.y1 - 0.05; y += 0.2) hbars.push(y);
        ops.push({ u0: ft.u0, u1: ft.u1, y0: ft.y0, y1: ft.y1, kind: 'glassblock', lit: 0.5, vbars, hbars, openL: false, openR: false });
      }
    }
    return ops;
  }

  private buildFace(e: number): void {
    const b = this.b;
    const f = this.frame(e);
    const spec = this.specs[e] ?? (this.r.defaultFace as FaceSpec | undefined);
    const bays = this.layBays(e);
    this.laid[e] = bays;
    const [ua, ub] = this.runs[e]!;
    if (ub - ua < 0.02) return;
    this.occ = this.occluders(spec, ua, ub);
    this.faceOcc[e] = this.occ;
    const extra = this.featureOpenings(spec);
    const yb = -SINK;
    bays.forEach((bay, i) => {
      const ops = this.bayOpenings(bay, bays[i - 1], bays[i + 1]);
      for (const x of extra) if (x.u0 >= bay.u0 - 0.01 && x.u1 <= bay.u1 + 0.01) ops.push(x);
      const lowTop = Math.min(bay.top, this.roof);
      // The main plane, to the bay's top (or the roof); a lower bay's wall above steps back.
      const main = ops.filter((o) => o.y1 <= lowTop + 1e-6);
      this.panel(f, bay.u0, bay.u1, yb, bay.top >= this.roof ? bay.top : lowTop, bay.out, bay.colour, main);
      if (bay.top < this.roof - 0.05) {
        const sb = -bay.setback;
        const above = ops.filter((o) => o.y0 >= lowTop - 1e-6);
        this.panel(f, bay.u0, bay.u1, lowTop, this.roof, sb, bay.colour, above);
        // The terrace floor and the lower wall's coping.
        b._box(f, 'wall', bay.u0, bay.u1, lowTop, lowTop + 0.08, sb, bay.out + 0.05, this.c.trim, ['bottom']);
      }
      if (bay.top > this.roof + 0.05) {
        // A tower bay or frontispiece: a box back into the building above the roof.
        const depth = Math.min(4, Math.max(1.2, (bay.u1 - bay.u0) * 0.6));
        b._box(f, 'wall', bay.u0, bay.u1, this.deck, bay.top, -depth, bay.out, bay.colour, ['front', 'bottom', 'top']);
        b._box(f, 'wall', bay.u0 - 0.05, bay.u1 + 0.05, bay.top, bay.top + 0.1, -depth - 0.05, bay.out + 0.06, this.c.trim, ['bottom']);
      } else if (Math.abs(bay.out) > 0.005) {
        // A proud or recessed bay's top: its own coping, a hair above the parapet's so they don't fight.
        const lo = Math.min(0, bay.out) - PARAPET_T;
        b._box(f, 'wall', bay.u0, bay.u1, this.roof - 0.05, this.roof + 0.082, lo, Math.max(0, bay.out) + 0.05, this.c.trim, ['bottom', 'back']);
      }
      for (const o of ops) this.opening(f, bay.colour, o, o.y1 <= lowTop + 1e-6 ? bay.out : -bay.setback);
      // A base course along the ground, broken at doors and shopfronts.
      if (this.c.base) this.plinth(f, bay, ops);
    });
    this.returns(f, bays, ua, ub, yb);
    this.occ = [];
    for (const ft of spec?.features ?? []) this.feature(e, f, ft);
  }

  /** A plinth band along a bay's foot, broken at its doors and shopfronts. */
  private plinth(f: Frame, bay: LaidBay, all: Opening[]): void {
    const ops = all.filter((o) => o.y0 < 0.5);
    let u = bay.u0;
    for (const o of [...ops].sort((a, c) => a.u0 - c.u0)) {
      if (o.u0 > u) this.b._box(f, 'wall', u, o.u0, -SINK, 0.45, bay.out, bay.out + 0.03, this.c.base!, ['back', 'bottom']);
      u = Math.max(u, o.u1);
    }
    if (bay.u1 > u) this.b._box(f, 'wall', u, bay.u1, -SINK, 0.45, bay.out, bay.out + 0.03, this.c.base!, ['back', 'bottom']);
  }

  /** Return walls where bays of different depth meet, and at the face's ends. */
  private returns(f: Frame, bays: LaidBay[], ua: number, ub: number, yb: number): void {
    const prof = (bay: LaidBay | null, y: number): number => (!bay ? 0 : y < Math.min(bay.top, this.roof) ? bay.out : bay.top < this.roof ? -bay.setback : bay.out);
    const cuts = (a: LaidBay | null, c: LaidBay | null) =>
      [...new Set([yb, this.roof, ...this.aoCuts(yb, this.roof), ...[a, c].flatMap((x) => (x && x.top < this.roof ? [x.top] : []))])].filter((y) => y >= yb && y <= this.roof).sort((p, q) => p - q);
    const edge = (u: number, left: LaidBay | null, right: LaidBay | null) => {
      const ys = cuts(left, right);
      for (let k = 0; k + 1 < ys.length; k++) {
        const [y0, y1] = [ys[k]!, ys[k + 1]!];
        const ym = (y0 + y1) / 2;
        const oL = prof(left, ym);
        const oR = prof(right, ym);
        if (Math.abs(oL - oR) < 0.005) continue;
        // The prouder side's flank shows: facing +u if it's the left bay, -u if the right.
        const leftProud = oL > oR;
        const c = (leftProud ? left : right)?.colour ?? this.c.wall;
        const [o0, o1] = [Math.min(oL, oR), Math.max(oL, oR)];
        const n = D(f, leftProud ? 1 : -1, 0, 0);
        const [k0, k1] = [this.ao(u, y0), this.ao(u, y1)];
        this.b._quad('wall', [P(f, u, y0, o0), P(f, u, y0, o1), P(f, u, y1, o1), P(f, u, y1, o0)], n, [[o0, y0], [o1, y0], [o1, y1], [o0, y1]], c, [], [shade(c, k0), shade(c, k0), shade(c, k1), shade(c, k1)]);
      }
    };
    if (!bays.length) return;
    edge(ua, null, bays[0]!);
    for (let i = 0; i + 1 < bays.length; i++) edge(bays[i]!.u1, bays[i]!, bays[i + 1]!);
    edge(ub, bays[bays.length - 1]!, null);
  }

  /**
   * A wall panel u0..u1 by y0..y1 in the plane o, with rectangular holes for its openings (an arch's or porthole's
   * curved part is filled back in around it).
   */
  private panel(f: Frame, u0: number, u1: number, y0: number, y1: number, o: number, c: Rgb, ops: Opening[]): void {
    const holes = ops
      .map((h) => ({ ...h, u0: Math.max(h.u0, u0), u1: Math.min(h.u1, u1), y0: Math.max(h.y0, y0), y1: Math.min(h.y1, y1) }))
      .filter((h) => h.u1 - h.u0 > 0.01 && h.y1 - h.y0 > 0.01)
      .sort((a, b) => a.u0 - b.u0);
    // Drop any hole that overlaps one already kept.
    const kept: typeof holes = [];
    for (const h of holes) if (!kept.some((k) => h.u0 < k.u1 - 1e-6 && h.u1 > k.u0 + 1e-6 && h.y0 < k.y1 - 1e-6 && h.y1 > k.y0 + 1e-6)) kept.push(h);
    const ys = [...new Set([y0, y1, ...kept.flatMap((h) => [h.y0, h.y1]), ...this.aoCuts(y0, y1)])].sort((a, b) => a - b);
    for (let k = 0; k + 1 < ys.length; k++) {
      const [ya, yc] = [ys[k]!, ys[k + 1]!];
      if (yc - ya < 1e-5) continue;
      let u = u0;
      for (const h of kept) {
        if (h.y0 <= ya + 1e-6 && h.y1 >= yc - 1e-6) {
          this.wallRect(f, u, h.u0, ya, yc, o, c);
          u = Math.max(u, h.u1);
        }
      }
      this.wallRect(f, u, u1, ya, yc, o, c);
    }
    // Fill the corners round arches and portholes.
    for (const h of kept) {
      if (h.kind === 'arch') {
        const rr = (h.u1 - h.u0) / 2;
        const spring = h.y1 - rr;
        if (spring <= h.y0) continue;
        const cu = (h.u0 + h.u1) / 2;
        this.fillCurve(f, o, c, cu, spring, rr, Math.PI, Math.PI / 2, [h.u0, h.y1]);
        this.fillCurve(f, o, c, cu, spring, rr, Math.PI / 2, 0, [h.u1, h.y1]);
      } else if (h.kind === 'porthole') {
        const rr = (h.u1 - h.u0) / 2;
        const [cu, cy] = [(h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2];
        this.fillCurve(f, o, c, cu, cy, rr, Math.PI, Math.PI / 2, [h.u0, h.y1]);
        this.fillCurve(f, o, c, cu, cy, rr, Math.PI / 2, 0, [h.u1, h.y1]);
        this.fillCurve(f, o, c, cu, cy, rr, 0, -Math.PI / 2, [h.u1, h.y0]);
        this.fillCurve(f, o, c, cu, cy, rr, -Math.PI / 2, -Math.PI, [h.u0, h.y0]);
      }
    }
  }

  /** A fan from a hole's corner to its arc (angles in the u/y plane), filling the wall between them. */
  private fillCurve(f: Frame, o: number, c: Rgb, cu: number, cy: number, rr: number, t0: number, t1: number, corner: [number, number]): void {
    const steps = 5;
    const n = D(f, 0, 0, 1);
    for (let k = 0; k < steps; k++) {
      const a = t0 + ((t1 - t0) * k) / steps;
      const z = t0 + ((t1 - t0) * (k + 1)) / steps;
      const pa: [number, number] = [cu + Math.cos(a) * rr, cy + Math.sin(a) * rr];
      const pz: [number, number] = [cu + Math.cos(z) * rr, cy + Math.sin(z) * rr];
      this.b._tri3('wall', [P(f, corner[0], corner[1], o), P(f, pa[0], pa[1], o), P(f, pz[0], pz[1], o)], n, [corner, pa, pz], c);
    }
  }

  /** The inside of an opening: reveals, glass, frame and mullions, sill. `o` is the wall plane it's cut in. */
  private opening(f: Frame, wallC: Rgb, op: Opening, o: number): void {
    const b = this.b;
    const depth = op.kind === 'door' || op.kind === 'shopfront' ? DOOR_DEPTH : op.kind === 'glassblock' ? 0.09 : op.kind === 'porthole' ? 0.13 : WIN_DEPTH;
    const g = o - depth;
    const tint = op.kind === 'glassblock' ? lin('#cfe3df') : this.c.glass;
    const { u0, u1, y0, y1 } = op;
    if (op.kind === 'porthole') return this.porthole(f, o, g, wallC, op, tint);
    const arch = op.kind === 'arch';
    const rr = (u1 - u0) / 2;
    const spring = arch ? Math.max(y0, y1 - rr) : y1;
    // Reveals (the wall's thickness round the opening), in the wall's colour a little shaded (they see less sky).
    wallC = shade(wallC, 0.86);
    if (!op.openL) b._quad('wall', [P(f, u0, y0, o), P(f, u0, y0, g), P(f, u0, spring, g), P(f, u0, spring, o)], D(f, 1, 0, 0), [[o, y0], [g, y0], [g, spring], [o, spring]], wallC);
    if (!op.openR) b._quad('wall', [P(f, u1, y0, o), P(f, u1, y0, g), P(f, u1, spring, g), P(f, u1, spring, o)], D(f, -1, 0, 0), [[o, y0], [g, y0], [g, spring], [o, spring]], wallC);
    if (!arch) b._quad('wall', [P(f, u0, y1, o), P(f, u1, y1, o), P(f, u1, y1, g), P(f, u0, y1, g)], [0, -1, 0], [[u0, o], [u1, o], [u1, g], [u0, g]], wallC);
    if (y0 > 0.01) b._quad('wall', [P(f, u0, y0, o), P(f, u1, y0, o), P(f, u1, y0, g), P(f, u0, y0, g)], [0, 1, 0], [[u0, o], [u1, o], [u1, g], [u0, g]], wallC);
    if (arch) {
      const cu = (u0 + u1) / 2;
      const steps = 10;
      for (let k = 0; k < steps; k++) {
        const a = Math.PI - (Math.PI * k) / steps;
        const z = Math.PI - (Math.PI * (k + 1)) / steps;
        const pa: [number, number] = [cu + Math.cos(a) * rr, spring + Math.sin(a) * rr];
        const pz: [number, number] = [cu + Math.cos(z) * rr, spring + Math.sin(z) * rr];
        const nm = (a + z) / 2;
        b._quad('wall', [P(f, pa[0], pa[1], o), P(f, pz[0], pz[1], o), P(f, pz[0], pz[1], g), P(f, pa[0], pa[1], g)], D(f, -Math.cos(nm), -Math.sin(nm), 0), [[k * 0.2, o], [(k + 1) * 0.2, o], [(k + 1) * 0.2, g], [k * 0.2, g]], wallC);
        // The arch's glass head: a fan from the spring line's centre.
        this.paneTri(f, g, [cu, spring], pa, pz, op, tint, u0, u1, y0, y1);
      }
    }
    // The glass, in panes between the bars.
    const us = [u0, ...op.vbars.filter((x) => x > u0 + 0.02 && x < u1 - 0.02), u1];
    const ys = [y0, ...op.hbars.filter((y) => y > y0 + 0.02 && y < spring - 0.02), spring];
    for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < ys.length; j++) this.pane(f, g, us[i]!, us[i + 1]!, ys[j]!, ys[j + 1]!, op, tint);
    // Frame and bars (detail): metal in the frame colour, standing just proud of the glass.
    const was = b._setDetail(true);
    const fo = g + 0.05;
    const fc = op.kind === 'glassblock' ? lin('#e9ece6') : this.c.frame;
    const bar = op.kind === 'glassblock' ? 0.025 : MULLION;
    if (op.kind !== 'glassblock') {
      if (!op.openL) b._box(f, 'metal', u0, u0 + FRAME, y0, spring, g, fo, fc, ['back', 'left']);
      if (!op.openR) b._box(f, 'metal', u1 - FRAME, u1, y0, spring, g, fo, fc, ['back', 'right']);
      if (!arch) b._box(f, 'metal', u0, u1, y1 - FRAME, y1, g, fo, fc, ['back', 'top']);
      b._box(f, 'metal', u0, u1, y0, y0 + FRAME * 1.4, g, fo + 0.01, fc, ['back', 'bottom']);
    }
    for (const x of op.vbars) if (x > u0 + 0.02 && x < u1 - 0.02) b._box(f, 'metal', x - bar / 2, x + bar / 2, y0, spring, g, fo, fc, ['back', 'top', 'bottom']);
    for (const y of op.hbars) if (y > y0 + 0.02 && y < spring - 0.02) b._box(f, 'metal', u0, u1, y - bar / 2, y + bar / 2, g, fo - 0.01, fc, ['back', 'left', 'right']);
    b._setDetail(was);
    // A sill under windows (not doors, shopfronts or arcades on the ground).
    if (y0 > 0.3 && op.kind !== 'glassblock') {
      const l = op.openL ? 0 : SILL_OUT;
      const r = op.openR ? 0 : SILL_OUT;
      b._box(f, 'wall', u0 - l, u1 + r, y0 - SILL_H, y0 + 0.005, g + 0.02, o + SILL_OUT, this.c.trim, ['back']);
    }
  }

  /** One glass pane (u/y rect at depth g), its vertex colour carrying the night glow and its place in the pane. */
  private pane(f: Frame, g: number, u0: number, u1: number, y0: number, y1: number, op: Opening, tint: Rgb): void {
    // The pane's place is measured over the whole opening, so a room's light and curtain span its mullions.
    const W = op.u1 - op.u0;
    const H = op.y1 - op.y0;
    const cols: Rgb[] = [
      [op.lit, (y0 - op.y0) / H, (u0 - op.u0) / W],
      [op.lit, (y0 - op.y0) / H, (u1 - op.u0) / W],
      [op.lit, (y1 - op.y0) / H, (u1 - op.u0) / W],
      [op.lit, (y1 - op.y0) / H, (u0 - op.u0) / W],
    ];
    this.b._quad('glass', [P(f, u0, y0, g), P(f, u1, y0, g), P(f, u1, y1, g), P(f, u0, y1, g)], D(f, 0, 0, 1), [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], [op.lit, 0, 0], tint, cols);
  }

  private paneTri(f: Frame, g: number, a: [number, number], p: [number, number], q: [number, number], op: Opening, tint: Rgb, u0: number, u1: number, y0: number, y1: number): void {
    const n = D(f, 0, 0, 1);
    const cols = [a, p, q].map(([u, y]): Rgb => [op.lit, (y - y0) / (y1 - y0), (u - u0) / (u1 - u0)]);
    const s = this.b;
    // Emit through quad with a doubled corner (keeps one code path for colours).
    s._quad('glass', [P(f, a[0], a[1], g), P(f, p[0], p[1], g), P(f, q[0], q[1], g), P(f, a[0], a[1], g)], n, [a, p, q, a], [op.lit, 0, 0], tint, [cols[0]!, cols[1]!, cols[2]!, cols[0]!]);
  }

  private porthole(f: Frame, o: number, g: number, wallC: Rgb, op: Opening, tint: Rgb): void {
    const b = this.b;
    const rr = (op.u1 - op.u0) / 2;
    const [cu, cy] = [(op.u0 + op.u1) / 2, (op.y0 + op.y1) / 2];
    const steps = 16;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const z = ((k + 1) / steps) * Math.PI * 2;
      const pa: [number, number] = [cu + Math.cos(a) * rr, cy + Math.sin(a) * rr];
      const pz: [number, number] = [cu + Math.cos(z) * rr, cy + Math.sin(z) * rr];
      const nm = (a + z) / 2;
      // The round reveal, facing the hole's centre.
      b._quad('wall', [P(f, pa[0], pa[1], o), P(f, pz[0], pz[1], o), P(f, pz[0], pz[1], g), P(f, pa[0], pa[1], g)], D(f, -Math.cos(nm), -Math.sin(nm), 0), [[k * 0.15, o], [(k + 1) * 0.15, o], [(k + 1) * 0.15, g], [k * 0.15, g]], wallC);
      this.paneTri(f, g, [cu, cy], pa, pz, op, tint, op.u0, op.u1, op.y0, op.y1);
      // A metal ring round the glass and a raised trim ring on the wall face.
      const ri = rr * 0.86;
      const qa: [number, number] = [cu + Math.cos(a) * ri, cy + Math.sin(a) * ri];
      const qz: [number, number] = [cu + Math.cos(z) * ri, cy + Math.sin(z) * ri];
      b._quad('metal', [P(f, qa[0], qa[1], g + 0.03), P(f, qz[0], qz[1], g + 0.03), P(f, pz[0], pz[1], g + 0.03), P(f, pa[0], pa[1], g + 0.03)], D(f, 0, 0, 1), [qa, qz, pz, pa], this.c.frame);
      const ro = rr + 0.09;
      const ta: [number, number] = [cu + Math.cos(a) * ro, cy + Math.sin(a) * ro];
      const tz: [number, number] = [cu + Math.cos(z) * ro, cy + Math.sin(z) * ro];
      b._quad('wall', [P(f, pa[0], pa[1], o + 0.04), P(f, pz[0], pz[1], o + 0.04), P(f, tz[0], tz[1], o + 0.04), P(f, ta[0], ta[1], o + 0.04)], D(f, 0, 0, 1), [pa, pz, tz, ta], this.c.trim);
      b._quad('wall', [P(f, ta[0], ta[1], o), P(f, tz[0], tz[1], o), P(f, tz[0], tz[1], o + 0.04), P(f, ta[0], ta[1], o + 0.04)], D(f, Math.cos(nm), Math.sin(nm), 0), [[k * 0.15, o], [(k + 1) * 0.15, o], [(k + 1) * 0.15, o + 0.04], [k * 0.15, o + 0.04]], this.c.trim);
    }
  }

  // --- Rounded corners ----------------------------------------------------------------------------------------------

  /** The corner-wrap window bands on an arc: storeys where the bay on either side wraps round it. */
  /** The wall colour round a rounded corner: the incoming face's end bay's (or the other's), else the record's. */
  private arcColour(arc: Arc): Rgb {
    return this.arcEnds(arc)[0];
  }

  /** The wall colour at each end of a rounded corner: the end bay's of the incoming face and of the outgoing one. */
  private arcEnds(arc: Arc): [Rgb, Rgb] {
    const n = this.n;
    const ends = [(arc.vertex - 1 + n) % n, arc.vertex].map((e) => {
      const bays = this.laid[e] ?? [];
      return (this.uAtVertex(e, arc.vertex) === 0 ? bays[0] : bays[bays.length - 1])?.colour;
    });
    const a = ends[0] ?? ends[1] ?? this.c.wall;
    return [a, ends[1] ?? a];
  }

  /** What shades a rounded corner's wall: the wrapping occluders of either face that reach it (u ignored). */
  private arcOccluders(arc: Arc): Occluder[] {
    const n = this.n;
    const out: Occluder[] = [];
    for (const e of [(arc.vertex - 1 + n) % n, arc.vertex]) {
      const uEnd = this.uAtVertex(e, arc.vertex) === 0 ? this.runs[e]![0] : this.runs[e]![1];
      for (const o of this.faceOcc[e] ?? []) {
        if (!o.wraps || uEnd < o.u0 - 0.1 || uEnd > o.u1 + 0.1) continue;
        if (!out.some((x) => Math.abs(x.y - o.y) < 0.05)) out.push({ ...o, u0: -Infinity, u1: Infinity });
      }
    }
    return out;
  }

  private arcBands(arc: Arc): [number, number][] {
    const n = this.n;
    const ein = (arc.vertex - 1 + n) % n;
    const eout = arc.vertex;
    const endBay = (e: number): LaidBay | undefined => {
      const bays = this.laid[e] ?? [];
      return this.uAtVertex(e, arc.vertex) === 0 ? bays[0] : bays[bays.length - 1];
    };
    const a = endBay(ein);
    const c = endBay(eout);
    const bands: [number, number][] = [];
    for (let s = 0; s < this.floors; s++) {
      const ka = a ? this.kindAt(a.spec.windows, s) : 'none';
      const kc = c ? this.kindAt(c.spec.windows, s) : 'none';
      if (ka === 'corner' || kc === 'corner') {
        const bay = ka === 'corner' ? a : c;
        bands.push(this.windowSpan(s, 'corner', bay?.spec.windowH));
      }
    }
    return bands;
  }

  private buildArc(arc: Arc): void {
    const b = this.b;
    const segs = Math.max(6, Math.min(18, Math.ceil((Math.abs(arc.a1 - arc.a0) * arc.r) / 0.45)));
    const bands = this.arcBands(arc);
    const yb = -SINK;
    const solid: [number, number][] = [];
    let y = yb;
    for (const [s0, s1] of bands) {
      solid.push([y, s0]);
      y = s1;
    }
    solid.push([y, this.roof]);
    // Cut the solid runs where the baked shading bends (grime, the wrapping eyebrows' shadow).
    const occ = this.arcOccluders(arc);
    const rows: [number, number][] = solid.flatMap(([ya, yc]) => {
      const ys = [ya, ...this.aoCuts(ya, yc, occ).sort((p, q) => p - q), yc];
      return ys.slice(0, -1).map((v, i): [number, number] => [v, ys[i + 1]!]);
    });
    const at = (t: number, rad: number, yy: number): V3 => [arc.cx + Math.cos(t) * rad, this.y0 + yy, arc.cz + Math.sin(t) * rad];
    const nrm = (t: number): V3 => [Math.cos(t), 0, Math.sin(t)];
    const g = arc.r - WIN_DEPTH;
    const wallC = this.arcColour(arc);
    // The two faces' tints blend round the corner (each face has its own jitter); the arc runs from a0 at the incoming
    // face's tangent point or the outgoing one's.
    const [ca, cb] = this.arcEnds(arc);
    const [px, pz] = this.outline[(arc.vertex - 1 + this.n) % this.n]!;
    const fromIn = Math.hypot(arc.cx + Math.cos(arc.a0) * arc.r - px, arc.cz + Math.sin(arc.a0) * arc.r - pz) < Math.hypot(arc.cx + Math.cos(arc.a1) * arc.r - px, arc.cz + Math.sin(arc.a1) * arc.r - pz);
    const tint = (t: number): Rgb => {
      const k = fromIn ? t : 1 - t;
      return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k];
    };
    // Ground-floor corner glass is the shop's (lit by its use); upper bands are rooms.
    const lits = bands.map(([sa]) => (sa < this.r.groundM ? this.litValue(0, 'corner') : this.litValue(1, 'corner')));
    for (let k = 0; k < segs; k++) {
      const t0 = arc.a0 + ((arc.a1 - arc.a0) * k) / segs;
      const t1 = arc.a0 + ((arc.a1 - arc.a0) * (k + 1)) / segs;
      const tm = (t0 + t1) / 2;
      const [s0, s1] = [(k / segs) * Math.abs(arc.a1 - arc.a0) * arc.r, ((k + 1) / segs) * Math.abs(arc.a1 - arc.a0) * arc.r];
      for (const [ya, yc] of rows) {
        if (yc - ya < 1e-4) continue;
        const [c0, c1] = [tint(k / segs), tint((k + 1) / segs)];
        const [ka, kc] = [this.ao(0, ya, occ), this.ao(0, yc, occ)];
        b._quad('wall', [at(t0, arc.r, ya), at(t1, arc.r, ya), at(t1, arc.r, yc), at(t0, arc.r, yc)], nrm(tm), [[s0, ya], [s1, ya], [s1, yc], [s0, yc]], wallC, [], [shade(c0, ka), shade(c1, ka), shade(c1, kc), shade(c0, kc)]);
      }
      for (const [bi, [sa, sc]] of bands.entries()) {
        const lit = lits[bi]!;
        // Head and sill reveals, the curved glass, and a sill.
        b._quad('wall', [at(t0, arc.r, sc), at(t1, arc.r, sc), at(t1, g, sc), at(t0, g, sc)], [0, -1, 0], [[s0, 0], [s1, 0], [s1, WIN_DEPTH], [s0, WIN_DEPTH]], wallC);
        b._quad('wall', [at(t0, arc.r, sa), at(t1, arc.r, sa), at(t1, g, sa), at(t0, g, sa)], [0, 1, 0], [[s0, 0], [s1, 0], [s1, WIN_DEPTH], [s0, WIN_DEPTH]], wallC);
        const across0 = k / segs;
        const across1 = (k + 1) / segs;
        b._quad('glass', [at(t0, g, sa), at(t1, g, sa), at(t1, g, sc), at(t0, g, sc)], nrm(tm), [[s0, sa], [s1, sa], [s1, sc], [s0, sc]], [lit, 0, 0], this.c.glass, [
          [lit, 0, across0],
          [lit, 0, across1],
          [lit, 1, across1],
          [lit, 1, across0],
        ]);
        b._quad('wall', [at(t0, g + 0.02, sa - SILL_H), at(t1, g + 0.02, sa - SILL_H), at(t1, arc.r + SILL_OUT, sa - SILL_H), at(t0, arc.r + SILL_OUT, sa - SILL_H)], [0, -1, 0], [[s0, 0], [s1, 0], [s1, 0.2], [s0, 0.2]], this.c.trim);
        b._quad('wall', [at(t0, g + 0.02, sa + 0.005), at(t1, g + 0.02, sa + 0.005), at(t1, arc.r + SILL_OUT, sa + 0.005), at(t0, arc.r + SILL_OUT, sa + 0.005)], [0, 1, 0], [[s0, 0], [s1, 0], [s1, 0.2], [s0, 0.2]], this.c.trim);
        b._quad('wall', [at(t0, arc.r + SILL_OUT, sa - SILL_H), at(t1, arc.r + SILL_OUT, sa - SILL_H), at(t1, arc.r + SILL_OUT, sa + 0.005), at(t0, arc.r + SILL_OUT, sa + 0.005)], nrm(tm), [[s0, 0], [s1, 0], [s1, 0.07], [s0, 0.07]], this.c.trim);
        // Mullions on every other segment line (detail).
        if (k % 2 === 1) {
          const was = b._setDetail(true);
          b._tube('metal', at(t0, g + 0.03, sa), at(t0, g + 0.03, sc), MULLION / 2, this.c.frame, 4);
          b._setDetail(was);
        }
      }
    }
  }

  // --- Roof ---------------------------------------------------------------------------------------------------------

  /** The outline with its rounded corners swept as arcs, in the outline's winding. */
  /** The roof ring through outline vertices `verts` (default all), rounded corners swept (none at a wing's ends). */
  private ring(verts: readonly number[] = Array.from({ length: this.n }, (_, i) => i)): [number, number][] {
    const out: [number, number][] = [];
    for (const v of verts) {
      const arc = this.wingEnds.has(v) ? undefined : this.arcs.get(v);
      if (!arc) {
        out.push([this.outline[v]![0], this.outline[v]![1]]);
        continue;
      }
      const segs = 12;
      // Sweep from the incoming edge's tangent point to the outgoing one's.
      const [px, pz] = this.outline[(v - 1 + this.n) % this.n]!;
      const p0: [number, number] = [arc.cx + Math.cos(arc.a0) * arc.r, arc.cz + Math.sin(arc.a0) * arc.r];
      const p1: [number, number] = [arc.cx + Math.cos(arc.a1) * arc.r, arc.cz + Math.sin(arc.a1) * arc.r];
      const fromA0 = Math.hypot(p0[0] - px, p0[1] - pz) < Math.hypot(p1[0] - px, p1[1] - pz);
      for (let k = 0; k <= segs; k++) {
        const t = fromA0 ? arc.a0 + ((arc.a1 - arc.a0) * k) / segs : arc.a1 + ((arc.a0 - arc.a1) * k) / segs;
        out.push([arc.cx + Math.cos(t) * arc.r, arc.cz + Math.sin(t) * arc.r]);
      }
    }
    return out;
  }

  /** A ring moved inward by d (mitred, the miter capped). */
  private inset(ring: [number, number][], d: number): [number, number][] {
    const m = ring.length;
    const out: [number, number][] = [];
    for (let i = 0; i < m; i++) {
      const [ax, az] = ring[(i - 1 + m) % m]!;
      const [bx, bz] = ring[i]!;
      const [cx, cz] = ring[(i + 1) % m]!;
      const n1 = this.inward(ax, az, bx, bz);
      const n2 = this.inward(bx, bz, cx, cz);
      let mx = n1[0] + n2[0];
      let mz = n1[1] + n2[1];
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml;
      mz /= ml;
      const cosH = Math.max(0.35, mx * n1[0] + mz * n1[1]);
      out.push([bx + (mx * d) / cosH, bz + (mz * d) / cosH]);
    }
    return out;
  }

  private inward(ax: number, az: number, bx: number, bz: number): [number, number] {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const dx = (bx - ax) / l;
    const dz = (bz - az) / l;
    // Outward is sign * (dz, -dx) (deco-facade.ts faceFrames).
    return [-this.sign * dz, this.sign * dx];
  }

  /**
   * The roofs: the main one over the footprint (less its wings), each wing's over its part with the taller side's wall
   * on the chord between them, then the blocks standing on whichever roof is under them. A record with no volumes builds
   * exactly the one roof it always did.
   */
  private buildVolumes(): void {
    const vols = this.r.volumes ?? [];
    const wings = vols.filter((v) => v.from !== undefined && v.to !== undefined);
    const inWing = new Set<number>();
    for (const w of wings) for (const v of wingVertices(w, this.n).slice(1, -1)) inWing.add(v);
    const mainVerts = Array.from({ length: this.n }, (_, i) => i).filter((v) => !inWing.has(v));
    // Roof furniture keeps off the blocks.
    this.blocks = vols.flatMap((v) => (v.outline && v.outline.length >= 3 ? [v.outline] : []));
    this.use(undefined);
    this.buildRoof(this.ring(mainVerts), this.r.rooftop ?? {}, 'roof');
    const wingRings = wings.map((w) => this.ring(wingVertices(w, this.n)));
    wings.forEach((w, i) => {
      this.use(w);
      this.buildRoof(wingRings[i]!, w.rooftop ?? this.r.rooftop ?? {}, `wing${i}`);
    });
    this.blocks = [];
    wings.forEach((w) => this.chordWall(w));
    vols.forEach((v, i) => {
      if (!v.outline || v.outline.length < 3) return;
      // The roof under the block: a wing's if its centre is in one, else the main.
      const [cx, cz] = centroid(v.outline);
      const k = wingRings.findIndex((ring) => pointIn(ring, cx, cz));
      this.use(k >= 0 ? wings[k] : undefined);
      this.buildBlock(v, this.deck, `block${i}`);
    });
    this.use(undefined);
  }

  /** The wall on a wing's chord where its roof and the main one differ: the taller side's, standing over the lower roof. */
  private chordWall(w: Volume): void {
    this.use(undefined);
    const [mainRoof, mainDeck] = [this.roof, this.deck];
    this.use(w);
    const [wingRoof, wingDeck] = [this.roof, this.deck];
    if (Math.abs(wingRoof - mainRoof) < 0.05) return;
    const wingLower = wingRoof < mainRoof;
    // The chord in the wing ring's order runs from `to` back to `from`; its inward normal points into the wing.
    const [ax, az] = this.outline[w.to!]!;
    const [bx, bz] = this.outline[w.from!]!;
    const inn = this.inward(ax, az, bx, bz);
    const n: [number, number] = wingLower ? inn : [-inn[0], -inn[1]];
    this.use(wingLower ? undefined : w);
    this.volumeWall(ax, az, bx, bz, n, wingLower ? wingDeck : mainDeck, wingLower ? wingRoof : mainRoof, this.col(wingLower ? undefined : w.colour), wingLower ? undefined : w);
  }

  /** A block on a roof: walls with windows above the roof it stands on, then its own deck, parapet and roof furniture. */
  private buildBlock(v: Volume, baseDeck: number, seed: string): void {
    let ring = v.outline!.map(([x, z]): [number, number] => [x, z]);
    if ((outlineArea(ring) > 0 ? 1 : -1) !== this.sign) ring = ring.reverse();
    this.use(v);
    const c = this.col(v.colour);
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i]!;
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const inn = this.inward(ax, az, bx, bz);
      this.volumeWall(ax, az, bx, bz, [-inn[0], -inn[1]], baseDeck, baseDeck + 0.15, c, v);
    }
    this.buildRoof(ring, v.rooftop ?? { units: 1, bulkhead: false }, seed);
  }

  /**
   * A plain wall from a to b, facing n, from `y0` (the deck it stands on) to the current volume's roof, with windows on
   * its storeys whose sills clear `above` by 0.15 m (a lower roof's coping, or the deck a block stands on). `v` names
   * the window kind and spacing.
   */
  private volumeWall(ax: number, az: number, bx: number, bz: number, n: [number, number], y0: number, above: number, colour: Rgb, v: Volume | undefined): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) return;
    // The viewer faces the wall looking along -n; their right, (nz, -nx), runs u from the wall's left end.
    const [rx, rz] = [n[1], -n[0]];
    const forward = (bx - ax) * rx + (bz - az) * rz > 0;
    const f: Frame = { ox: forward ? ax : bx, oy: this.y0, oz: forward ? az : bz, ux: rx, uz: rz, nx: n[0], nz: n[1] };
    const kind = v?.windows ?? 'single';
    const k = len < 1.6 || kind === 'none' ? 0 : Math.max(1, Math.round(len / (v?.spacing ?? 3.1)));
    const windows: WindowKind[] = [];
    for (let s = 0; s < this.floors; s++) windows.push(s > 0 && this.windowSpan(s, kind)[0] >= above + 0.15 ? kind : 'none');
    const count = Math.max(1, k);
    for (let i = 0; i < count; i++) {
      const bay: LaidBay = {
        u0: (i * len) / count,
        u1: ((i + 1) * len) / count,
        out: 0,
        top: this.roof,
        setback: 0,
        colour,
        spec: { w: len / count, windows: k ? windows : 'none' },
        roundL: false,
        roundR: false,
      };
      const ops = this.bayOpenings(bay, undefined, undefined);
      this.panel(f, bay.u0, bay.u1, y0, this.roof, 0, colour, ops);
      for (const o of ops) this.opening(f, colour, o, 0);
    }
  }

  private buildRoof(outer: [number, number][], spec: RooftopSpec, seed: string): void {
    const b = this.b;
    const inner = this.inset(outer, PARAPET_T);
    const y = this.y0;
    // The deck, triangulated inside the parapet.
    const tris = THREE.ShapeUtils.triangulateShape(inner.map(([x, z]) => new THREE.Vector2(x, z)), []);
    // A pale coated flat roof (Miami's are mostly white or light grey), in the stucco: one draw fewer than its own material.
    const roofC = lin('#bdbab2');
    for (const t of tris) {
      const [i, j, k] = t as [number, number, number];
      const p = [inner[i]!, inner[j]!, inner[k]!].map(([x, z]): V3 => [x, y + this.deck, z]) as [V3, V3, V3];
      b._tri3('wall', p, [0, 1, 0], [[p[0][0], p[0][2]], [p[1][0], p[1][2]], [p[2][0], p[2][2]]], roofC);
    }
    // The parapet's inner face and its coping (a cap standing a little proud outside, in the trim colour).
    const m = outer.length;
    const cap = this.inset(outer, -0.05);
    const capIn = this.inset(outer, PARAPET_T + 0.03);
    const top = this.roof + 0.07;
    let s = 0;
    for (let i = 0; i < m; i++) {
      const a = inner[i]!;
      const c = inner[(i + 1) % m]!;
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const nIn = this.inward(a[0], a[1], c[0], c[1]);
      b._quad('wall', [[a[0], y + this.deck, a[1]], [c[0], y + this.deck, c[1]], [c[0], y + this.roof, c[1]], [a[0], y + this.roof, a[1]]], [nIn[0], 0, nIn[1]], [[s, this.deck], [s + len, this.deck], [s + len, this.roof], [s, this.roof]], this.c.wall);
      const o0 = cap[i]!;
      const o1 = cap[(i + 1) % m]!;
      const i0 = capIn[i]!;
      const i1 = capIn[(i + 1) % m]!;
      b._quad('wall', [[o0[0], y + top, o0[1]], [o1[0], y + top, o1[1]], [i1[0], y + top, i1[1]], [i0[0], y + top, i0[1]]], [0, 1, 0], [[o0[0], o0[1]], [o1[0], o1[1]], [i1[0], i1[1]], [i0[0], i0[1]]], this.c.trim);
      b._quad('wall', [[o0[0], y + this.roof - 0.05, o0[1]], [o1[0], y + this.roof - 0.05, o1[1]], [o1[0], y + top, o1[1]], [o0[0], y + top, o0[1]]], [-nIn[0], 0, -nIn[1]], [[s, 0], [s + len, 0], [s + len, 0.12], [s, 0.12]], this.c.trim);
      b._quad('wall', [[o0[0], y + this.roof - 0.05, o0[1]], [o1[0], y + this.roof - 0.05, o1[1]], [outer[(i + 1) % m]![0], y + this.roof - 0.05, outer[(i + 1) % m]![1]], [outer[i]![0], y + this.roof - 0.05, outer[i]![1]]], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], this.c.trim);
      b._quad('wall', [[i0[0], y + this.roof, i0[1]], [i1[0], y + this.roof, i1[1]], [i1[0], y + top, i1[1]], [i0[0], y + top, i0[1]]], [nIn[0], 0, nIn[1]], [[s, 0], [s + len, 0], [s + len, 0.07], [s, 0.07]], this.c.trim);
      s += len;
    }
    this.rooftop(inner, spec, seed);
  }

  /** AC units and a stair bulkhead on the deck, placed from the building id. */
  private rooftop(inner: [number, number][], spec: RooftopSpec, seed: string): void {
    const rng = createRng(hashString(`${this.r.buildingId}:${seed}`));
    const xs = inner.map((p) => p[0]);
    const zs = inner.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const clear = (x: number, z: number) => pointIn(inner, x, z) && !this.blocks.some((ring) => pointIn(ring, x, z));
    const inside = (x: number, z: number, pad: number) => {
      if (!clear(x, z)) return false;
      for (const [dx, dz] of [[pad, 0], [-pad, 0], [0, pad], [0, -pad], [pad, pad], [-pad, -pad], [pad, -pad], [-pad, pad]] as const) if (!clear(x + dx, z + dz)) return false;
      return true;
    };
    const placed: [number, number, number][] = [];
    const place = (pad: number): [number, number] | null => {
      for (let t = 0; t < 40; t++) {
        const x = x0 + rng.next() * (x1 - x0);
        const z = z0 + rng.next() * (z1 - z0);
        if (inside(x, z, pad) && placed.every(([px, pz, pr]) => Math.hypot(px - x, pz - z) > pr + pad + 0.6)) {
          placed.push([x, z, pad]);
          return [x, z];
        }
      }
      return null;
    };
    // Square to the longest edge, so units line up with the building.
    let yaw = 0;
    let best = 0;
    for (const f of this.frames)
      if (f.length > best) {
        best = f.length;
        yaw = Math.atan2(-f.uz, f.ux);
      }
    const y = this.y0 + this.deck;
    const colour = this.col(spec.colour, 'wall');
    if (spec.bulkhead ?? true) {
      const at = place(1.9);
      if (at) {
        this.b._wbox('wall', at[0], y, at[1], 1.3, 2.5, 1.6, yaw, colour);
        this.b._wbox('wall', at[0], y + 2.5, at[1], 1.4, 0.1, 1.7, yaw, this.c.trim);
      }
    }
    const units = spec.units ?? 3;
    const was = this.b._setDetail(true);
    for (let k = 0; k < units; k++) {
      const big = rng.next() < 0.4;
      const [hw, h, hd] = big ? [0.9, 1.2, 0.7] : [0.5, 0.75, 0.45];
      const at = place(Math.max(hw, hd) + 0.2);
      if (!at) continue;
      this.b._wbox('metal', at[0], y, at[1], hw, h, hd, yaw, lin('#c9ccca'));
      // The fan grille on top.
      this.b._wbox('metal', at[0], y + h, at[1], hw * 0.7, 0.06, hd * 0.7, yaw, lin('#4a4d4f'));
    }
    this.b._setDetail(was);
  }

  // --- Features -------------------------------------------------------------------------------------------------------

  private feature(e: number, f: Frame, ft: Feature): void {
    const b = this.b;
    const [ua, ub] = this.runs[e]!;
    const wallN = D(f, 0, 0, 1);
    switch (ft.type) {
      case 'eyebrow': {
        const ys = [...(ft.y ?? []), ...(ft.storeys ?? []).map((s) => this.eyebrowY(s))];
        const c = this.col(ft.colour, 'trim');
        const thick = ft.thick ?? 0.12;
        const u0 = ft.u0 ?? ua;
        const u1 = ft.u1 ?? ub;
        for (const y of ys) {
          const wrapL = ft.wrap && Math.abs(u0 - ua) < 0.05 ? ft.wrap : 0;
          const wrapR = ft.wrap && Math.abs(u1 - ub) < 0.05 ? ft.wrap : 0;
          // A sharp corner: run on past the end by the overhang so it meets its wrap on the next face.
          const sharpL = wrapL && !this.arcAt(e, 'L') ? ft.out : 0;
          const sharpR = wrapR && !this.arcAt(e, 'R') ? ft.out : 0;
          this.slab(f, u0 - sharpL, u1 + sharpR, y, thick, ft.out, c);
          if (wrapL) this.wrap(e, 'L', y, thick, ft.out, wrapL, c);
          if (wrapR) this.wrap(e, 'R', y, thick, ft.out, wrapR, c);
        }
        break;
      }
      case 'band': {
        const c = this.col(ft.colour);
        const u0 = ft.u0 ?? ua;
        const u1 = ft.u1 ?? ub;
        const o = ft.out ?? 0.02;
        if (o > 0.012) b._box(f, 'wall', u0, u1, ft.y0, ft.y1, -0.02, o, c, ['back']);
        else b._front(f, 'wall', u0, u1, ft.y0, ft.y1, 0.012, c);
        const lines = ft.lines ?? 0;
        const lc = shade(c, 0.82);
        for (let k = 0; k < lines; k++) {
          const y = ft.y0 + ((k + 0.5) * (ft.y1 - ft.y0)) / lines;
          b._box(f, 'wall', u0, u1, y - 0.025, y + 0.025, o - 0.01, Math.max(o, 0.012) + 0.035, lc, ['back']);
        }
        break;
      }
      case 'fin':
        this.fin(f, ft);
        break;
      case 'pylon': {
        const c = this.col(ft.colour, 'wall');
        const o = Math.max(ft.out ?? 0, 0.02);
        const y0 = ft.y0 ?? ((ft.out ?? 0) > 0.01 ? 0 : this.deck);
        const back = -(ft.depth ?? 0.9);
        b._box(f, 'wall', ft.u0, ft.u1, y0 - (y0 <= 0 ? SINK : 0), ft.y1, back, o, c, ['bottom']);
        // Its coping, then any stepped top: each tier narrower each side by its inset, with its own thin coping.
        b._box(f, 'wall', ft.u0 - 0.06, ft.u1 + 0.06, ft.y1, ft.y1 + 0.12, back - 0.06, o + 0.06, this.c.trim, ['bottom']);
        let [ya, inset] = [ft.y1 + 0.12, 0];
        for (const st of ft.steps ?? []) {
          inset += st.inset;
          const [a, z] = [ft.u0 + inset, ft.u1 - inset];
          if (z - a < 0.1 || st.h <= 0) break;
          b._box(f, 'wall', a, z, ya - 0.02, ya + st.h, back + inset * 0.5, o - Math.min(inset * 0.5, o * 0.5), c, ['bottom']);
          b._box(f, 'wall', a - 0.04, z + 0.04, ya + st.h, ya + st.h + 0.08, back + inset * 0.5 - 0.04, o - Math.min(inset * 0.5, o * 0.5) + 0.04, this.c.trim, ['bottom']);
          ya += st.h + 0.08;
        }
        break;
      }
      case 'sign':
        this.wallSign(f, ft.u, ft.y, ft.w, ft.h, ft.out ?? 0.06, ft.mount ?? 'face', ft.sign);
        break;
      case 'canopy': {
        const c = this.col(ft.colour, 'trim');
        const thick = ft.thick ?? 0.3;
        b._box(f, 'wall', ft.u0, ft.u1, ft.y, ft.y + thick, 0, ft.out, c, ['back']);
        // Hanger rods back to the wall.
        const was = b._setDetail(true);
        for (const u of [ft.u0 + 0.4, ft.u1 - 0.4]) b._tube('metal', P(f, u, ft.y + thick, ft.out - 0.3), P(f, u, ft.y + thick + 1.2, 0), 0.025, this.c.frame, 4);
        b._setDetail(was);
        if (ft.neon) {
          const nc = this.col(ft.neon, 'neon');
          const ym = ft.y + 0.05;
          const oo = ft.out + 0.03;
          b._neonTube(P(f, ft.u0 - 0.03, ym, oo), P(f, ft.u1 + 0.03, ym, oo), nc, wallN);
          b._neonTube(P(f, ft.u0 - 0.03, ym, 0.1), P(f, ft.u0 - 0.03, ym, oo), nc, D(f, -1, 0, 0));
          b._neonTube(P(f, ft.u1 + 0.03, ym, 0.1), P(f, ft.u1 + 0.03, ym, oo), nc, D(f, 1, 0, 0));
        }
        if (ft.sign) {
          const art = this.art(ft.sign, false);
          // On the fascia the letters fill it, as a marquee's do (the Colony's name runs the canopy's whole face).
          const w = Math.min(ft.u1 - ft.u0 - 0.3, Math.max(2, ft.sign.text.length * 0.7));
          if (thick >= 0.5) this.b._signQuad(P(f, (ft.u0 + ft.u1) / 2, ft.y + thick / 2, ft.out + 0.015), wallN, w, thick * 0.9, art);
          else this.b._signQuad(P(f, (ft.u0 + ft.u1) / 2, ft.y + thick + 0.35, ft.out - 0.12), wallN, w, 0.7, art);
        }
        // Downlights under the canopy pool on the sidewalk at night.
        b._spot(P(f, (ft.u0 + ft.u1) / 2, 0.03, ft.out * 0.6), D(f, (ft.u1 - ft.u0) / 2 + 0.6, 0, 0), D(f, 0, 0, ft.out * 0.6 + 0.8), [0, 1, 0], shade(lin('#ffcf8a'), 0.32));
        break;
      }
      case 'awning':
        this.awning(f, ft);
        break;
      case 'porch':
        this.porch(e, f, ft);
        break;
      case 'porthole':
        // A lit porthole is cut as an opening with the face's bays (featureOpenings); an unlit one is a metal disc.
        if (ft.lit === false) this.disc3(f, ft.u, ft.y, ft.r, this.col(ft.colour, 'frame'));
        break;
      case 'glassblock':
        // Cut as an opening with the face's bays (featureOpenings).
        break;
      case 'neonLine':
        b._neonTube(P(f, ft.u0, ft.y, ft.out ?? 0.08), P(f, ft.u1, ft.y, ft.out ?? 0.08), this.col(ft.colour, 'neon'), wallN);
        break;
      case 'crown': {
        const c = this.col(ft.colour, 'trim');
        let y = this.roof;
        let inset = 0;
        for (const step of ft.steps) {
          inset += step.inset;
          const u0 = ft.u0 + inset;
          const u1 = ft.u1 - inset;
          if (u1 - u0 < 0.1) break;
          b._box(f, 'wall', u0, u1, y - 0.02, y + step.h, -0.8, 0.02, c, ['bottom']);
          y += step.h;
        }
        break;
      }
      case 'rail':
        this.rail(f, ft.u0, ft.u1, ft.y, ft.out ?? 0.15, this.col(ft.colour, 'frame'), []);
        break;
    }
  }

  /** An eyebrow slab: a thin ledge standing out of the wall, its front edge a touch thicker. */
  private slab(f: Frame, u0: number, u1: number, y: number, thick: number, out: number, c: Rgb): void {
    this.b._box(f, 'wall', u0, u1, y, y + thick, -0.02, out, c, ['back']);
  }

  /** Carries an eyebrow round edge e's end: along the rounded corner's arc, then onto the next face. */
  private wrap(e: number, end: 'L' | 'R', y: number, thick: number, out: number, len: number, c: Rgb): void {
    const b = this.b;
    const arc = this.arcAt(e, end);
    let left = len;
    if (arc) {
      const arcLen = Math.abs(arc.a1 - arc.a0) * arc.r;
      const segs = 10;
      const at = (t: number, rad: number, yy: number): V3 => [arc.cx + Math.cos(t) * rad, this.y0 + yy, arc.cz + Math.sin(t) * rad];
      // The whole arc carries it (an eyebrow that wraps a Streamline corner goes all the way round).
      for (let k = 0; k < segs; k++) {
        const t0 = arc.a0 + ((arc.a1 - arc.a0) * k) / segs;
        const t1 = arc.a0 + ((arc.a1 - arc.a0) * (k + 1)) / segs;
        const tm = (t0 + t1) / 2;
        const ro = arc.r + out;
        const ri = arc.r - 0.02;
        b._quad('wall', [at(t0, ri, y + thick), at(t1, ri, y + thick), at(t1, ro, y + thick), at(t0, ro, y + thick)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        b._quad('wall', [at(t0, ri, y), at(t1, ri, y), at(t1, ro, y), at(t0, ro, y)], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        b._quad('wall', [at(t0, ro, y), at(t1, ro, y), at(t1, ro, y + thick), at(t0, ro, y + thick)], [Math.cos(tm), 0, Math.sin(tm)], [[0, 0], [1, 0], [1, thick], [0, thick]], c);
      }
      left -= arcLen;
      if (left <= 0.05) return;
    }
    // Onto the neighbouring face, from the shared corner.
    const n = this.n;
    const vertex = (this.uStart[e] === 0) === (end === 'L') ? e : (e + 1) % n;
    const other = vertex === e ? (e - 1 + n) % n : (e + 1) % n;
    const of = this.frame(other);
    const [oa, ob] = this.runs[other]!;
    const fromLeft = this.uAtVertex(other, vertex) === 0;
    if (fromLeft) this.slab(of, oa - (arc ? 0 : out), Math.min(ob, oa + left), y, thick, out, c);
    else this.slab(of, Math.max(oa, ob - left), ob + (arc ? 0 : out), y, thick, out, c);
  }

  private art(s: SignSpec, onFin: boolean): DecoSignArt {
    return {
      text: s.text,
      colour: colourOf(this.r, s.colour, 'neon'),
      style: s.style ?? 'letters',
      glow: s.glow ?? 3,
      vertical: s.vertical ?? onFin,
      panel: colourOf(this.r, s.panel, 'wall'),
      day: s.day ? colourOf(this.r, s.day, 'neon') : defaultDayPaint(colourOf(this.r, s.colour, 'neon'), s.style ?? 'letters', s.glow ?? 3),
    };
  }

  private fin(f: Frame, ft: Extract<Feature, { type: 'fin' }>): void {
    const b = this.b;
    const c = this.col(ft.colour, 'trim');
    const [u0, u1] = [ft.u - ft.w / 2, ft.u + ft.w / 2];
    const H = ft.y1 - ft.y0;
    const shape = ft.shape ?? 'plain';
    if (shape === 'stepped') {
      // Steps back toward the wall as it rises: three tiers.
      const tiers: [number, number, number][] = [
        [ft.y0, ft.y0 + H * 0.62, ft.out],
        [ft.y0 + H * 0.62, ft.y0 + H * 0.84, ft.out * 0.78],
        [ft.y0 + H * 0.84, ft.y1, ft.out * 0.56],
      ];
      for (const [ya, yc, o] of tiers) b._box(f, 'wall', u0, u1, ya, yc, -0.05, o, c, ['back']);
    } else {
      const body = shape === 'round' ? ft.out - ft.w / 2 : ft.out;
      b._box(f, 'wall', u0, u1, ft.y0, ft.y1, -0.05, body, c, ['back', ...(shape === 'round' ? ['front'] : [])]);
      if (shape === 'round') {
        // A half-round nose on the outer edge.
        const steps = 8;
        const rr = ft.w / 2;
        for (let k = 0; k < steps; k++) {
          const a = -Math.PI / 2 + (Math.PI * k) / steps;
          const z = -Math.PI / 2 + (Math.PI * (k + 1)) / steps;
          const pa: [number, number] = [ft.u + Math.sin(a) * rr, body + Math.cos(a) * rr];
          const pz: [number, number] = [ft.u + Math.sin(z) * rr, body + Math.cos(z) * rr];
          const m = (a + z) / 2;
          b._quad('wall', [P(f, pa[0], ft.y0, pa[1]), P(f, pz[0], ft.y0, pz[1]), P(f, pz[0], ft.y1, pz[1]), P(f, pa[0], ft.y1, pa[1])], D(f, Math.sin(m), 0, Math.cos(m)), [[k * 0.1, ft.y0], [(k + 1) * 0.1, ft.y0], [(k + 1) * 0.1, ft.y1], [k * 0.1, ft.y1]], c);
          b._quad('wall', [P(f, ft.u, ft.y1, body), P(f, pa[0], ft.y1, pa[1]), P(f, pz[0], ft.y1, pz[1]), P(f, ft.u, ft.y1, body)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], c);
        }
      }
    }
    if (ft.neon) {
      const nc = this.col(ft.neon, 'neon');
      const o = ft.out - 0.06;
      for (const [u, s] of [[u0 - 0.03, -1], [u1 + 0.03, 1]] as const) b._neonTube(P(f, u, ft.y0 + 0.2, o), P(f, u, ft.y1 - 0.2, o), nc, D(f, s, 0, 0));
    }
    if (ft.sign) {
      const art = this.art(ft.sign, true);
      // The flat flank the letters fit on: a stepped fin's full-depth lower tier, a round fin short of its nose.
      const flat = shape === 'round' ? ft.out - ft.w / 2 : ft.out;
      const span = shape === 'stepped' ? H * 0.62 : H;
      const wM = flat * 0.84;
      const hM = span * 0.92;
      const face = ft.signFace ?? 'flanks';
      // Letters up both flanks, each reading from its own side.
      if (face !== 'front')
        for (const s of [-1, 1] as const) {
          const u = s < 0 ? u0 - 0.012 : u1 + 0.012;
          this.b._signQuad(P(f, u, ft.y0 + span / 2, flat * 0.5), D(f, s, 0, 0), wM, art.vertical ? hM : Math.min(hM, wM * 0.3), art);
        }
      // Down the front edge, to the street: as wide as the blade (on a round nose, just proud of its crown).
      if (face !== 'flanks') {
        const o = (shape === 'stepped' ? ft.out : flat + (shape === 'round' ? ft.w / 2 : 0)) + 0.015;
        const w = ft.w * 0.94;
        this.b._signQuad(P(f, ft.u, ft.y0 + span / 2, o), D(f, 0, 0, 1), w, art.vertical ? hM : Math.min(hM, w * 0.3), art);
      }
    }
  }

  private wallSign(f: Frame, u: number, y: number, w: number, h: number, out: number, mount: 'face' | 'roof', s: SignSpec): void {
    const b = this.b;
    const art = this.art(s, false);
    const n = D(f, 0, 0, 1);
    if (mount === 'roof') {
      const base = Math.max(y, this.roof + 0.25);
      // Posts and a painted back so it reads from behind as well.
      const was = b._setDetail(true);
      for (const k of [-0.4, 0, 0.4]) b._tube('metal', P(f, u + k * w, this.deck, -0.5), P(f, u + k * w, base + h * 0.9, -0.12), 0.04, this.c.frame, 4);
      b._setDetail(was);
      b._box(f, 'paint', u - w / 2, u + w / 2, base, base + h, -0.12, -0.04, art.style === 'panel' ? lin(art.panel) : lin('#3a3a3a'), []);
      b._signQuad(P(f, u, base + h / 2, -0.035), n, w, h, art);
      return;
    }
    if (art.style === 'panel') b._box(f, 'paint', u - w / 2, u + w / 2, y, y + h, 0, out - 0.01, lin(art.panel), ['back']);
    b._signQuad(P(f, u, y + h / 2, out), n, w, h, art);
  }

  private awning(f: Frame, ft: Extract<Feature, { type: 'awning' }>): void {
    const b = this.b;
    const c = this.col(ft.colour, 'awning');
    const st = ft.stripe ? this.col(ft.stripe) : null;
    const drop = ft.drop ?? ft.out * 0.55;
    const val = 0.25;
    const width = ft.u1 - ft.u0;
    const k = st ? Math.max(1, Math.round(width / 0.45)) : 1;
    for (let i = 0; i < k; i++) {
      const u0 = ft.u0 + (i * width) / k;
      const u1 = ft.u0 + ((i + 1) * width) / k;
      const cc = st && i % 2 ? st : c;
      const pts: [V3, V3, V3, V3] = [P(f, u0, ft.y, 0.02), P(f, u1, ft.y, 0.02), P(f, u1, ft.y - drop, ft.out), P(f, u0, ft.y - drop, ft.out)];
      const slope = D(f, 0, ft.out, drop);
      const l = Math.hypot(...slope);
      const up: V3 = [slope[0] / l, slope[1] / l, slope[2] / l];
      b._quad('paint', pts, up, [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], cc);
      b._quad('paint', pts, [-up[0], -up[1], -up[2]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], shade(cc, 0.8));
      // The valance.
      b._quad('paint', [P(f, u0, ft.y - drop, ft.out), P(f, u1, ft.y - drop, ft.out), P(f, u1, ft.y - drop - val, ft.out), P(f, u0, ft.y - drop - val, ft.out)], D(f, 0, 0, 1), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], cc);
      b._quad('paint', [P(f, u0, ft.y - drop, ft.out - 0.005), P(f, u1, ft.y - drop, ft.out - 0.005), P(f, u1, ft.y - drop - val, ft.out - 0.005), P(f, u0, ft.y - drop - val, ft.out - 0.005)], D(f, 0, 0, -1), [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], shade(cc, 0.8));
    }
    // Side cheeks.
    for (const [u, s] of [[ft.u0, -1], [ft.u1, 1]] as const) {
      const tri: [V3, V3, V3] = [P(f, u, ft.y, 0.02), P(f, u, ft.y - drop, ft.out), P(f, u, ft.y - drop, 0.02)];
      b._tri3('paint', tri, D(f, s, 0, 0), [[0, 1], [1, 0], [0, 0]], c);
      b._tri3('paint', tri, D(f, -s, 0, 0), [[0, 1], [1, 0], [0, 0]], shade(c, 0.8));
    }
  }

  /**
   * A porch along edge e. `open` leaves out the side rail and trim at an end where the porch carries on (round a corner);
   * a porch with `wrap` carries itself round each rounded (or sharp) corner its run reaches and on along the next face.
   */
  private porch(e: number, f: Frame, ft: Extract<Feature, { type: 'porch' }>, open: { L?: boolean; R?: boolean } = {}): void {
    const b = this.b;
    const [ua, ub] = this.runs[e]!;
    const wrapL = !!ft.wrap && (ft.u0 ?? ua) <= ua + 0.05;
    const wrapR = !!ft.wrap && (ft.u1 ?? ub) >= ub - 0.05;
    // At a sharp corner the wrap's leg on the next face covers the corner square; here the porch stops at the wall.
    const u0 = ft.u0 ?? ua;
    const u1 = ft.u1 ?? ub;
    const openL = open.L || wrapL;
    const openR = open.R || wrapR;
    const h = ft.h ?? 0.5;
    const floor = this.col(ft.colour, 'porch');
    const side = this.c.base ?? this.c.trim;
    // The terrace: terrazzo on top, stucco round its edge.
    b._box(f, 'tile', u0, u1, h - 0.02, h, 0, ft.out, floor, ['back', 'bottom', 'left', 'right', 'front']);
    b._box(f, 'wall', u0, u1, -SINK, h - 0.02, 0, ft.out, side, ['back', 'bottom', 'top', ...(openL ? ['left'] : []), ...(openR ? ['right'] : [])]);
    b._box(f, 'wall', u0 - (openL ? 0 : 0.03), u1 + (openR ? 0 : 0.03), h - 0.06, h + 0.02, ft.out - 0.05, ft.out + 0.04, this.c.trim, ['back', 'bottom', ...(openL ? ['left'] : []), ...(openR ? ['right'] : [])]);
    const mid = (u0 + u1) / 2;
    const stepW = ft.steps ? Math.min(3.2, (u1 - u0) * 0.3) : 0;
    if (ft.steps) {
      const n = Math.max(1, Math.ceil(h / 0.17));
      const rise = h / n;
      // Treads stepping down away from the porch, each a block from the ground to its top.
      for (let k = 1; k < n; k++) {
        const top = h - k * rise;
        b._box(f, 'wall', mid - stepW / 2, mid + stepW / 2, -SINK, top - 0.02, ft.out + (k - 1) * 0.3, ft.out + k * 0.3, side, ['back', 'bottom']);
        b._box(f, 'tile', mid - stepW / 2, mid + stepW / 2, top - 0.02, top, ft.out + (k - 1) * 0.3, ft.out + k * 0.3, floor, ['back', 'bottom']);
      }
    }
    // Columns along the front, carrying the storey above.
    const cols = ft.columns ?? 0;
    for (let k = 0; k < cols; k++) {
      const u = cols === 1 ? mid : u0 + 0.4 + (k * (u1 - u0 - 0.8)) / (cols - 1);
      if (stepW && Math.abs(u - mid) < stepW / 2 + 0.2) continue;
      b._tube('wall', P(f, u, h, ft.out - 0.3), P(f, u, this.r.groundM, ft.out - 0.3), 0.17, this.c.trim, 12);
      b._box(f, 'wall', u - 0.25, u + 0.25, h, h + 0.15, ft.out - 0.55, ft.out - 0.05, this.c.trim, ['bottom']);
    }
    if (ft.rail ?? true) {
      const gaps: [number, number][] = stepW ? [[mid - stepW / 2, mid + stepW / 2]] : [];
      this.rail(f, u0 + (openL ? 0 : 0.05), u1 - (openR ? 0 : 0.05), h, ft.out - 0.08, this.c.frame, gaps);
      // The sides.
      const was = b._setDetail(true);
      for (const [u, isOpen] of [[u0 + 0.05, openL], [u1 - 0.05, openR]] as const) {
        if (isOpen) continue;
        b._tube('metal', P(f, u, h + 0.95, 0.05), P(f, u, h + 0.95, ft.out - 0.08), 0.022, this.c.frame, 5);
        b._tube('metal', P(f, u, h + 0.45, 0.05), P(f, u, h + 0.45, ft.out - 0.08), 0.015, this.c.frame, 4);
      }
      b._setDetail(was);
    }
    // Café tables with two chairs each (simple: real café furniture can replace them), some under an umbrella.
    const tables = ft.cafe ?? 0;
    const shades = Math.min(tables, ft.umbrellas ?? 0);
    if (tables > 0 && ft.out > 1.6) {
      const usable = (u1 - u0 - 1.2) / tables;
      for (let k = 0; k < tables; k++) {
        const u = u0 + 0.6 + usable * (k + 0.5);
        if (stepW && Math.abs(u - mid) < stepW / 2 + 0.5) continue;
        const o = ft.out * 0.5;
        this.cafeTable(f, u, o, h);
        // Umbrellas over every (tables / umbrellas)-th table, sized to the porch (under the storey above).
        if (shades && Math.floor(((k + 1) * shades) / tables) > Math.floor((k * shades) / tables)) {
          const r = Math.min(1.35, ft.out * 0.5 - 0.15, usable * 0.55);
          const pole = Math.min(2.3, this.r.groundM - h - 0.55);
          if (r > 0.5 && pole > 1.7) this.umbrella(P(f, u, h, o), r, pole, this.col(ft.umbrella, 'awning'), null, f.ux, f.uz);
        }
      }
    }
    // The porch ceiling's glow at night.
    if (this.r.groundUse) b._spot(P(f, mid, h + 0.02, ft.out / 2), D(f, (u1 - u0) / 2, 0, 0), D(f, 0, 0, ft.out / 2 + 0.5), [0, 1, 0], shade(lin('#ffc47a'), 0.28));
    if (ft.wrap && !open.L && !open.R) {
      if (wrapL) this.porchWrap(e, 'L', ft);
      if (wrapR) this.porchWrap(e, 'R', ft);
    }
  }

  /** A café table with a chair each side (along u), standing on y = h at (u, o) in frame f (detail). */
  private cafeTable(f: Frame, u: number, o: number, h: number): void {
    const b = this.b;
    const was = b._setDetail(true);
    this.disc(P(f, u, h + 0.74, o), 0.36, 0.03, lin('#f2efe8'));
    b._tube('metal', P(f, u, h, o), P(f, u, h + 0.73, o), 0.03, lin('#2b2b2b'), 5);
    for (const s of [-1, 1] as const) {
      const cu = u + s * 0.62;
      b._box(f, 'paint', cu - 0.21, cu + 0.21, h + 0.44, h + 0.48, o - 0.21, o + 0.21, lin('#2f2a26'), []);
      b._box(f, 'paint', s < 0 ? cu - 0.21 : cu + 0.17, s < 0 ? cu - 0.17 : cu + 0.21, h + 0.48, h + 0.92, o - 0.21, o + 0.21, lin('#2f2a26'), []);
      for (const [du, dO] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) b._box(f, 'metal', cu + du - 0.015, cu + du + 0.015, h, h + 0.44, o + dO - 0.015, o + dO + 0.015, lin('#2b2b2b'), ['top', 'bottom', 'back']);
    }
    b._setDetail(was);
  }

  /** Carries a wrapping porch round edge e's end: an arc sector round a rounded corner, then a leg on the next face. */
  private porchWrap(e: number, end: 'L' | 'R', ft: Extract<Feature, { type: 'porch' }>): void {
    const b = this.b;
    const h = ft.h ?? 0.5;
    const floor = this.col(ft.colour, 'porch');
    const side = this.c.base ?? this.c.trim;
    const arc = this.arcAt(e, end);
    let left = ft.wrap ?? 0;
    if (arc) {
      const segs = 12;
      const at = (t: number, rad: number, yy: number): V3 => [arc.cx + Math.cos(t) * rad, this.y0 + yy, arc.cz + Math.sin(t) * rad];
      const ro = arc.r + ft.out;
      const ri = arc.r - 0.02;
      const railR = ro - 0.08;
      const was = b._setDetail(true);
      for (let k = 0; k < segs; k++) {
        const t0 = arc.a0 + ((arc.a1 - arc.a0) * k) / segs;
        const t1 = arc.a0 + ((arc.a1 - arc.a0) * (k + 1)) / segs;
        const tm = (t0 + t1) / 2;
        const nOut: V3 = [Math.cos(tm), 0, Math.sin(tm)];
        b._setDetail(false);
        b._quad('tile', [at(t0, ri, h), at(t1, ri, h), at(t1, ro, h), at(t0, ro, h)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], floor);
        b._quad('wall', [at(t0, ro, -SINK), at(t1, ro, -SINK), at(t1, ro, h - 0.02), at(t0, ro, h - 0.02)], nOut, [[0, 0], [1, 0], [1, h], [0, h]], side);
        // The trim lip round the edge.
        b._quad('wall', [at(t0, ro - 0.05, h + 0.02), at(t1, ro - 0.05, h + 0.02), at(t1, ro + 0.04, h + 0.02), at(t0, ro + 0.04, h + 0.02)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], this.c.trim);
        b._quad('wall', [at(t0, ro + 0.04, h - 0.06), at(t1, ro + 0.04, h - 0.06), at(t1, ro + 0.04, h + 0.02), at(t0, ro + 0.04, h + 0.02)], nOut, [[0, 0], [1, 0], [1, 0.08], [0, 0.08]], this.c.trim);
        if (ft.rail ?? true) {
          b._setDetail(true);
          b._tube('metal', at(t0, railR, h + 0.95), at(t1, railR, h + 0.95), 0.024, this.c.frame, 6);
          b._tube('metal', at(t0, railR, h + 0.45), at(t1, railR, h + 0.45), 0.016, this.c.frame, 4);
          if (k % 3 === 0) b._tube('metal', at(t0, railR, h), at(t0, railR, h + 0.95), 0.02, this.c.frame, 4);
        }
      }
      b._setDetail(was);
      left -= Math.abs(arc.a1 - arc.a0) * arc.r;
    }
    if (left <= 0.3) return;
    // The leg on the next face, from the shared corner (past it by the porch's depth at a sharp corner, to fill the
    // corner square).
    const n = this.n;
    const vertex = (this.uStart[e] === 0) === (end === 'L') ? e : (e + 1) % n;
    const other = vertex === e ? (e - 1 + n) % n : (e + 1) % n;
    const [oa, ob] = this.runs[other]!;
    const fromLeft = this.uAtVertex(other, vertex) === 0;
    const past = arc ? 0 : ft.out;
    const leg: Extract<Feature, { type: 'porch' }> = {
      ...ft,
      u0: fromLeft ? oa - past : Math.max(oa, ob - left),
      u1: fromLeft ? Math.min(ob, oa + left) : ob + past,
      steps: false,
      columns: 0,
      cafe: Math.floor(left / 3.2),
      umbrellas: Math.min(ft.umbrellas ?? 0, Math.floor(left / 6.4)),
      wrap: 0,
    };
    this.porch(other, this.frame(other), leg, fromLeft ? { L: true } : { R: true });
  }

  /**
   * A café or pool umbrella standing at `base` (world): a pole `pole` tall, an eight-panel canopy `r` across its
   * rim, with a short valance; panels alternate `stripe` if given. `ux, uz` square it to a face.
   */
  private umbrella(base: V3, r: number, pole: number, c: Rgb, stripe: Rgb | null, ux = 1, uz = 0): void {
    const b = this.b;
    const panels = 8;
    const rim = base[1] + pole;
    const apex: V3 = [base[0], rim + r * 0.32, base[2]];
    const yaw = Math.atan2(uz, ux) + Math.PI / panels;
    const pt = (k: number, rad: number, y: number): V3 => [base[0] + Math.cos(yaw + (k / panels) * Math.PI * 2) * rad, y, base[2] + Math.sin(yaw + (k / panels) * Math.PI * 2) * rad];
    for (let k = 0; k < panels; k++) {
      const cc = stripe && k % 2 ? stripe : c;
      const [a, z] = [pt(k, r, rim), pt(k + 1, r, rim)];
      const nUp = cross(sub(z, apex), sub(a, apex));
      const l = Math.hypot(...nUp) || 1;
      const n: V3 = [nUp[0] / l, nUp[1] / l, nUp[2] / l];
      const up: V3 = n[1] > 0 ? n : [-n[0], -n[1], -n[2]];
      b._tri3('paint', [apex, a, z], up, [[0.5, 1], [0, 0], [1, 0]], cc);
      b._tri3('paint', [apex, z, a], [-up[0], -up[1], -up[2]], [[0.5, 1], [1, 0], [0, 0]], cc);
      // The valance: a short skirt round the rim.
      const [a2, z2] = [pt(k, r, rim - 0.14), pt(k + 1, r, rim - 0.14)];
      const m = (k + 0.5) / panels;
      const nOut: V3 = [Math.cos(yaw + m * Math.PI * 2), 0, Math.sin(yaw + m * Math.PI * 2)];
      b._quad('paint', [a2, z2, z, a], nOut, [[0, 0], [1, 0], [1, 1], [0, 1]], cc);
      b._quad('paint', [a, z, z2, a2], [-nOut[0], 0, -nOut[2]], [[0, 0], [1, 0], [1, 1], [0, 1]], shade(cc, 0.8));
    }
    const was = b._setDetail(true);
    b._tube('metal', base, [apex[0], apex[1] + 0.12, apex[2]], 0.025, lin('#e8e6e0'), 5);
    b._wbox('metal', base[0], base[1], base[2], 0.22, 0.06, 0.22, yaw, lin('#3a3a3a'));
    b._setDetail(was);
  }

  /** A decorative metal disc on the wall (u, y the centre), proud 5 cm, inside a raised stucco trim ring. */
  private disc3(f: Frame, cu: number, cy: number, rr: number, c: Rgb): void {
    const b = this.b;
    const steps = 16;
    const n = D(f, 0, 0, 1);
    const ro = rr + 0.09;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const z = ((k + 1) / steps) * Math.PI * 2;
      const pt = (t: number, r: number): [number, number] => [cu + Math.cos(t) * r, cy + Math.sin(t) * r];
      const [pa, pz, ta, tz] = [pt(a, rr), pt(z, rr), pt(a, ro), pt(z, ro)];
      b._tri3('metal', [P(f, cu, cy, 0.06), P(f, pa[0], pa[1], 0.05), P(f, pz[0], pz[1], 0.05)], n, [[cu, cy], pa, pz], c);
      const nm = (a + z) / 2;
      b._quad('metal', [P(f, pa[0], pa[1], 0), P(f, pz[0], pz[1], 0), P(f, pz[0], pz[1], 0.05), P(f, pa[0], pa[1], 0.05)], D(f, Math.cos(nm), Math.sin(nm), 0), [[0, 0], [1, 0], [1, 1], [0, 1]], shade(c, 0.85));
      b._quad('wall', [P(f, pa[0], pa[1], 0.035), P(f, pz[0], pz[1], 0.035), P(f, tz[0], tz[1], 0.035), P(f, ta[0], ta[1], 0.035)], n, [pa, pz, tz, ta], this.c.trim);
      b._quad('wall', [P(f, ta[0], ta[1], 0), P(f, tz[0], tz[1], 0), P(f, tz[0], tz[1], 0.035), P(f, ta[0], ta[1], 0.035)], D(f, Math.cos(nm), Math.sin(nm), 0), [[0, 0], [1, 0], [1, 1], [0, 1]], this.c.trim);
    }
  }

  /** A flat disc (table top), facing up, with a thin edge. */
  private disc(c: V3, rr: number, t: number, col: Rgb): void {
    const steps = 10;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const z = ((k + 1) / steps) * Math.PI * 2;
      const pa: V3 = [c[0] + Math.cos(a) * rr, c[1], c[2] + Math.sin(a) * rr];
      const pz: V3 = [c[0] + Math.cos(z) * rr, c[1], c[2] + Math.sin(z) * rr];
      this.b._tri3('paint', [c, pa, pz], [0, 1, 0], [[0, 0], [1, 0], [0, 1]], col);
      const m = (a + z) / 2;
      this.b._quad('paint', [pa, pz, [pz[0], pz[1] - t, pz[2]], [pa[0], pa[1] - t, pa[2]]], [Math.cos(m), 0, Math.sin(m)], [[0, 0], [1, 0], [1, 1], [0, 1]], col);
    }
  }

  /** A tubular rail: posts every ~1.5 m, a top rail and a mid rail, standing on y; `gaps` left open (steps). */
  private rail(f: Frame, u0: number, u1: number, y: number, o: number, c: Rgb, gaps: [number, number][]): void {
    const b = this.b;
    const was = b._setDetail(true);
    const runs: [number, number][] = [];
    let u = u0;
    for (const [g0, g1] of [...gaps].sort((a, z) => a[0] - z[0])) {
      if (g0 > u) runs.push([u, g0]);
      u = Math.max(u, g1);
    }
    if (u1 > u) runs.push([u, u1]);
    for (const [a, z] of runs) {
      if (z - a < 0.1) continue;
      b._tube('metal', P(f, a, y + 0.95, o), P(f, z, y + 0.95, o), 0.024, c, 6);
      b._tube('metal', P(f, a, y + 0.45, o), P(f, z, y + 0.45, o), 0.016, c, 4);
      const k = Math.max(1, Math.round((z - a) / 1.5));
      for (let i = 0; i <= k; i++) b._tube('metal', P(f, a + ((z - a) * i) / k, y, o), P(f, a + ((z - a) * i) / k, y + 0.95, o), 0.02, c, 4);
    }
    b._setDetail(was);
  }

  // --- Site ---------------------------------------------------------------------------------------------------------

  private buildSite(it: SiteItem): void {
    const b = this.b;
    const y = this.y0;
    switch (it.type) {
      case 'deck': {
        const h = it.h ?? 0.3;
        const pools = (this.r.site ?? []).filter((p): p is Extract<SiteItem, { type: 'pool' }> => p.type === 'pool' && pointIn(it.outline, ...centroid(p.outline)));
        this.slabPoly(it.outline, h, this.col(it.colour, 'porch'), pools.map((p) => p.outline));
        break;
      }
      case 'pool': {
        const deck = (this.r.site ?? []).find((d): d is Extract<SiteItem, { type: 'deck' }> => d.type === 'deck' && pointIn(d.outline, ...centroid(it.outline)));
        const rim = deck ? (deck.h ?? 0.3) : 0.5;
        const coping = this.col(it.coping, 'trim');
        const tile = lin('#7fc4d2');
        const floor = Math.max(0.04, rim - 1.3);
        const water = rim - 0.14;
        const ring = it.outline;
        const m = ring.length;
        const cx = centroid(ring);
        for (let i = 0; i < m; i++) {
          const a = ring[i]!;
          const c = ring[(i + 1) % m]!;
          // Inner wall faces the pool's centre.
          const mx = (a[0] + c[0]) / 2;
          const mz = (a[1] + c[1]) / 2;
          let nx = -(c[1] - a[1]);
          let nz = c[0] - a[0];
          if (nx * (cx[0] - mx) + nz * (cx[1] - mz) < 0) {
            nx = -nx;
            nz = -nz;
          }
          const l = Math.hypot(nx, nz) || 1;
          const nn: V3 = [nx / l, 0, nz / l];
          b._quad('tile', [[a[0], y + floor, a[1]], [c[0], y + floor, c[1]], [c[0], y + rim, c[1]], [a[0], y + rim, a[1]]], nn, [[0, floor], [1, floor], [1, rim], [0, rim]], tile);
          // The coping: a kerb on the rim.
          const out: V3 = [-nn[0] * 0.35, 0, -nn[2] * 0.35];
          b._quad('tile', [[a[0], y + rim + 0.05, a[1]], [c[0], y + rim + 0.05, c[1]], [c[0] + out[0], y + rim + 0.05, c[1] + out[2]], [a[0] + out[0], y + rim + 0.05, a[1] + out[2]]], [0, 1, 0], [[a[0], a[1]], [c[0], c[1]], [c[0] + out[0], c[1] + out[2]], [a[0] + out[0], a[1] + out[2]]], coping);
          b._quad('tile', [[a[0], y + rim - 0.06, a[1]], [c[0], y + rim - 0.06, c[1]], [c[0], y + rim + 0.05, c[1]], [a[0], y + rim + 0.05, a[1]]], nn, [[0, 0], [1, 0], [1, 0.1], [0, 0.1]], coping);
          if (!deck) b._quad('wall', [[a[0] + out[0], y - SINK, a[1] + out[2]], [c[0] + out[0], y - SINK, c[1] + out[2]], [c[0] + out[0], y + rim + 0.05, c[1] + out[2]], [a[0] + out[0], y + rim + 0.05, a[1] + out[2]]], [-nn[0], 0, -nn[2]], [[0, 0], [1, 0], [1, rim], [0, rim]], this.c.base ?? this.c.trim);
        }
        const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
        for (const t of tris) {
      const [i, j, k] = t as [number, number, number];
          const pts = [ring[i]!, ring[j]!, ring[k]!];
          b._tri3('tile', pts.map(([x, z]): V3 => [x, y + floor, z]) as [V3, V3, V3], [0, 1, 0], pts.map(([x, z]): [number, number] => [x, z]), tile);
          b._tri3('water', pts.map(([x, z]): V3 => [x, y + water, z]) as [V3, V3, V3], [0, 1, 0], pts.map(([x, z]): [number, number] => [x, z]), [1, 1, 1]);
        }
        break;
      }
      case 'bar': {
        const c = this.col(it.colour, 'accent');
        const hw = it.w / 2;
        const hd = it.d / 2;
        if (it.front === 'glassblock') this.glassBlockBox(it.x, y - SINK, it.z, hw, 1.1 + SINK, hd, it.yaw);
        else b._wbox('wall', it.x, y - SINK, it.z, hw, 1.1 + SINK, hd, it.yaw, c);
        b._wbox('tile', it.x, y + 1.1, it.z, hw + 0.15, 0.06, hd + 0.15, it.yaw, lin('#2c2a28'), []);
        if (it.neon) {
          const nc = this.col(it.neon, 'neon');
          const cy = Math.cos(it.yaw);
          const sy = Math.sin(it.yaw);
          const pt = (u: number, o: number, yy: number): V3 => [it.x + cy * u + sy * o, y + yy, it.z - sy * u + cy * o];
          const corners: [number, number][] = [[-hw - 0.16, -hd - 0.16], [hw + 0.16, -hd - 0.16], [hw + 0.16, hd + 0.16], [-hw - 0.16, hd + 0.16]];
          for (let k = 0; k < 4; k++) {
            const [a0, a1] = corners[k]!;
            const [z0, z1] = corners[(k + 1) % 4]!;
            const mid: V3 = [(a0 + z0) / 2, 0, (a1 + z1) / 2];
            const l = Math.hypot(mid[0], mid[2]) || 1;
            b._neonTube(pt(a0, a1, 1.08), pt(z0, z1, 1.08), nc, [(cy * mid[0] + sy * mid[2]) / l, 0, (-sy * mid[0] + cy * mid[2]) / l]);
          }
        }
        b._spot([it.x, y + 0.03, it.z], [hw + 1.5, 0, 0], [0, 0, hd + 1.5], [0, 1, 0], shade(lin('#ffb86b'), 0.3));
        break;
      }
      case 'palm': {
        const base = this.siteBase(it.x, it.z);
        this.b.palms.push({ x: it.x, y: y + base, z: it.z, h: it.h ?? 9, yaw: it.yaw ?? (hashString(`${this.r.buildingId}:${it.x},${it.z}`) % 628) / 100 });
        // A planter kerb round its foot.
        b._wbox('wall', it.x, y + base - 0.05, it.z, 0.55, 0.3, 0.55, 0, this.c.trim);
        break;
      }
      case 'umbrella': {
        const base = this.siteBase(it.x, it.z);
        const yaw = it.yaw ?? 0;
        const [ux, uz] = [Math.cos(yaw), -Math.sin(yaw)];
        this.umbrella([it.x, y + base, it.z], it.r ?? 1.3, it.h ?? 2.4, this.col(it.colour, 'awning'), it.stripe ? this.col(it.stripe) : null, ux, uz);
        if (it.table) this.cafeTable({ ox: it.x, oy: y + base, oz: it.z, ux, uz, nx: -uz, nz: ux }, 0, 0, 0);
        break;
      }
      case 'canopy': {
        const [cx, cz] = centroid(it.outline);
        const base = y + this.siteBase(cx, cz);
        const t = it.thick ?? 0.22;
        this.slabPoly(it.outline, base - y + it.h + t, this.col(it.colour, 'awning'), [], { from: base - y + it.h, slot: 'paint', edge: this.col(it.colour, 'awning'), under: true });
        // Posts at its corners, a little in.
        const inner = it.outline.length >= 3 ? insetRing(it.outline, 0.2) : it.outline;
        for (const [px, pz] of inner) this.b._tube('metal', [px, base, pz], [px, base + it.h, pz], 0.05, lin('#d9d6cf'), 6);
        break;
      }
      case 'wall': {
        const c = this.col(it.colour, 'wall');
        for (let i = 0; i + 1 < it.points.length; i++) {
          const [ax, az] = it.points[i]!;
          const [cx, cz] = it.points[i + 1]!;
          const len = Math.hypot(cx - ax, cz - az);
          if (len < 0.05) continue;
          const yaw = Math.atan2(-(cz - az), cx - ax);
          b._wbox('wall', (ax + cx) / 2, y - SINK, (az + cz) / 2, len / 2 + 0.12, it.h + SINK, 0.12, yaw, c);
          b._wbox('wall', (ax + cx) / 2, y + it.h, (az + cz) / 2, len / 2 + 0.16, 0.08, 0.17, yaw, this.c.trim);
        }
        break;
      }
    }
  }

  /**
   * A raised slab on a polygon (decks), top in tile, edge in stucco, holes cut for pools. `o` makes it a floating slab
   * from `from` up to h (a canopy roof) in `slot`, its edge in `edge`, with an underside.
   */
  private slabPoly(ring: [number, number][], h: number, top: Rgb, holes: [number, number][][], o?: { from: number; slot: DecoSlot; edge: Rgb; under: boolean }): void {
    const b = this.b;
    const y = this.y0;
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const hv = holes.map((hl) => hl.map(([x, z]) => new THREE.Vector2(x, z)));
    const all = [...ring, ...holes.flat()];
    for (const t of THREE.ShapeUtils.triangulateShape(contour, hv)) {
      const [i, j, k] = t as [number, number, number];
      const pts = [all[i]!, all[j]!, all[k]!];
      b._tri3(o?.slot ?? 'tile', pts.map(([x, z]): V3 => [x, y + h, z]) as [V3, V3, V3], [0, 1, 0], pts.map(([x, z]): [number, number] => [x, z]), top);
      if (o?.under) b._tri3(o.slot, pts.map(([x, z]): V3 => [x, y + o.from, z]) as [V3, V3, V3], [0, -1, 0], pts.map(([x, z]): [number, number] => [x, z]), top);
    }
    const c = centroid(ring);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const d = ring[(i + 1) % ring.length]!;
      let nx = d[1] - a[1];
      let nz = -(d[0] - a[0]);
      if (nx * ((a[0] + d[0]) / 2 - c[0]) + nz * ((a[1] + d[1]) / 2 - c[1]) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const l = Math.hypot(nx, nz) || 1;
      const lo = o ? o.from : -SINK;
      b._quad(o?.slot ?? 'wall', [[a[0], y + lo, a[1]], [d[0], y + lo, d[1]], [d[0], y + h, d[1]], [a[0], y + h, a[1]]], [nx / l, 0, nz / l], [[0, 0], [1, 0], [1, h], [0, h]], o?.edge ?? this.c.base ?? this.c.trim);
    }
  }

  /** The height of the deck under a site point (0 off every deck). */
  private siteBase(x: number, z: number): number {
    const deck = (this.r.site ?? []).find((d): d is Extract<SiteItem, { type: 'deck' }> => d.type === 'deck' && pointIn(d.outline, x, z));
    return deck ? (deck.h ?? 0.3) : 0;
  }

  /**
   * A box (world: centre, half sizes on its yawed axes, as wbox) whose sides are lit glass block: pale panes lit from
   * within at night, white mortar lines every 0.25 m, a stucco plinth and the counter over it.
   */
  private glassBlockBox(x: number, y0: number, z: number, hw: number, h: number, hd: number, yaw: number): void {
    const b = this.b;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const pt = (u: number, yy: number, o: number): V3 => [x + cy * u + sy * o, y0 + yy, z - sy * u + cy * o];
    const tint = lin('#cfe3df');
    const mortar = lin('#eef0ea');
    const plinth = 0.12 + SINK;
    b._wbox('wall', x, y0, z, hw, plinth, hd, yaw, this.c.base ?? this.c.trim);
    const sides: [number, number, number, number, number, number][] = [
      // u0, o0, u1, o1 (the side's run, left to right seen from outside), outward normal (local u, o)
      [-hw, hd, hw, hd, 0, 1],
      [hw, -hd, -hw, -hd, 0, -1],
      [hw, hd, hw, -hd, 1, 0],
      [-hw, -hd, -hw, hd, -1, 0],
    ];
    for (const [ua, oa, uc, oc, nu, no] of sides) {
      const n: V3 = [cy * nu + sy * no, 0, -sy * nu + cy * no];
      const len = Math.hypot(uc - ua, oc - oa);
      const [ya, yc] = [plinth, h];
      const lit = 0.8;
      const cols: Rgb[] = [[lit, 0, 0], [lit, 0, 1], [lit, 1, 1], [lit, 1, 0]];
      b._quad('glass', [pt(ua, ya, oa), pt(uc, ya, oc), pt(uc, yc, oc), pt(ua, yc, oa)], n, [[0, ya], [len, ya], [len, yc], [0, yc]], [lit, 0, 0], tint, cols);
      const was = b._setDetail(true);
      const k = Math.max(1, Math.round(len / 0.25));
      const off: V3 = [n[0] * 0.012, 0, n[2] * 0.012];
      const lerp = (t: number, yy: number): V3 => {
        const p = pt(ua + (uc - ua) * t, yy, oa + (oc - oa) * t);
        return [p[0] + off[0], p[1], p[2] + off[2]];
      };
      for (let i = 1; i < k; i++) b._tube('metal', lerp(i / k, ya), lerp(i / k, yc), 0.012, mortar, 3);
      for (let yy = ya + 0.25; yy < yc - 0.05; yy += 0.25) b._tube('metal', lerp(0, yy), lerp(1, yy), 0.012, mortar, 3);
      b._setDetail(was);
    }
  }
}

/**
 * Channel letters' face by day when a sign names none: a deep shade of the neon's own colour (enamelled metal letters
 * read on a pale wall, where a pale tube alone vanished by day); on a panel, a pale tint of it (letters on a dark
 * ground); unlit painted lettering is its colour.
 */
export function defaultDayPaint(neon: string, style: 'letters' | 'panel', glow: number): string {
  if (glow <= 0) return neon;
  const n = parseInt(neon.slice(1), 16);
  const [to, k] = style === 'panel' ? [0xf4f1ea, 0.55] : [0x1d2a33, 0.58];
  const mixc = (sh: number) => Math.round(((n >> sh) & 255) * (1 - k) + ((to >> sh) & 255) * k);
  return `#${((mixc(16) << 16) | (mixc(8) << 8) | mixc(0)).toString(16).padStart(6, '0')}`;
}

function centroid(ring: readonly (readonly [number, number])[]): [number, number] {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p[0];
    z += p[1];
  }
  return [x / ring.length, z / ring.length];
}

/** A ring moved toward its centroid by d (posts set in from a canopy's edge; a convex-ish ring is enough). */
function insetRing(ring: readonly (readonly [number, number])[], d: number): [number, number][] {
  const [cx, cz] = centroid(ring);
  return ring.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz) || 1;
    const k = Math.max(0, l - d) / l;
    return [cx + (x - cx) * k, cz + (z - cz) * k];
  });
}

/** Point in polygon (even-odd). */
export function pointIn(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The face a hero's camera presets frame: the one looking nearest east (toward Ocean Drive and the sea). */
export function frontFace(outline: readonly (readonly [number, number])[], toward = 90): FaceFrame {
  const frames = faceFrames(outline);
  const off = (f: FaceFrame) => Math.abs(((f.facing - toward + 540) % 360) - 180);
  // Among faces within 35 degrees of the target, the longest; otherwise the nearest in direction.
  const near = frames.filter((f) => off(f) < 35);
  if (near.length) return near.reduce((a, b) => (b.length > a.length ? b : a));
  return frames.reduce((a, b) => (off(b) < off(a) ? b : a));
}

/** Convenience: build a single hero (tests and tools). */
export function buildDeco(r: FacadeRecord, outline: readonly (readonly [number, number])[], opts: DecoOptions = {}): Map<DecoSlot, DecoPart> {
  const b = new DecoBuilder();
  b.add(r, outline, opts);
  return b.finish();
}
