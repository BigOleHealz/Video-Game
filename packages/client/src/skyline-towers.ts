import type { Rng } from '@game/shared';

/**
 * The far shore's towers (skyline-plan.ts places them, skyline.ts draws them): a set of silhouettes after real Miami
 * towers, so the skyline across the bay reads as a city of distinct buildings instead of one prism copied a few hundred
 * times. Each type is drawn at its own lot's size and height, in its own glass or balcony colours, and no two towers of
 * one type stand within NEIGHBOUR_GAP of each other (the owner's rule: a design may come back, never side by side).
 *
 * Plans only: outlines in metres in the tower's own frame (u along its street, v across it), turned by the part's yaw.
 */

/** Who uses a tower; the shader lights each its own way (offices by the floor, homes by the unit). Packed in look.w. */
export const TowerUse = { Office: 0, Residential: 1, Hotel: 2 } as const;
export type TowerUse = (typeof TowerUse)[keyof typeof TowerUse];

/** look.w: the use plus how busy it is tonight (0..0.99): a few towers stand almost dark, a few are lit floor to floor. */
export function packUse(use: TowerUse, activity: number): number {
  return use + Math.min(0.99, Math.max(0, activity));
}

/** How lit a tower is tonight, by its use: offices mostly emptied out at night, a few nearly dark, homes and hotels lived in. */
export function activityFor(use: TowerUse, roll: number, roll2: number): number {
  // At ten at night: most office floors have emptied (a quarter of the towers all but dark), a few still busy; a third or
  // so of the flats lit; hotels about half.
  if (use === TowerUse.Office) {
    if (roll < 0.25) return 0.02 + roll2 * 0.04;
    if (roll > 0.94) return 0.45 + roll2 * 0.2;
    return 0.08 + roll2 * 0.24;
  }
  if (use === TowerUse.Hotel) return 0.3 + roll2 * 0.2;
  if (roll < 0.1) return 0.05 + roll2 * 0.05;
  return 0.14 + roll2 * 0.26;
}

/** Height of each of the landmark crown's stepped tiers (m); skyline.ts lights their top edges. */
export const CROWN_TIER = 14;
/** The far shore's ground (skyline-plan.ts SHORE_Y): facade heights count from it. */
const SHORE_FOOT = 0.4;

/** Same-type towers keep at least this far apart (m, centre to centre). */
export const NEIGHBOUR_GAP = 140;

export type Outline = [number, number][];

/** A piece of a tower: an extruded outline (its top scaled by taper), drawn in a style (SkyStyle) from its foot y0 up h. */
export interface TowerPiece {
  outline: Outline;
  y0: number;
  h: number;
  /** SkyStyle (number, to keep this file free of the plan's imports). */
  style: number;
  taper?: number;
  smooth?: boolean;
  /** Overrides the tower's tint (landmark crowns pick their colour). */
  tint?: number;
}

/** What a type needs to know about the tower it draws. */
export interface TowerSpec {
  /** Room on the lot (m). */
  w: number;
  d: number;
  /** Top of the main roof above the ground (m), and where the shaft starts (a podium below). */
  h: number;
  y0: number;
  /** The tower's own frame: which local axis faces the bay, as quarter turns of +v (0: +v, 1: +u, 2: -v, 3: -u). */
  front: number;
  rng: Rng;
  /** Low: fewer sides on curves. */
  coarse: boolean;
  /** SkyStyle ids, passed in. */
  styles: { glass: number; condo: number; crown: number; plant: number; beacon: number };
}

export interface TowerType {
  id: string;
  /** The real tower it's after (comment only, never shown). */
  after: string;
  use: TowerUse;
  /** The lowest tower it suits (m). */
  minH: number;
  build: (s: TowerSpec) => TowerPiece[];
}

// Outlines. Every one is wound so that each edge's outward normal is (-dz, dx) of its direction: skyline.ts runs the
// facade metres the same way round every building, which the shader's room parallax depends on.

