import { createRng, type BlockLayout, type Footprint } from '@game/shared';

/**
 * Turns a building footprint from the layout into kit piece placements. Pure and deterministic
 * (seeded by building id), so every client builds the same city, and testable without a GPU.
 * The grid numbers mirror tools/assets/src/kit.ts.
 */
export const MODULE = 3;
export const FLOOR = 3.5;
export const GROUND = 4.5;
export const PARAPET = 1.2;
const MIN_FLOOR = 3.1;
const MAX_FLOOR = 3.9;

export type Style = 'cafe' | 'deco' | 'balcony' | 'glass' | 'shops';

export interface Placement {
  piece: string;
  /** Where the piece's origin lands, and its rotation about +Y (local +X turns to the facade direction). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Per-axis stretch so the grid fits the footprint exactly (always close to 1). */
  sx: number;
  sy: number;
  sz: number;
  /** Added to the piece's metre UVs so textures run on across modules and floors. */
  u: number;
  v: number;
  /** sRGB hex tints: stucco takes `tint`, awnings take `accent`. */
  tint: number;
  accent: number;
  /** 0 = dark at night, otherwise how bright this window glows. */
  lit: number;
  /** Interior dressing, which is never part of a destruction chunk. */
  interior?: boolean;
}

/** Miami Beach deco pastels. */
const PASTELS = [0xf4c9c4, 0xc3e5d8, 0xf6dcb4, 0xf3eee2, 0xc8ddef, 0xf3e5a8, 0xe6d5ec];
const ACCENTS = [0x2f7f73, 0xd2574a, 0x26476e, 0xe0a33a];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function styleFor(b: Footprint): Style {
  if (b.id === 'cafe') return 'cafe';
  if (b.id.startsWith('tower') || b.h >= 33) return 'glass';
  if (b.id.startsWith('apartments')) return 'balcony';
  if (b.id.startsWith('shops') || b.h <= 10) return 'shops';
  return (['deco', 'balcony', 'deco'] as const)[hash(b.id) % 3]!;
}

interface Side {
  /** Facade start corner, direction along it, outward normal. */
  ox: number;
  oz: number;
  dx: number;
  dz: number;
  length: number;
  street: boolean;
}

/** The four facades, each running so that direction x up = outward normal (a proper rotation). */
function sides(b: Footprint, layout: BlockLayout): Side[] {
  const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
  const faces = (nx: number, nz: number): boolean =>
    layout.roads.some((r) => {
      if (nx !== 0 && r.axis === 'ns') return nx > 0 ? r.at > x1 && r.at - x1 < 16 : r.at < x0 && x0 - r.at < 16;
      if (nz !== 0 && r.axis === 'ew') return nz > 0 ? r.at > z1 && r.at - z1 < 16 : r.at < z0 && z0 - r.at < 16;
      return false;
    });
  return [
    { ox: x1, oz: z0, dx: -1, dz: 0, length: b.w, street: faces(0, -1) },
    { ox: x1, oz: z1, dx: 0, dz: -1, length: b.d, street: faces(1, 0) },
    { ox: x0, oz: z1, dx: 1, dz: 0, length: b.w, street: faces(0, 1) },
    { ox: x0, oz: z0, dx: 0, dz: 1, length: b.d, street: faces(-1, 0) },
  ];
}

export interface Storeys {
  ground: number;
  floors: number;
  floorHeight: number;
  parapet: number;
  roof: number;
}

/** Splits a roof height into a ground floor, upper floors on the grid, and a parapet that takes the rest. */
export function storeys(h: number): Storeys {
  const ground = Math.min(GROUND, h - 1);
  const avail = h - ground - PARAPET;
  let floors = Math.max(0, Math.round(avail / FLOOR));
  let floorHeight = floors ? Math.min(MAX_FLOOR, Math.max(MIN_FLOOR, avail / floors)) : FLOOR;
  if (floors && ground + floors * floorHeight > h - 0.6) {
    floors -= 1;
    floorHeight = floors ? Math.min(MAX_FLOOR, Math.max(MIN_FLOOR, avail / floors)) : FLOOR;
  }
  const roof = ground + floors * floorHeight;
  return { ground, floors, floorHeight, parapet: h - roof, roof };
}