export function rect(w: number, d: number): Outline {
  return [
    [w / 2, d / 2],
    [w / 2, -d / 2],
    [-w / 2, -d / 2],
    [-w / 2, d / 2],
  ];
}

/** A rectangle with its corners cut off by c (an octagon when square and c ~0.29 of its side). */
export function chamfer(w: number, d: number, c: number): Outline {
  const x = w / 2;
  const z = d / 2;
  return [
    [x, z - c],
    [x, -z + c],
    [x - c, -z],
    [-x + c, -z],
    [-x, -z + c],
    [-x, z - c],
    [-x + c, z],
    [x - c, z],
  ];
}

/** A rectangle with round corners of radius r (seg straight pieces per corner). */
export function roundRect(w: number, d: number, r: number, seg: number): Outline {
  const out: Outline = [];
  const rr = Math.min(r, w / 2, d / 2);
  const corners: [number, number, number][] = [
    [w / 2 - rr, d / 2 - rr, Math.PI / 2],
    [w / 2 - rr, -d / 2 + rr, 0],
    [-w / 2 + rr, -d / 2 + rr, -Math.PI / 2],
    [-w / 2 + rr, d / 2 - rr, -Math.PI],
  ];
  // Clockwise seen from +y in (u, v): angles fall.
  for (const [cx, cz, a0] of corners) {
    for (let k = 0; k <= seg; k++) {
      const a = a0 - (k / seg) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * rr, cz + Math.sin(a) * rr]);
    }
  }
  return dedupe(out);
}