export function planBuilding(b: Footprint, layout: BlockLayout): Placement[] {
  const style = styleFor(b);
  const rng = createRng(hash(b.id));
  const tint = style === 'glass' ? 0xe9e6df : style === 'cafe' ? 0xf4c9c4 : PASTELS[hash(b.id) % PASTELS.length]!;
  const accent = style === 'cafe' ? 0x2f7f73 : ACCENTS[hash(b.id + 'a') % ACCENTS.length]!;
  const s = storeys(b.h);
  const out: Placement[] = [];
  const litChance = style === 'glass' ? 0.55 : 0.4;
  const lit = () => (rng.next() < litChance ? 0.55 + rng.next() * 0.45 : 0);

  for (const side of sides(b, layout)) {
    const yaw = Math.atan2(-side.dz, side.dx);
    const n = Math.max(1, Math.round(side.length / MODULE));
    const sx = side.length / n / MODULE;
    const at = (along: number, y: number) => ({ x: side.ox + side.dx * along, y, z: side.oz + side.dz * along });
    const put = (piece: string, i: number, y: number, sy: number, extra: Partial<Placement> = {}, along = i * MODULE * sx) => {
      out.push({ piece, ...at(along, y), yaw, sx, sy, sz: 1, u: i * MODULE, v: y, tint, accent, lit: 0, ...extra });
    };
    const mid = Math.floor(n / 2);

    // Ground floor.
    const gsy = s.ground / GROUND;
    for (let i = 0; i < n; i++) {
      let piece: string;
      if (side.street && (style === 'cafe' || style === 'shops' || style === 'glass' || style === 'deco')) {
        const door = style === 'cafe' ? i === 0 : i % 3 === 1;
        piece = door ? 'ground-storefront-door' : 'ground-storefront';
      } else if (side.street) {
        piece = i === mid ? 'ground-door' : 'ground-window';
      } else {
        piece = i % 2 ? 'ground-window' : 'ground-wall';
      }
      put(piece, i, 0, gsy, { lit: piece === 'ground-wall' ? 0 : lit() });
      if (side.street && (style === 'cafe' || style === 'shops') && piece.startsWith('ground-storefront')) put('awning', i, 3.45 * gsy, 1, { lit: 0 });
    }
    put('corner-ground', 0, 0, gsy, {}, 0);
    for (let i = 0; i < n; i++) put('band', i, s.ground, 1);

    // Upper floors.
    const fsy = s.floorHeight / FLOOR;
    const fin = style === 'deco' && side.street && n >= 3;
    for (let f = 0; f < s.floors; f++) {
      const y = s.ground + f * s.floorHeight;
      for (let i = 0; i < n; i++) {
        let piece: string;
        switch (style) {
          case 'glass':
            piece = 'wall-curtain';
            break;
          case 'balcony':
            piece = i % 2 === 1 ? 'wall-balcony' : 'wall-window';
            break;
          case 'shops':
            piece = 'wall-window-wide';
            break;
          default:
            if (fin && i === mid) piece = 'wall-plain';
            else if (i === 0 || i === n - 1) piece = f % 2 ? 'wall-porthole' : 'wall-window';
            else piece = 'wall-window-eyebrow';
        }
        put(piece, i, y, fsy, { lit: piece === 'wall-plain' ? 0 : lit() });
        if (style === 'glass' && i > 0) put('pilaster', i, y, fsy, {}, i * MODULE * sx);
        if (f > 0 && style !== 'glass') put('band', i, y, 1);
      }
      if (fin) put('fin', mid, y, fsy, { lit: 0 }, (mid + 0.5) * MODULE * sx);
      put('corner', 0, y, fsy, {}, 0);
    }

    // Parapet.
    const psy = s.parapet / PARAPET;
    for (let i = 0; i < n; i++) {
      const deco = side.street && i === mid && (style === 'deco' || style === 'shops' || style === 'cafe') && !fin;
      put(deco ? 'parapet-deco' : 'parapet', i, s.roof, psy);
    }
    if (fin) put('fin-top', mid, s.roof, psy, {}, (mid + 0.5) * MODULE * sx);
  }

  // Roof slab on the grid, then rooftop units clear of the parapet.
  const nx = Math.max(1, Math.round(b.w / MODULE));
  const nz = Math.max(1, Math.round(b.d / MODULE));
  const rsx = b.w / nx / MODULE;
  const rsz = b.d / nz / MODULE;
  const x0 = b.x - b.w / 2;
  const z0 = b.z - b.d / 2;
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const x = x0 + i * MODULE * rsx;
      const z = z0 + (k + 1) * MODULE * rsz;
      out.push({ piece: 'roof', x, y: s.roof, z, yaw: 0, sx: rsx, sy: 1, sz: rsz, u: i * MODULE, v: k * MODULE, tint, accent, lit: 0 });
      if (style === 'cafe') out.push({ piece: 'interior-floor', x, y: 0, z, yaw: 0, sx: rsx, sy: 1, sz: rsz, u: i * MODULE, v: k * MODULE, tint, accent, lit: 0, interior: true });
    }
  }
  if (style === 'cafe') {
    // A counter along the back of the café, facing the street corner.
    const base = { sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint, accent, lit: 0 };
    // Counter along the back wall (turned to face the street), shelving behind it.
    out.push({ ...base, piece: 'interior-counter', x: x0 + b.w - 4, y: 0, z: z0 + b.d - 2.5, yaw: Math.PI, sx: 2, interior: true });
    // Bistro tables along the street windows on the two street sides.
    const streetZ = sides(b, layout)[0]!.street;
    const streetX = sides(b, layout)[1]!.street;
    const tables: [number, number][] = [];
    if (streetZ) for (let x = x0 + 2.5; x < x0 + b.w - 4; x += 3) tables.push([x, z0 + 1.8]);
    if (streetX) for (let z = z0 + 4.5; z < z0 + b.d - 4; z += 3) tables.push([x0 + b.w - 1.8, z]);
    tables.forEach(([x, z], i) => out.push({ ...base, piece: 'interior-table', x, y: 0, z, yaw: (i % 2) * (Math.PI / 2), interior: true }));
    // Pendants over the counter and the tables. They hang from the roof, so they fall with it.
    for (let x = x0 + b.w - 9.5; x < x0 + b.w - 3; x += 2.5) out.push({ ...base, piece: 'interior-pendant', x, y: s.roof - 0.25, z: z0 + b.d - 3.4, yaw: 0, lit: 1 });
    for (const [x, z] of tables.filter((_, i) => i % 2 === 0)) out.push({ ...base, piece: 'interior-pendant', x, y: s.roof - 0.25, z, yaw: 0, lit: 0.85 });
  }
  const props = style === 'cafe' ? ['roof-hvac'] : b.h > 20 ? ['roof-stair', 'roof-hvac', 'roof-hvac', 'roof-tank'] : ['roof-hvac', 'roof-hvac', 'roof-stair'];
  props.forEach((piece, i) => {
    const px = b.x + (rng.next() - 0.5) * Math.max(0, b.w - 7);
    const pz = b.z + (i - (props.length - 1) / 2) * Math.min(4, (b.d - 6) / props.length) + 1;
    out.push({ piece, x: px, y: s.roof, z: pz, yaw: (Math.floor(rng.next() * 4) * Math.PI) / 2, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint, accent, lit: 0 });
  });
  return out;
}