export function circle(r: number, n: number): Outline {
  const out: Outline = [];
  for (let k = 0; k < n; k++) {
    const a = -(k / n) * Math.PI * 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** A D: flat back at v = -d/2, a half ellipse to the front at v = +d/2. */
export function dShape(w: number, d: number, seg: number): Outline {
  const out: Outline = [];
  for (let k = 0; k <= seg; k++) {
    const a = Math.PI - (k / seg) * Math.PI;
    out.push([(w / 2) * Math.cos(a), (d / 2) * Math.sin(a)]);
  }
  out.push([w / 2, -d / 2], [-w / 2, -d / 2]);
  return dedupe(out);
}

function dedupe(o: Outline): Outline {
  return o.filter((p, i) => {
    const q = o[(i + 1) % o.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05;
  });
}

/** Moves an outline by (du, dv), then turns it by quarter turns (so +v faces the tower's front). */
export function place(o: Outline, du: number, dv: number, quarter: number): Outline {
  return o.map(([u, v]) => {
    let x = u + du;
    let z = v + dv;
    for (let q = 0; q < ((quarter % 4) + 4) % 4; q++) [x, z] = [z, -x];
    return [x, z] as [number, number];
  });
}

/** Signed area in (u, v); the winding above is negative. */
export function outlineArea(o: Outline): number {
  let a = 0;
  for (let i = 0; i < o.length; i++) {
    const p = o[i]!;
    const q = o[(i + 1) % o.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

const arcSeg = (s: TowerSpec, fine: number) => (s.coarse ? Math.max(1, Math.round(fine / 4)) : fine);
const between = (rng: Rng, a: number, b: number) => a + rng.next() * (b - a);

/** A thin mast or spire. */
function mast(s: TowerSpec, y: number, h: number, size = 1.6): TowerPiece {
  return { outline: rect(size, size), y0: y, h, style: s.styles.plant };
}

/** Rooftop plant: a box set back on the roof. */
function plant(s: TowerSpec, w: number, d: number, y: number): TowerPiece {
  return { outline: place(rect(w * 0.5, d * 0.42), (s.rng.next() - 0.5) * w * 0.15, 0, s.front), y0: y, h: between(s.rng, 4, 7), style: s.styles.plant };
}

/**
 * The types. The landmark (stepped arcs with a lit crown) stands once; the rest are the city's usual towers. Heights and
 * sizes come from the lot; the proportions from the real building.
 */
export const TOWER_TYPES: readonly TowerType[] = [
  {
    id: 'arc-crown',
    after: 'Bank of America Tower (International Place): a square shaft under three stepped half-moons, lit at night',
    use: TowerUse.Office,
    minH: 150,
    build: (s) => {
      const w = Math.min(s.w, 40);
      const d = Math.min(s.d, 40);
      // The tiers start on a whole number of CROWN_TIERs up, so the shader's lit tier edges land on them.
      const shaft = Math.round((s.h * 0.8) / CROWN_TIER) * CROWN_TIER + SHORE_FOOT;
      const out: TowerPiece[] = [{ outline: place(rect(w, d), 0, 0, s.front), y0: s.y0, h: shaft - s.y0, style: s.styles.glass }];
      let y = shaft;
      const tierH = CROWN_TIER;
      for (const [k, sw, sd] of [[0, 1, 1], [1, 0.82, 0.74], [2, 0.64, 0.5]] as const) {
        const tw = w * sw;
        const td = d * sd;
        // Each D's flat back on the shaft's back face, the arcs stepping towards the bay.
        out.push({ outline: place(dShape(tw, td, arcSeg(s, 9)), 0, -d / 2 + td / 2, s.front), y0: y, h: tierH, style: s.styles.crown, tint: 0.05 + k * 0.001 });
        y += tierH;
      }
      out.push(mast(s, y, s.h * 0.08, 1.2));
      return out;
    },
  },
  {
    id: 'sawtooth',
    after: 'Southeast Financial Center: slabs stepped down in a diagonal sawtooth',
    use: TowerUse.Office,
    minH: 110,
    build: (s) => {
      const out: TowerPiece[] = [];
      const steps = s.coarse ? 3 : 4;
      const bw = s.w * 0.5;
      const bd = s.d * 0.5;
      for (let k = 0; k < steps; k++) {
        const t = k / (steps - 1) - 0.5;
        const top = s.h * (1 - k * 0.09);
        out.push({ outline: place(rect(bw, bd), t * (s.w - bw), -t * (s.d - bd), s.front), y0: s.y0, h: top - s.y0, style: s.styles.glass });
      }
      return out;
    },
  },
  {
    id: 'needle',
    after: 'Panorama Tower / Four Seasons: a slim chamfered shaft, a setback near the top and a tall spire',
    use: TowerUse.Office,
    minH: 120,
    build: (s) => {
      const side = Math.min(s.w, s.d, 38);
      const out: TowerPiece[] = [{ outline: place(chamfer(side, side * 0.92, side * 0.18), 0, 0, s.front), y0: s.y0, h: s.h * 0.88 - s.y0, style: s.styles.glass }];
      out.push({ outline: place(chamfer(side * 0.72, side * 0.66, side * 0.12), 0, 0, s.front), y0: s.h * 0.88, h: s.h * 0.08, style: s.styles.glass });
      out.push(mast(s, s.h * 0.96, s.h * 0.16, 1.4));
      return out;
    },
  },
  {
    id: 'stadium-condo',
    after: 'Icon Brickell: a long condo slab with rounded ends and full-width balconies',
    use: TowerUse.Residential,
    minH: 60,
    build: (s) => {
      const w = Math.min(s.w, 64);
      const d = Math.min(s.d, 24);
      return [
        { outline: place(roundRect(w, d, d / 2, arcSeg(s, 5)), 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.condo, smooth: true },
        { outline: place(roundRect(w * 0.6, d * 0.7, d * 0.35, arcSeg(s, 3)), 0, 0, s.front), y0: s.h, h: 5, style: s.styles.plant },
      ];
    },
  },
  {
    id: 'taper-frame',
    after: 'One Thousand Museum: a white-framed tower narrowing as it rises',
    use: TowerUse.Residential,
    minH: 110,
    build: (s) => {
      const side = Math.min(s.w, s.d, 34);
      return [
        { outline: place(roundRect(side, side * 0.92, side * 0.22, arcSeg(s, 3)), 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.condo, taper: 0.78, smooth: true },
        plant(s, side * 0.7, side * 0.6, s.h),
      ];
    },
  },
  {
    id: 'round',
    after: 'Porsche Design Tower: a round tower with a setback crown',
    use: TowerUse.Residential,
    minH: 80,
    build: (s) => {
      const r = Math.min(s.w, s.d, 36) / 2;
      const n = s.coarse ? 8 : 18;
      // Low: the shaft alone, its crown a few pixels kilometres off.
      if (s.coarse) return [{ outline: circle(r, n), y0: s.y0, h: s.h - s.y0, style: s.styles.condo, smooth: true }];
      return [
        { outline: circle(r, n), y0: s.y0, h: s.h * 0.92 - s.y0, style: s.styles.condo, smooth: true },
        { outline: circle(r * 0.82, n), y0: s.h * 0.92, h: s.h * 0.08, style: s.styles.condo, smooth: true },
      ];
    },
  },
  {
    id: 'podium-setback',
    after: 'Wells Fargo Center: a broad shaft stepping in twice, plant on top',
    use: TowerUse.Office,
    minH: 100,
    build: (s) => {
      const w = Math.min(s.w, 44);
      const d = Math.min(s.d, 36);
      const a = s.y0 + (s.h - s.y0) * 0.6;
      const b = s.y0 + (s.h - s.y0) * 0.85;
      return [
        { outline: place(rect(w, d), 0, 0, s.front), y0: s.y0, h: a - s.y0, style: s.styles.glass },
        { outline: place(rect(w * 0.8, d * 0.8), 0, 0, s.front), y0: a, h: b - a, style: s.styles.glass },
        { outline: place(rect(w * 0.6, d * 0.62), 0, 0, s.front), y0: b, h: s.h - b, style: s.styles.glass },
        plant(s, w * 0.6, d * 0.62, s.h),
      ];
    },
  },
  {
    id: 'sail',
    after: 'Brickell Flatiron: a curved glass front to the water, the back flat',
    use: TowerUse.Residential,
    minH: 90,
    build: (s) => {
      const w = Math.min(s.w, 46);
      const d = Math.min(s.d, 32);
      const seg = arcSeg(s, 8);
      return [
        { outline: place(dShape(w, d, seg), 0, 0, s.front), y0: s.y0, h: s.h * 0.9 - s.y0, style: s.styles.glass, smooth: true },
        { outline: place(dShape(w * 0.78, d * 0.7, seg), 0, -d * 0.15, s.front), y0: s.h * 0.9, h: s.h * 0.1, style: s.styles.glass, smooth: true },
      ];
    },
  },
  {
    id: 'octa-pyramid',
    after: 'Downtown office towers with octagonal plans and pyramid tops',
    use: TowerUse.Office,
    minH: 100,
    build: (s) => {
      const side = Math.min(s.w, s.d, 36);
      const o = chamfer(side, side, side * 0.29);
      if (s.coarse) return [{ outline: place(o, 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.glass }];
      return [
        { outline: place(o, 0, 0, s.front), y0: s.y0, h: s.h * 0.88 - s.y0, style: s.styles.glass },
        { outline: place(o, 0, 0, s.front), y0: s.h * 0.88, h: s.h * 0.12, style: s.styles.glass, taper: 0.22 },
      ];
    },
  },
  {
    id: 'blade-slab',
    after: 'JW Marriott Marquis / Epic: a hotel slab with a blade fin rising past its roof',
    use: TowerUse.Hotel,
    minH: 70,
    build: (s) => {
      const w = Math.min(s.w, 60);
      const d = Math.min(s.d, 22);
      return [
        { outline: place(rect(w, d), 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.condo },
        { outline: place(rect(2.4, d * 1.08), w / 2 - 1.2, 0, s.front), y0: s.y0, h: s.h * 1.12 - s.y0, style: s.styles.plant },
      ];
    },
  },
  // The city's plainer towers, still each their own shape: a stepped box, a chamfered slab, a soft-cornered block.
  {
    id: 'stepped-box',
    after: 'Plain glass office towers with one or two setbacks',
    use: TowerUse.Office,
    minH: 0,
    build: (s) => {
      let w = Math.min(s.w, 24 + s.rng.next() * 18);
      let d = Math.min(s.d, 22 + s.rng.next() * 18);
      const tiers = s.h > 130 && s.rng.next() < 0.7 ? 2 + (s.rng.next() < 0.4 ? 1 : 0) : 1;
      const out: TowerPiece[] = [];
      let y = s.y0;
      let left = s.h - y;
      for (let t = 0; t < tiers; t++) {
        const th = t === tiers - 1 ? left : left * (0.5 + s.rng.next() * 0.2);
        out.push({ outline: place(rect(w, d), 0, 0, s.front), y0: y, h: th, style: s.styles.glass });
        y += th;
        left -= th;
        w *= 0.72 + s.rng.next() * 0.12;
        d *= 0.72 + s.rng.next() * 0.12;
      }
      if (s.rng.next() < 0.7) out.push(plant(s, w, d, y));
      return out;
    },
  },
  {
    id: 'chamfer-slab',
    after: 'Brickell condo slabs with clipped corners',
    use: TowerUse.Residential,
    minH: 0,
    build: (s) => {
      const w = Math.min(s.w, 46 + s.rng.next() * 20);
      const d = Math.min(s.d, 18 + s.rng.next() * 6);
      return [{ outline: place(chamfer(w, d, d * 0.3), 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.condo }, plant(s, w * 0.8, d, s.h)];
    },
  },
  {
    id: 'soft-block',
    after: 'Glass towers with rounded corners',
    use: TowerUse.Office,
    minH: 0,
    build: (s) => {
      const w = Math.min(s.w, 26 + s.rng.next() * 14);
      const d = Math.min(s.d, 24 + s.rng.next() * 12);
      return [{ outline: place(roundRect(w, d, Math.min(w, d) * 0.18, arcSeg(s, 3)), 0, 0, s.front), y0: s.y0, h: s.h - s.y0, style: s.styles.glass, smooth: true }];
    },
  },
];

const BY_ID = new Map(TOWER_TYPES.map((t) => [t.id, t]));
export const towerType = (id: string): TowerType => BY_ID.get(id)!;

/** A tower to be given a type: where it stands, how tall, and whether it's offices or homes. */
export interface TowerSite {
  x: number;
  z: number;
  h: number;
  office: boolean;
  /** Set for the one landmark. */
  landmark?: boolean;
}

/**
 * Gives every tower a type, tallest first, so the heroes get the striking shapes: a type its use and height suit that no
 * tower already given within NEIGHBOUR_GAP has. The landmark takes the arc crown, which nothing else does.
 */
export function assignTowerTypes(sites: readonly TowerSite[], rng: Rng): string[] {
  const order = sites.map((_, i) => i).sort((a, b) => sites[b]!.h - sites[a]!.h);
  const out: string[] = new Array(sites.length);
  const given: { x: number; z: number; id: string }[] = [];
  const pool = TOWER_TYPES.filter((t) => t.id !== 'arc-crown');
  for (const i of order) {
    const s = sites[i]!;
    let id: string | undefined;
    if (s.landmark) id = 'arc-crown';
    else {
      const near = new Set(given.filter((g) => Math.hypot(g.x - s.x, g.z - s.z) < NEIGHBOUR_GAP).map((g) => g.id));
      const suits = (t: TowerType) => t.minH <= s.h && !near.has(t.id);
      // Its own use first (offices glass, homes balconies), any free type after that.
      const own = shuffle(pool.filter((t) => suits(t) && (t.use === TowerUse.Office) === s.office), rng);
      const other = shuffle(pool.filter((t) => suits(t) && (t.use === TowerUse.Office) !== s.office), rng);
      id = (own[0] ?? other[0] ?? pool.find((t) => !near.has(t.id)) ?? pool[pool.length - 1]!).id;
    }
    out[i] = id;
    given.push({ x: s.x, z: s.z, id });
  }
  return out;
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
