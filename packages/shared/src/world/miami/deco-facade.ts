import { createRng } from '../../rng';
import { miamiToWorld } from './frame';

/**
 * Hero facade records for real Miami's landmark buildings (docs/MIAMI-ISLAND.md MI5, the Deco District spec in
 * docs/PLAN.md "Slice 3"). A record describes how one real building looks; the client's Deco kit
 * (client/src/miami/deco-kit.ts) builds it on the building's real footprint (assets/miami/buildings.json, read by id,
 * never copied or scaled), so the outline and roof height stay the measured ones and a record only adds the look.
 *
 * Records are DATA, one JSON file per landmark in assets/miami/facades/<key>.json: changing a hotel's floors, colours,
 * fins, windows or signs is a data edit, no code change. Field names follow the incoming facade research columns
 * (floors, floor_to_floor_m, window pattern, glass tint, main colours, signature features, ground-floor use) so they
 * can be filled from it (see docs/miami/facades.md).
 *
 * Frames. A record speaks in metres. Each footprint edge i runs from outline[i] to outline[i + 1] (wrapping) and is one
 * FACE. A face's own frame: `u` along the wall from its LEFT end as seen by someone standing outside facing it (0 to
 * the edge's length), `y` up from the ground at the building, `out` outward from the wall plane (negative is a recess).
 * `faceFrames()` computes them. `site` items and blocks' outlines are in packet-local metres (x east, z south from Ocean
 * Drive and 5th, docs/miami/ARCHITECTURE.md section 3), as are the hero footprints (hero-footprints.json): a record
 * never holds a world coordinate, so moving Miami (MIAMI_ORIGIN) touches no record. Every reader places them first
 * (`placeFacade`, `placeFootprint`), and works in world metres from there: the kit, `checkFacade`, `heroColliders`.
 *
 * Every value carries its provenance in `provenance` ('measured' LiDAR, 'published', 'photo' read off reference
 * photos, 'estimated'); photos themselves are links only, never in the repo.
 */

export type Hex = string;

/** Named colours a part may use by name instead of a hex. */
export interface FacadeColours {
  /** Main stucco. */
  wall: Hex;
  /** Eyebrows, ledges, bands, window surrounds. */
  trim: Hex;
  accent?: Hex;
  accent2?: Hex;
  /** Glazing tint (seen by day) and window frames. */
  glass: Hex;
  frame: Hex;
  /** Neon tube colours. */
  neon?: Hex;
  neon2?: Hex;
  awning?: Hex;
  /** Porch / terrace floor (terrazzo). */
  porch?: Hex;
  /** Base course / plinth along the ground. */
  base?: Hex;
}
export type ColourRef = keyof FacadeColours | Hex;

/** One storey's window kind in a bay (`none` is plain wall). */
export type WindowKind =
  | 'none'
  | 'single' // one punched casement, about 0.9 m
  | 'pair' // two casements side by side
  | 'triple'
  | 'wide' // one wide picture window
  | 'ribbon' // a continuous strip across the whole bay
  | 'corner' // ribbon that wraps a rounded corner (with `corners`)
  | 'porthole'
  | 'glassblock'
  | 'door' // entrance door with a transom
  | 'shopfront' // ground-floor glazing, floor to sign band
  | 'arch'; // arched opening (Mediterranean revival)

/** A vertical strip of a face, left to right. Widths are metres; a `w` of 0 shares out what the others leave. */
export interface Bay {
  w: number;
  /** Window per storey from the ground up; a single value means every storey; a short list repeats its last value. */
  windows?: WindowKind | WindowKind[];
  /** Window width override (m) for single/pair/triple/wide. */
  windowW?: number;
  /** Set the bay's wall in (negative) or out (positive) of the face plane, metres. */
  out?: number;
  colour?: ColourRef;
  /** The bay's wall rises to this height (m above ground) instead of the main roof: a frontispiece or tower bay. */
  top?: number;
  /** Window height override (m) for every storey's window in this bay. */
  windowH?: number;
  /**
   * With `top` below the main roof: how far (m) the wall above it steps back (a setback terrace). Default 2.5. The main
   * roof slab still covers the terrace (it reads as a loggia); a true stepped massing needs separate volumes.
   */
  setback?: number;
}

/** A sign's lettering. Text is the parody name, never the real one. */
export interface SignSpec {
  text: string;
  colour: ColourRef;
  /** 'letters': cut-out channel letters on the wall or fin; 'panel': letters on a painted panel. */
  style?: 'letters' | 'panel';
  /** Glow strength at night (neon). 0 means unlit painted letters. Default 3. */
  glow?: number;
  /** Letters stacked top to bottom (a blade fin). Default true on a fin, false elsewhere. */
  vertical?: boolean;
  /** Panel colour behind the letters for 'panel'. */
  panel?: ColourRef;
  /**
   * The letters' painted face by day (channel letters, with the neon tube in `colour` round them). Default: a deep shade
   * of `colour` (a pale tint on a panel), so the name reads on a pale wall by day; unlit lettering (`glow` 0) is `colour`.
   */
  day?: ColourRef;
}

export type Feature =
  /** Thin projecting ledge over a storey's windows (Deco "eyebrow"). `wrap` carries it this far round each end's corner. */
  | { type: 'eyebrow'; storeys?: number[]; y?: number[]; u0?: number; u1?: number; out: number; thick?: number; colour?: ColourRef; wrap?: number }
  /** Horizontal band of colour, flat or proud; `lines` cuts that many speed lines across it. */
  | { type: 'band'; y0: number; y1: number; u0?: number; u1?: number; out?: number; colour: ColourRef; lines?: number }
  /** Vertical fin standing out of the wall (the Deco blade), optionally carrying a sign on both faces. */
  /** `w` is its thickness along the wall, `out` how far it stands out; `neon` runs a tube up both sides of its outer edge. */
  /** `signFace`: where its letters go: up both flanks (default), down its front edge to the street, or both. */
  | {
      type: 'fin';
      u: number;
      w: number;
      out: number;
      y0: number;
      y1: number;
      shape?: 'plain' | 'stepped' | 'round';
      colour?: ColourRef;
      sign?: SignSpec;
      neon?: ColourRef;
      signFace?: 'flanks' | 'front' | 'both';
    }
  /**
   * A raised frontispiece in the plane of the face (or proud of it), rising above the roof. `depth` is how far it runs
   * back into the building (default 0.9 m); `steps` stack a stepped (ziggurat) top on it, each `inset` narrower each side.
   */
  | { type: 'pylon'; u0: number; u1: number; y0?: number; y1: number; out?: number; colour?: ColourRef; depth?: number; steps?: { inset: number; h: number }[] }
  /** A flat sign on the wall, on a parapet or standing on the roof (`mount: 'roof'` stands it on posts at the roof edge). `u` is its centre, `y` its bottom. */
  | { type: 'sign'; u: number; y: number; w: number; h: number; out?: number; mount?: 'face' | 'roof'; sign: SignSpec }
  /** Flat entrance canopy / marquee slab out over the sidewalk, with an optional neon edge and sign on its fascia. */
  | { type: 'canopy'; u0: number; u1: number; y: number; out: number; thick?: number; colour?: ColourRef; neon?: ColourRef; sign?: SignSpec }
  /** Sloped canvas awning. */
  | { type: 'awning'; u0: number; u1: number; y: number; out: number; drop?: number; colour: ColourRef; stripe?: ColourRef }
  /**
   * Raised front terrace (terrazzo) with tubular rail and optional café tables. `umbrellas` stands a café umbrella over
   * that many of the tables (in `umbrella`, default the awning colour). `wrap` carries the porch this far (m) round the
   * rounded corner at each end it reaches and on along the next face: a wrap-around porch.
   */
  | {
      type: 'porch';
      u0?: number;
      u1?: number;
      out: number;
      h?: number;
      colour?: ColourRef;
      rail?: boolean;
      steps?: boolean;
      columns?: number;
      cafe?: number;
      umbrellas?: number;
      umbrella?: ColourRef;
      wrap?: number;
    }
  /** A round window; `lit: false` makes it a decorative metal disc set on the wall (no glass, never lit). */
  | { type: 'porthole'; u: number; y: number; r: number; colour?: ColourRef; lit?: boolean }
  | { type: 'glassblock'; u0: number; u1: number; y0: number; y1: number }
  /** A neon tube run horizontally along the face (under a ledge, round a canopy). */
  | { type: 'neonLine'; u0: number; u1: number; y: number; out?: number; colour: ColourRef }
  /** Stepped (ziggurat) parapet crown on top of the roof line, centred on u0..u1; each step is narrower than the last. */
  | { type: 'crown'; u0: number; u1: number; steps: { inset: number; h: number }[]; colour?: ColourRef }
  /** Balcony / roof-terrace rail. */
  | { type: 'rail'; u0: number; u1: number; y: number; out?: number; colour?: ColourRef };

/** How one face (or several, by edge index) is dressed. Faces with no spec get the record's `defaultFace`. */
export interface FaceSpec {
  edge: number | number[];
  bays?: Bay[];
  /** Window per storey (as Bay.windows) when the face has no bays; spaced every `spacing` metres. */
  windows?: WindowKind | WindowKind[];
  spacing?: number;
  /** Window size overrides (m) for the spaced windows of a face with no bays. */
  windowW?: number;
  windowH?: number;
  features?: Feature[];
  colour?: ColourRef;
}

/** What stands on the main roof besides the parapet: AC units and a stair bulkhead, placed from the building id. */
export interface RooftopSpec {
  /** AC / plant boxes (default 3; 0 for none). */
  units?: number;
  /** A stucco stair bulkhead (default true). */
  bulkhead?: boolean;
  colour?: ColourRef;
}

/**
 * Stacked massing (optional): a part of the building whose height differs from the record's main one. Two kinds:
 *
 * - A **wing** (`from`, `to`): the footprint from vertex `from` round, in outline order, to vertex `to`, closed by the
 *   straight chord from `to` back to `from` (which must run inside the footprint). Its faces (edges `from` .. `to - 1`)
 *   build to this volume's storeys and roof, the rest of the footprint keeps the record's, and where the two roofs
 *   differ the taller part's wall stands on the chord above the lower roof, with windows. Lower or taller than the main.
 * - A **block** (`outline`, packet-local metres like `site`, inside the footprint): stands on the roof under it (the main roof or a wing's)
 *   and rises to its own roof with windows on every side: a rooftop addition, a stair or lift tower.
 *
 * Storeys share the record's `groundM` and `floorToFloorM`; a volume's roof is groundM + (floors - 1) * floorToFloorM +
 * parapetM. `checkFacade` checks the tallest roof (main or volume, towers aside) against the footprint's measured one.
 */
export interface Volume {
  from?: number;
  to?: number;
  outline?: [number, number][];
  /** Whole storeys from the ground (a block's lower storeys are the roof it stands on). */
  floors: number;
  /** Default the record's. */
  parapetM?: number;
  /** Windows on the volume's own walls (a chord wall above a lower roof, a block's sides): one kind every `spacing` m. Default 'single' every 3.1 m. */
  windows?: WindowKind;
  spacing?: number;
  colour?: ColourRef;
  /** A wing's default is the record's rooftop; a block's is one AC unit and no bulkhead. */
  rooftop?: RooftopSpec;
  /**
   * A slim block (a stepped tower, a sign or lift tower): like fins and pylons it may rise past the measured roof, so
   * the roof check leaves it out. All of a record's towers together may cover at most a tenth of the footprint: more
   * would lift the LiDAR's roof (the P90 of its roof points), so it would be a block.
   */
  tower?: boolean;
}

/**
 * Things outside the building on its lot, in packet-local metres (world = local + MIAMI_ORIGIN; `placeFacade` places
 * them): the Brooklyner's pool deck, a forecourt. Each stands on the
 * ground, or on a `deck` it is inside (palms, umbrellas, bars and canopies).
 */
export type SiteItem =
  | { type: 'pool'; outline: [number, number][]; coping?: ColourRef; deck?: ColourRef }
  | { type: 'deck'; outline: [number, number][]; h?: number; colour?: ColourRef }
  /** A bar counter; `front: 'glassblock'` builds its sides of lit glass block (the Brooklyner's). */
  | { type: 'bar'; x: number; z: number; w: number; d: number; yaw: number; colour?: ColourRef; neon?: ColourRef; front?: 'stucco' | 'glassblock' }
  | { type: 'wall'; points: [number, number][]; h: number; colour?: ColourRef }
  /** The game's own coconut palm (the city's street palm model), `h` metres tall (default 9), turned `yaw`. */
  | { type: 'palm'; x: number; z: number; h?: number; yaw?: number }
  /**
   * A café or pool umbrella: an eight-panel canopy `r` across (default 1.3 m) on a pole `h` tall (default 2.4),
   * alternating `stripe`; `table` sets a café table and two chairs under it, along `yaw` (radians, 0 = along x).
   */
  | { type: 'umbrella'; x: number; z: number; r?: number; h?: number; colour: ColourRef; stripe?: ColourRef; table?: boolean; yaw?: number }
  /** A flat roof on posts over `outline` (a bar's shade roof), its underside `h` above the ground or deck. */
  | { type: 'canopy'; outline: [number, number][]; h: number; thick?: number; colour?: ColourRef }
  /**
   * A flight of steps down from a deck's edge, along `points` (two points on the edge): treads 0.3 m deep stepping down
   * away from the deck to the ground, risers of at most 0.17 m (a deck higher than a step is climbed by these).
   * `h` overrides the height it climbs (default: the deck's beside it).
   */
  | { type: 'steps'; points: [[number, number], [number, number]]; h?: number; colour?: ColourRef };

export interface FacadeRecord {
  /** Landmark key in assets/miami/landmarks.json (e.g. 'breakwater'). */
  key: string;
  /** Footprint id in assets/miami/buildings.json. */
  buildingId: string;
  /** Parody name shown on signs (from landmarks.json gameName). */
  gameName: string;
  /** Storey heights. The main roof (top of parapet) = groundM + (floors - 1) * floorToFloorM + parapetM. */
  floors: number;
  groundM: number;
  floorToFloorM: number;
  parapetM: number;
  /** Window pattern for faces with no spec: 'punched' casements, 'ribbon' strips, 'corner-wrap' ribbons round rounded corners. */
  windowPattern: 'punched' | 'ribbon' | 'corner-wrap';
  colours: FacadeColours;
  /** Rounded (Streamline) corners at outline vertices. */
  corners?: { at: number; radius: number }[];
  faces?: FaceSpec[];
  defaultFace?: Omit<FaceSpec, 'edge'>;
  site?: SiteItem[];
  /** Ground-floor use (café, bar, lobby, shop): drives shopfront glow at night. */
  groundUse?: 'cafe' | 'bar' | 'lobby' | 'shop' | 'restaurant';
  /** Share of upper windows lit at night (0..1). */
  litShare?: number;
  /** Roof furniture (default: 3 AC units and a stair bulkhead). */
  rooftop?: RooftopSpec;
  /** Stacked massing: wings of another height and blocks on the roof (see Volume). Without it the footprint is one volume. */
  volumes?: Volume[];
  provenance: Record<string, 'measured' | 'published' | 'photo' | 'estimated'>;
  /** The data-file frame label every committed Miami file carries (#1644): positions here are packet-local. */
  frame?: 'packet-local';
  /** Reference photo links (Wikimedia Commons) and notes. Links only. */
  refs: { photos: string[]; notes?: string };
}

/** A record's look without its notes for people (provenance, photo links) and file label: what the kit and the colliders read. */
export type FacadeShape = Omit<FacadeRecord, 'provenance' | 'refs' | 'frame'>;

const placePt = ([x, z]: readonly [number, number]): [number, number] => {
  const w = miamiToWorld(x, z);
  return [w.x, w.z];
};

/**
 * A record as shipped (its `site` and blocks' outlines in packet-local metres) placed in the world: every coordinate
 * through `miamiToWorld`, nothing else changed. The one door from a record's frame into the world's: the kit, the
 * checks and the colliders read what this returns.
 */
export function placeFacade<R extends FacadeShape>(r: R): R {
  const out: R = { ...r };
  if (r.volumes) out.volumes = r.volumes.map((v) => (v.outline ? { ...v, outline: v.outline.map(placePt) } : v));
  if (r.site)
    out.site = r.site.map((it): SiteItem => {
      switch (it.type) {
        case 'pool':
        case 'deck':
        case 'canopy':
          return { ...it, outline: it.outline.map(placePt) };
        case 'wall':
          return { ...it, points: it.points.map(placePt) };
        case 'steps':
          return { ...it, points: [placePt(it.points[0]), placePt(it.points[1])] };
        case 'bar':
        case 'palm':
        case 'umbrella': {
          const [x, z] = placePt([it.x, it.z]);
          return { ...it, x, z };
        }
      }
    });
  return out;
}

/** A hero footprint as shipped (hero-footprints.json, hero-data.ts: packet-local metres) placed in the world. */
export function placeFootprint<F extends { outline: readonly (readonly [number, number])[] }>(f: F): F & { outline: [number, number][] } {
  return { ...f, outline: f.outline.map(placePt) };
}

/** A deck edge or a low wall's end within this of the building's walls (m) is run into them (seatFacade). */
export const HERO_SEAT_REACH = 1.5;
/** How far past the building's wall a seated deck edge or wall end goes (m): well over a body's radius. */
export const HERO_SEAT_INTO = 0.5;

/** Distance from (x, z) to the nearest edge of a ring. */
export function ringDistance(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/**
 * A record's decks and low walls seated against its building (issue #1573): a deck edge that runs along the
 * building's wall a hand's width to a metre and a half short of it (as traced outlines do) is moved into the wall, and
 * a low wall that stops short of the building runs on into it. Left as traced, the slot between them is too narrow to
 * stand in and too deep to step out of: a player jumping into it is squeezed through the wall into the building's
 * hollow inside (the Brooklyner's deck against its west wing, from 10th Street). The kit draws and the colliders
 * solidify the same seated site; the part inside the building is hidden by its walls. Placed record and footprint.
 */
export function seatFacade<R extends FacadeShape>(r: R, outline: readonly (readonly [number, number])[]): R {
  if (!r.site?.some((it) => it.type === 'deck' || it.type === 'wall')) return r;
  const ring = layoutRing(facadeLayout(r, outline), outline);
  const into = (x: number, z: number) => insideRing(ring, x, z);
  const site = r.site.map((it): SiteItem => {
    if (it.type === 'deck') return { ...it, outline: seatOutline(it.outline, ring, into) };
    if (it.type === 'wall') return { ...it, points: seatWall(it.points, ring, into) };
    return it;
  });
  return { ...r, site };
}

/** A deck outline with each edge along the building (within HERO_SEAT_REACH, its outward side into it) moved HERO_SEAT_INTO into it. */
function seatOutline(o: readonly (readonly [number, number])[], ring: readonly (readonly [number, number])[], into: (x: number, z: number) => boolean): [number, number][] {
  const n = o.length;
  // Each edge's outward normal (away from the deck) and how far it moves (0: it stays).
  const normals: [number, number][] = [];
  const moves: number[] = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = o[i]!;
    const [bx, bz] = o[(i + 1) % n]!;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // The normal on the deck's outside (either winding).
    let [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
    if (insideRing(o, (ax + bx) / 2 + nx * 0.02, (az + bz) / 2 + nz * 0.02)) [nx, nz] = [-nx, -nz];
    normals.push([nx, nz]);
    const gaps = [o[i]!, [(ax + bx) / 2, (az + bz) / 2] as const, o[(i + 1) % n]!].map(([x, z]) => ringDistance(ring, x, z));
    const gap = Math.max(...gaps);
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    const toward = into(mx + nx * (gaps[1]! + 0.25), mz + nz * (gaps[1]! + 0.25));
    moves.push(gap <= HERO_SEAT_REACH && toward && !into(mx, mz) ? gap + HERO_SEAT_INTO : 0);
  }
  if (moves.every((m) => m === 0)) return o.map(([x, z]): [number, number] => [x, z]);
  return o.map(([px, pz], j): [number, number] => {
    const i = (j + n - 1) % n;
    const [m1, m2] = [moves[i]!, moves[j]!];
    if (m1 === 0 && m2 === 0) return [px, pz];
    // The two edges' lines through this corner, each moved out by its own amount; the corner is where they meet.
    const [n1x, n1z] = normals[i]!;
    const [n2x, n2z] = normals[j]!;
    const [d1x, d1z] = [n1z, -n1x];
    const [d2x, d2z] = [n2z, -n2x];
    const [p1x, p1z] = [px + n1x * m1, pz + n1z * m1];
    const [p2x, p2z] = [px + n2x * m2, pz + n2z * m2];
    const cross = d1x * d2z - d1z * d2x;
    if (Math.abs(cross) < 0.2) return m1 >= m2 ? [p1x, p1z] : [p2x, p2z];
    const t = ((p2x - p1x) * d2z - (p2z - p1z) * d2x) / cross;
    const [qx, qz] = [p1x + d1x * t, p1z + d1z * t];
    // A needle-sharp corner would shoot far out: no further than the larger move's twice.
    const far = Math.hypot(qx - px, qz - pz);
    const cap = 2 * Math.max(m1, m2);
    return far <= cap ? [qx, qz] : [px + ((qx - px) * cap) / far, pz + ((qz - pz) * cap) / far];
  });
}

/** A low wall's ends run on into the building where they stop within HERO_SEAT_REACH of it, HERO_SEAT_INTO past its wall. */
function seatWall(points: readonly (readonly [number, number])[], ring: readonly (readonly [number, number])[], into: (x: number, z: number) => boolean): [number, number][] {
  const out = points.map(([x, z]): [number, number] => [x, z]);
  if (out.length < 2) return out;
  const extend = (end: number, prev: number) => {
    const [ex, ez] = out[end]!;
    const [px, pz] = out[prev]!;
    if (into(ex, ez) || ringDistance(ring, ex, ez) > HERO_SEAT_REACH) return;
    const len = Math.hypot(ex - px, ez - pz);
    if (len < 0.05) return;
    const [dx, dz] = [(ex - px) / len, (ez - pz) / len];
    for (let s = 0.05; s <= HERO_SEAT_REACH + 0.05; s += 0.05) {
      if (into(ex + dx * s, ez + dz * s)) {
        out[end] = [ex + dx * (s + HERO_SEAT_INTO), ez + dz * (s + HERO_SEAT_INTO)];
        return;
      }
    }
  };
  extend(0, 1);
  extend(out.length - 1, out.length - 2);
  return out;
}

/** One footprint edge as a face: its left end, unit direction to the right (u), outward normal, length, compass. */
export interface FaceFrame {
  edge: number;
  x: number;
  z: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  length: number;
  /** Direction the face looks, degrees clockwise from north (0 N, 90 E, 180 S, 270 W). */
  facing: number;
}

/** Signed area of an outline in x/z (positive when it runs clockwise seen from above with x east and z south). */
export function outlineArea(outline: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i]!;
    const [x1, z1] = outline[(i + 1) % outline.length]!;
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

/** The face frame of every edge of a footprint outline (world metres). */
export function faceFrames(outline: readonly (readonly [number, number])[]): FaceFrame[] {
  const sign = outlineArea(outline) > 0 ? 1 : -1;
  const out: FaceFrame[] = [];
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i]!;
    const [x1, z1] = outline[(i + 1) % outline.length]!;
    const length = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / length;
    const dz = (z1 - z0) / length;
    // Outward normal: for a positive-area ring (x east, z south, seen from +y) the outside is on the edge's left, (dz, -dx).
    const nx = sign * dz;
    const nz = sign * -dx;
    // Someone outside looks along -n; their right is (-n) x up = (nz, -nx) in x/z.
    const rx = nz;
    const rz = -nx;
    const forward = dx * rx + dz * rz > 0;
    const facing = ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360;
    out.push({ edge: i, x: forward ? x0 : x1, z: forward ? z0 : z1, ux: rx, uz: rz, nx, nz, length, facing });
  }
  return out;
}

/** Height of the main roof (top of parapet) a record builds, metres above ground. */
export function recordRoofM(r: FacadeShape): number {
  return r.groundM + (r.floors - 1) * r.floorToFloorM + r.parapetM;
}

/** Height of a volume's roof (top of its parapet), metres above ground. */
export function volumeRoofM(r: FacadeShape, v: Volume): number {
  return r.groundM + (v.floors - 1) * r.floorToFloorM + (v.parapetM ?? r.parapetM);
}

/** The tallest roof a record builds, main or volume (towers aside): what the footprint's measured roof is checked against. */
export function tallestRoofM(r: FacadeShape): number {
  return Math.max(recordRoofM(r), ...(r.volumes ?? []).filter((v) => !v.tower).map((v) => volumeRoofM(r, v)));
}

/** A wing's outline vertices, `from` round to `to` inclusive (wrapping), on an n-point outline. */
export function wingVertices(v: Volume, n: number): number[] {
  const out: number[] = [];
  const from = v.from ?? 0;
  const count = ((v.to ?? 0) - from + n) % n;
  for (let k = 0; k <= count; k++) out.push((from + k) % n);
  return out;
}

/** Whether (x, z) lies inside a ring (even-odd). */
export function insideRing(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Bottom of storey `s` (0 is the ground floor), metres above ground. */
export function storeyBase(r: FacadeShape, s: number): number {
  return s === 0 ? 0 : r.groundM + (s - 1) * r.floorToFloorM;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Resolve a colour reference to a hex, or undefined if it names a colour the record doesn't set. */
export function colourOf(r: FacadeShape, c: ColourRef | undefined, fallback: keyof FacadeColours = 'wall'): Hex {
  const ref = c ?? fallback;
  if (HEX.test(ref)) return ref;
  return r.colours[ref as keyof FacadeColours] ?? r.colours[fallback] ?? r.colours.wall;
}

/**
 * Problems with a record against its footprint (empty when it is sound). Roof checked to `tolerance` metres. Record and
 * outline in one frame: both placed (placeFacade, placeFootprint or buildings.json's world outline) or both as shipped.
 */
export function checkFacade(r: FacadeShape & { refs?: FacadeRecord['refs'] }, outline: readonly (readonly [number, number])[], roofM: number, tolerance = 0.5): string[] {
  const errs: string[] = [];
  const n = outline.length;
  // The tallest roof built (main or a volume) must be the measured one: a volume can't hide a wrong main roof under a taller one, nor rise past the LiDAR.
  const roof = tallestRoofM(r);
  if (Math.abs(roof - roofM) > tolerance) errs.push(`${r.key}: builds a ${roof.toFixed(2)} m roof against the footprint's ${roofM.toFixed(2)} m`);
  errs.push(...checkVolumes(r, outline));
  for (const [name, hex] of Object.entries(r.colours)) if (hex !== undefined && !HEX.test(hex)) errs.push(`${r.key}: colour ${name} '${hex}' is not #rrggbb`);
  const frames = faceFrames(outline);
  const seen = new Set<number>();
  for (const f of r.faces ?? []) {
    for (const e of Array.isArray(f.edge) ? f.edge : [f.edge]) {
      if (!Number.isInteger(e) || e < 0 || e >= n) errs.push(`${r.key}: face edge ${e} is not an edge of the ${n}-point outline`);
      else if (seen.has(e)) errs.push(`${r.key}: edge ${e} has two face specs`);
      seen.add(e);
      const len = frames[e]?.length ?? 0;
      if (f.bays) {
        const fixed = f.bays.reduce((s, b) => s + b.w, 0);
        const shares = f.bays.some((b) => b.w === 0);
        if (shares ? fixed > len + 0.05 : Math.abs(fixed - len) > 0.3) errs.push(`${r.key}: edge ${e} bays add to ${fixed.toFixed(2)} m on a ${len.toFixed(2)} m wall`);
      }
      for (const ft of f.features ?? []) {
        const us = 'u' in ft ? [ft.u] : 'u0' in ft ? [ft.u0, ft.u1] : [];
        for (const u of us) if (u !== undefined && (u < -1 || u > len + 1)) errs.push(`${r.key}: edge ${e} ${ft.type} at u ${u} is off a ${len.toFixed(2)} m wall`);
        if (ft.type === 'porch' && ((ft.wrap ?? 0) < 0 || (ft.umbrellas ?? 0) < 0)) errs.push(`${r.key}: edge ${e} porch has a negative wrap or umbrella count`);
        if (ft.type === 'pylon' && ((ft.depth ?? 1) <= 0 || (ft.steps ?? []).some((st) => !(st.h > 0) || st.inset < 0))) errs.push(`${r.key}: edge ${e} pylon has a depth or step that isn't positive`);
      }
    }
  }
  for (const c of r.corners ?? []) {
    if (!Number.isInteger(c.at) || c.at < 0 || c.at >= n) errs.push(`${r.key}: rounded corner at vertex ${c.at} is not on the outline`);
    else {
      const room = Math.min(frames[(c.at - 1 + n) % n]!.length, frames[c.at]!.length) / 2;
      if (!(c.radius > 0) || c.radius > room) errs.push(`${r.key}: rounded corner at vertex ${c.at} has radius ${c.radius} (0 < r <= ${room.toFixed(2)})`);
    }
  }
  for (const it of r.site ?? []) {
    if (it.type === 'palm' && !((it.h ?? 9) >= 3 && (it.h ?? 9) <= 25)) errs.push(`${r.key}: a palm ${it.h} m tall (3 to 25)`);
    if (it.type === 'umbrella' && !((it.r ?? 1.3) > 0.3 && (it.r ?? 1.3) <= 4 && (it.h ?? 2.4) >= 1.5 && (it.h ?? 2.4) <= 4)) errs.push(`${r.key}: an umbrella ${it.r} m across on a ${it.h} m pole (0.3 to 4 m, 1.5 to 4 m)`);
    if (it.type === 'canopy' && (it.outline.length < 3 || !(it.h > 0))) errs.push(`${r.key}: a canopy needs 3 or more points and a height`);
    if (it.type === 'steps') {
      const f = deckStepFlight(r, it);
      if (it.points.length !== 2 || f.frame.length < 0.6) errs.push(`${r.key}: steps need two points at least 0.6 m apart`);
      else if (!(f.h > 0.05)) errs.push(`${r.key}: steps at (${it.points[0][0]}, ${it.points[0][1]}) are beside no deck (give h)`);
    }
  }
  if (!(r.floors >= 1) || !Number.isInteger(r.floors)) errs.push(`${r.key}: floors ${r.floors} is not a whole number of storeys`);
  if (r.litShare !== undefined && !(r.litShare >= 0 && r.litShare <= 1)) errs.push(`${r.key}: litShare ${r.litShare} is not 0..1`);
  for (const ref of colourRefs(r)) if (!HEX.test(ref) && r.colours[ref as keyof FacadeColours] === undefined) errs.push(`${r.key}: colour '${ref}' is neither #rrggbb nor one of the record's colours`);
  // A full record (an authored JSON) needs its photo links; the shipped shapes (hero-data.ts) leave them out.
  if (r.refs && !r.refs.photos.length) errs.push(`${r.key}: no reference photo links`);
  return errs;
}

function checkVolumes(r: FacadeShape, outline: readonly (readonly [number, number])[]): string[] {
  const errs: string[] = [];
  const n = outline.length;
  const taken = new Set<number>();
  const ends = new Set<number>();
  let towerArea = 0;
  (r.volumes ?? []).forEach((v, i) => {
    const name = `${r.key}: volume ${i}`;
    if (!(v.floors >= 1) || !Number.isInteger(v.floors)) errs.push(`${name} has floors ${v.floors}, not a whole number of storeys`);
    const wing = v.from !== undefined || v.to !== undefined;
    if (wing === (v.outline !== undefined)) {
      errs.push(`${name} needs either from and to (a wing) or an outline (a block)`);
      return;
    }
    if (wing && v.tower) errs.push(`${name}: a tower is a block (an outline), not a wing`);
    if (wing) {
      const ok = (x: number | undefined) => x !== undefined && Number.isInteger(x) && x >= 0 && x < n;
      if (!ok(v.from) || !ok(v.to)) {
        errs.push(`${name}: from ${v.from} and to ${v.to} must be vertices of the ${n}-point outline`);
        return;
      }
      const edges = (v.to! - v.from! + n) % n;
      if (edges < 2 || edges > n - 2) {
        errs.push(`${name}: a wing spans 2 to ${n - 2} edges, not ${edges}`);
        return;
      }
      for (let k = 0; k < edges; k++) {
        const e = (v.from! + k) % n;
        if (taken.has(e)) errs.push(`${name}: edge ${e} is in two wings`);
        taken.add(e);
      }
      ends.add(v.from!).add(v.to!);
      // The chord runs inside the footprint.
      const [ax, az] = outline[v.from!]!;
      const [bx, bz] = outline[v.to!]!;
      for (const t of [0.25, 0.5, 0.75]) if (!insideRing(outline, ax + (bx - ax) * t, az + (bz - az) * t)) errs.push(`${name}: the chord from vertex ${v.to} to ${v.from} leaves the footprint`);
    } else {
      const ring = v.outline!;
      if (ring.length < 3) errs.push(`${name}: a block outline needs 3 or more points`);
      for (const [x, z] of ring) if (!insideRing(outline, x, z)) errs.push(`${name}: block point (${x}, ${z}) is outside the footprint`);
      if (v.tower) towerArea += Math.abs(outlineArea(ring));
    }
  });
  const area = Math.abs(outlineArea(outline));
  if (towerArea > area * 0.1) errs.push(`${r.key}: towers cover ${((100 * towerArea) / area).toFixed(1)}% of the footprint (at most 10%; past that they set the measured roof: make them blocks)`);
  for (const c of r.corners ?? []) if (ends.has(c.at)) errs.push(`${r.key}: rounded corner at vertex ${c.at} is a wing's end (not supported)`);
  return errs;
}

/** Every colour reference a record makes (bays, faces, features, signs, site items, rooftop). */
export function colourRefs(r: FacadeShape): ColourRef[] {
  const out: ColourRef[] = [];
  const add = (c: ColourRef | undefined) => {
    if (c !== undefined) out.push(c);
  };
  const sign = (s: SignSpec | undefined) => {
    add(s?.colour);
    add(s?.panel);
    add(s?.day);
  };
  for (const f of [...(r.faces ?? []), ...(r.defaultFace ? [r.defaultFace] : [])]) {
    add(f.colour);
    for (const b of f.bays ?? []) add(b.colour);
    for (const ft of f.features ?? []) {
      if ('colour' in ft) add(ft.colour);
      if ('stripe' in ft) add(ft.stripe);
      if ('neon' in ft) add(ft.neon);
      if ('umbrella' in ft) add(ft.umbrella);
      if ('sign' in ft) sign(ft.sign);
    }
  }
  for (const it of r.site ?? []) {
    if ('colour' in it) add(it.colour);
    if ('coping' in it) add(it.coping);
    if ('deck' in it) add(it.deck);
    if ('neon' in it) add(it.neon);
    if ('stripe' in it) add(it.stripe);
  }
  add(r.rooftop?.colour);
  for (const v of r.volumes ?? []) {
    add(v.colour);
    add(v.rooftop?.colour);
  }
  return out;
}

// --- Built layout (shared by the client's Deco kit and the heroes' colliders) -------------------------------------------

/** FNV-1a of a string: the seed the Deco kit draws a hero's random choices from (rooftop units, palm turns). */
export function facadeHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A rounded (Streamline) corner as built: its circle's centre and radius, the arc's angles, and its tangent distance. */
export interface CornerArc {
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
 * How a record lays out on its footprint before any detail: each face's frame, the rounded corners (convex ones only,
 * radius clamped to half the shorter edge), each face's run left between them, and which wing each face belongs to.
 * The Deco kit builds from it and heroColliders makes the colliders from it, so the two can't drift apart.
 */
export interface FacadeLayout {
  n: number;
  frames: FaceFrame[];
  /** 1 when the outline's area is positive (outward normal on the edge's left), else -1. */
  sign: 1 | -1;
  arcs: Map<number, CornerArc>;
  /** Per edge, the run of the face left after rounded corners: [ua, ub]. */
  runs: [number, number][];
  /** Per edge, the u of outline[i] (its start): 0 or the edge's length. */
  uStart: number[];
  /** Per edge, the wing its face belongs to (undefined: the main volume). */
  edgeVol: (Volume | undefined)[];
  /** Outline vertices at the ends of wings (their chords start there; no rounded corner there). */
  wingEnds: Set<number>;
}

export function facadeLayout(r: FacadeShape, outline: readonly (readonly [number, number])[]): FacadeLayout {
  const n = outline.length;
  const frames = faceFrames(outline);
  const sign: 1 | -1 = outlineArea(outline) > 0 ? 1 : -1;
  const edgeVol: (Volume | undefined)[] = [];
  const wingEnds = new Set<number>();
  for (const v of r.volumes ?? []) {
    if (v.from === undefined || v.to === undefined) continue;
    const vs = wingVertices(v, n);
    for (let k = 0; k + 1 < vs.length; k++) edgeVol[vs[k]!] = v;
    wingEnds.add(v.from).add(v.to);
  }
  const uStart: number[] = [];
  const runs: [number, number][] = [];
  const arcs = new Map<number, CornerArc>();
  for (let i = 0; i < n; i++) {
    const f = frames[i]!;
    const [x0, z0] = outline[i]!;
    uStart[i] = Math.abs(f.x - x0) < 1e-6 && Math.abs(f.z - z0) < 1e-6 ? 0 : f.length;
    runs[i] = [0, f.length];
  }
  const trimRun = (e: number, uAt: number, t: number) => {
    const run = runs[e]!;
    if (uAt === 0) run[0] = Math.max(run[0], t);
    else run[1] = Math.min(run[1], frames[e]!.length - t);
  };
  for (const c of r.corners ?? []) {
    const v = c.at;
    if (!(v >= 0 && v < n)) continue;
    const [vx, vz] = outline[v]!;
    const [px, pz] = outline[(v - 1 + n) % n]!;
    const [qx, qz] = outline[(v + 1) % n]!;
    const la = Math.hypot(px - vx, pz - vz);
    const lb = Math.hypot(qx - vx, qz - vz);
    const da = [(px - vx) / la, (pz - vz) / la];
    const db = [(qx - vx) / lb, (qz - vz) / lb];
    const cosA = da[0]! * db[0]! + da[1]! * db[1]!;
    const alpha = Math.acos(Math.max(-1, Math.min(1, cosA)));
    // Convex corners only: the turn must go the outline's way round.
    const turn = (vx - px) * (qz - vz) - (vz - pz) * (qx - vx);
    if (turn * sign <= 0 || alpha < 0.2 || alpha > Math.PI - 0.05) continue;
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
    arcs.set(v, { vertex: v, cx, cz, r: rad, a0, a1, t });
    // Trim the two edges' runs at this vertex. Edge v-1 ends at v; edge v starts at v.
    const ein = (v - 1 + n) % n;
    trimRun(ein, uStart[ein] === 0 ? frames[ein]!.length : 0, t);
    trimRun(v, uStart[v]!, t);
  }
  return { n, frames, sign, arcs, runs, uStart, edgeVol, wingEnds };
}

/** The u on edge e of outline vertex v (one of its two ends). */
export function layoutUAtVertex(L: FacadeLayout, e: number, v: number): number {
  const start = L.uStart[e]!;
  return v === e ? start : start === 0 ? L.frames[e]!.length : 0;
}

/** The rounded corner at the left (u 0) or right end of edge e, if any. */
export function layoutArcAt(L: FacadeLayout, e: number, end: 'L' | 'R'): CornerArc | undefined {
  const atStart = (L.uStart[e] === 0) === (end === 'L');
  return L.arcs.get(atStart ? e : (e + 1) % L.n);
}

/** The roof ring through outline vertices `verts` (default all), rounded corners swept (none at a wing's ends). */
export function layoutRing(L: FacadeLayout, outline: readonly (readonly [number, number])[], verts: readonly number[] = Array.from({ length: L.n }, (_, i) => i)): [number, number][] {
  const out: [number, number][] = [];
  for (const v of verts) {
    const arc = L.wingEnds.has(v) ? undefined : L.arcs.get(v);
    if (!arc) {
      out.push([outline[v]![0], outline[v]![1]]);
      continue;
    }
    const segs = 12;
    // Sweep from the incoming edge's tangent point to the outgoing one's.
    const [px, pz] = outline[(v - 1 + L.n) % L.n]!;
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

/** The inward unit normal of edge a -> b of a ring wound like the footprint (`sign`, as FacadeLayout's). */
export function inwardNormal(ax: number, az: number, bx: number, bz: number, sign: number): [number, number] {
  const l = Math.hypot(bx - ax, bz - az) || 1;
  const dx = (bx - ax) / l;
  const dz = (bz - az) / l;
  // Outward is sign * (dz, -dx) (faceFrames).
  return [-sign * dz, sign * dx];
}

/** A ring moved inward by d (mitred, the mitre capped), for a ring wound like the footprint (`sign`). */
export function insetLayoutRing(ring: readonly (readonly [number, number])[], d: number, sign: number): [number, number][] {
  const m = ring.length;
  const out: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    const [ax, az] = ring[(i - 1 + m) % m]!;
    const [bx, bz] = ring[i]!;
    const [cx, cz] = ring[(i + 1) % m]!;
    const n1 = inwardNormal(ax, az, bx, bz, sign);
    const n2 = inwardNormal(bx, bz, cx, cz, sign);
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

/** Point in polygon (even-odd). */
const inside = insideRing;

/** A box on a roof (world: centre, half sizes along its own yawed axes, height): a stair bulkhead or an AC unit. */
export interface RoofBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
}

/**
 * A roof's furniture as the Deco kit places it (from the building id and `seed`: no Math.random): a stair bulkhead
 * (1.3 x 1.6 m, 2.5 m tall) and AC units, inside `inner` (the deck inside the parapet), off `blocks`, squared to the
 * footprint's longest face (`yaw`, wbox's: u along (cos, -sin), depth along (sin, cos)).
 */
export function rooftopLayout(r: FacadeShape, L: FacadeLayout, inner: readonly (readonly [number, number])[], spec: RooftopSpec, seed: string, blocks: readonly (readonly (readonly [number, number])[])[]): { yaw: number; bulkhead: RoofBox | null; units: RoofBox[] } {
  const rng = createRng(facadeHash(`${r.buildingId}:${seed}`));
  const xs = inner.map((p) => p[0]);
  const zs = inner.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const clear = (x: number, z: number) => inside(inner, x, z) && !blocks.some((ring) => inside(ring, x, z));
  const fits = (x: number, z: number, pad: number) => {
    if (!clear(x, z)) return false;
    for (const [dx, dz] of [[pad, 0], [-pad, 0], [0, pad], [0, -pad], [pad, pad], [-pad, -pad], [pad, -pad], [-pad, pad]] as const) if (!clear(x + dx, z + dz)) return false;
    return true;
  };
  const placed: [number, number, number][] = [];
  const place = (pad: number): [number, number] | null => {
    for (let t = 0; t < 40; t++) {
      const x = x0 + rng.next() * (x1 - x0);
      const z = z0 + rng.next() * (z1 - z0);
      if (fits(x, z, pad) && placed.every(([px, pz, pr]) => Math.hypot(px - x, pz - z) > pr + pad + 0.6)) {
        placed.push([x, z, pad]);
        return [x, z];
      }
    }
    return null;
  };
  // Square to the longest edge, so units line up with the building.
  let yaw = 0;
  let best = 0;
  for (const f of L.frames)
    if (f.length > best) {
      best = f.length;
      yaw = Math.atan2(-f.uz, f.ux);
    }
  let bulkhead: RoofBox | null = null;
  if (spec.bulkhead ?? true) {
    const at = place(1.9);
    if (at) bulkhead = { x: at[0], z: at[1], hw: 1.3, hd: 1.6, h: 2.5 };
  }
  const units: RoofBox[] = [];
  for (let k = 0; k < (spec.units ?? 3); k++) {
    const big = rng.next() < 0.4;
    const [hw, h, hd] = big ? [0.9, 1.2, 0.7] : [0.5, 0.75, 0.45];
    const at = place(Math.max(hw, hd) + 0.2);
    if (at) units.push({ x: at[0], z: at[1], hw, hd, h });
  }
  return { yaw, bulkhead, units };
}

// --- Colliders -------------------------------------------------------------------------------------------------------

/**
 * A hero's footprint (assets/miami/hero-footprints.json: buildings.json's outline and measured roof, copied). As shipped
 * the outline is packet-local; `placeFootprint` puts it in the world, where the kit and `heroColliders` read it.
 */
export interface HeroFootprint {
  id: string;
  outline: [number, number][];
  roofM: number;
}

/** What a hero collider solid is (tests and the debug view; the physics world treats them all alike). */
export type HeroSolidKind = 'mass' | 'parapet' | 'roofbox' | 'bay' | 'pylon' | 'fin' | 'crown' | 'canopy' | 'porch' | 'step' | 'rail' | 'column' | 'deck' | 'pool' | 'bar' | 'wall' | 'palm' | 'post';

/**
 * One solid of a hero's collider: a vertical prism over `rings` (the outline, then any holes, world x/z), from `y0` to
 * `y1` metres above the hero's ground. heroColliderMesh turns them into one triangle mesh.
 */
export interface HeroSolid {
  kind: HeroSolidKind;
  rings: [number, number][][];
  y0: number;
  y1: number;
}

/** How far a solid standing on the ground goes below it (m), so no crack shows at a seam with the ground. */
export const HERO_FOOT = -0.5;
/** The Deco kit's parapet thickness (m). */
const PARAPET = 0.25;
/** Rails as solids: this thick (m), to this height over what they stand on. */
const RAIL_T = 0.1;
const RAIL_H = 1.0;
/**
 * The highest riser the character controller climbs (physics.ts enableAutostep 0.3) less a margin: a pool's floor is
 * made no deeper than this below its rim, so a player who walks into a shallow pool walks out again.
 */
export const HERO_POOL_STEP = 0.27;

type Pt = [number, number];

/**
 * A hero's collider (docs/miami/ARCHITECTURE.md "Heroes", issue #1573): what its facade record draws on its footprint,
 * as solids a player walks on and is stopped by, from the same layout the Deco kit builds (facadeLayout). The main mass
 * and each wing to its own roof deck with its parapet round it; blocks and towers on the roofs; the stair bulkhead and
 * AC units; proud and tower bays, pylons, fins, crowns and canopies; porches with their steps, rails and columns
 * (wrapping round rounded corners); site decks with pools let into them (the pool floor no deeper than HERO_POOL_STEP
 * under the rim, so it can be walked out of), deck steps, bars, site walls, palms and shade canopies on posts.
 *
 * Left out, being overhead and out of reach or too thin to matter: eyebrows, bands, awnings, signs on the wall, neon,
 * sills and window reveals, café tables, umbrellas. A bay set back above its top (a loggia under the roof slab) is
 * solid. Pure and deterministic; each hero's is worked out once a process (blockout-physics.ts heroPartsOf). The record and
 * footprint are placed ones (placeFacade, placeFootprint): the solids are in world metres.
 */
export function heroColliders(record: FacadeShape, footprint: Pick<HeroFootprint, 'outline'>): HeroSolid[] {
  const outline = footprint.outline;
  // The site as drawn: decks and low walls run into the building (no slot to be squeezed through the wall from).
  const r = seatFacade(record, outline);
  const L = facadeLayout(r, outline);
  const out: HeroSolid[] = [];
  const solid = (kind: HeroSolidKind, rings: Pt[][], y0: number, y1: number) => {
    if (y1 - y0 > 1e-3 && rings[0]!.length >= 3) out.push({ kind, rings, y0, y1 });
  };
  const foot = (y: number) => (y <= 0 ? HERO_FOOT : y);
  // A frame's point (u along the face, o out of it) and a box in a face's frame.
  const P = (f: FaceFrame, u: number, o: number): Pt => [f.x + f.ux * u + f.nx * o, f.z + f.uz * u + f.nz * o];
  const box = (kind: HeroSolidKind, f: FaceFrame, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number) => {
    if (u1 - u0 < 1e-3 || o1 - o0 < 1e-3) return;
    solid(kind, [[P(f, u0, o0), P(f, u1, o0), P(f, u1, o1), P(f, u0, o1)]], y0, y1);
  };
  // A box in the world (the kit's wbox: centre, half sizes on its yawed axes).
  const wbox = (kind: HeroSolidKind, x: number, z: number, hw: number, hd: number, yaw: number, y0: number, y1: number) => {
    const f: FaceFrame = { edge: -1, x, z, ux: Math.cos(yaw), uz: -Math.sin(yaw), nx: Math.sin(yaw), nz: Math.cos(yaw), length: 0, facing: 0 };
    box(kind, f, -hw, hw, y0, y1, -hd, hd);
  };
  const roofOf = (v: Volume | undefined) => (v ? volumeRoofM(r, v) : recordRoofM(r));
  const deckOf = (v: Volume | undefined) => roofOf(v) - (v?.parapetM ?? r.parapetM);

  // --- Massing: the main volume and each wing to its deck, its parapet round it; blocks on the roof under them.
  const vols = r.volumes ?? [];
  const wings = vols.filter((v) => v.from !== undefined && v.to !== undefined);
  const inWing = new Set<number>();
  for (const w of wings) for (const v of wingVertices(w, L.n).slice(1, -1)) inWing.add(v);
  const blocks = vols.flatMap((v) => (v.outline && v.outline.length >= 3 ? [v.outline] : []));
  const roof = (ring: Pt[], v: Volume | undefined, y0: number, spec: RooftopSpec, seed: string, under: readonly (readonly (readonly [number, number])[])[]) => {
    const inner = insetLayoutRing(ring, PARAPET, L.sign);
    const [rf, dk] = [roofOf(v), deckOf(v)];
    solid('mass', [ring], y0, dk);
    // The parapet as far as its coping reaches: 0.05 m proud outside, 0.03 m past its inner face, 0.07 m over the roof.
    solid('parapet', [insetLayoutRing(ring, -0.05, L.sign), insetLayoutRing(ring, PARAPET + 0.03, L.sign)], dk, rf + 0.07);
    const top = rooftopLayout(r, L, inner, spec, seed, under);
    // The bulkhead to the edge of its cap.
    if (top.bulkhead) wbox('roofbox', top.bulkhead.x, top.bulkhead.z, top.bulkhead.hw + 0.1, top.bulkhead.hd + 0.1, top.yaw, dk, dk + top.bulkhead.h + 0.1);
    for (const u of top.units) wbox('roofbox', u.x, u.z, u.hw, u.hd, top.yaw, dk, dk + u.h + 0.06);
  };
  const mainRing = layoutRing(L, outline, Array.from({ length: L.n }, (_, i) => i).filter((v) => !inWing.has(v)));
  roof(mainRing, undefined, HERO_FOOT, r.rooftop ?? {}, 'roof', blocks);
  const wingRings = wings.map((w) => layoutRing(L, outline, wingVertices(w, L.n)));
  wings.forEach((w, i) => roof(wingRings[i]!, w, HERO_FOOT, w.rooftop ?? r.rooftop ?? {}, `wing${i}`, blocks));
  vols.forEach((v, i) => {
    if (!v.outline || v.outline.length < 3) return;
    let ring = v.outline.map(([x, z]): Pt => [x, z]);
    if ((outlineArea(ring) > 0 ? 1 : -1) !== L.sign) ring = ring.reverse();
    const [cx, cz] = ringCentroid(v.outline);
    const k = wingRings.findIndex((wr) => insideRing(wr, cx, cz));
    roof(ring, v, deckOf(k >= 0 ? wings[k] : undefined), v.rooftop ?? { units: 1, bulkhead: false }, `block${i}`, []);
  });

  // --- Faces: proud and tower bays, then the features a player can reach or stand on.
  const specs: (FaceSpec | undefined)[] = [];
  for (const f of r.faces ?? []) for (const e of Array.isArray(f.edge) ? f.edge : [f.edge]) if (e >= 0 && e < L.n) specs[e] = f;
  for (let e = 0; e < L.n; e++) {
    const f = L.frames[e]!;
    const spec = specs[e] ?? (r.defaultFace as FaceSpec | undefined);
    const v = L.edgeVol[e];
    const [rf, dk] = [roofOf(v), deckOf(v)];
    for (const bay of layoutBays(L, e, spec)) {
      const top = bay.top ?? rf;
      const o = bay.out ?? 0;
      // A proud bay to its top (a lower one's coping is a hair over the roof's), then a tower bay's box with its coping.
      if (o > 0.005) {
        if (top > rf + 0.05) box('bay', f, bay.u0, bay.u1, HERO_FOOT, top, 0, o);
        else box('bay', f, bay.u0, bay.u1, HERO_FOOT, Math.abs(top - rf) <= 0.05 ? rf + 0.082 : top, 0, o + 0.05);
      }
      if (top > rf + 0.05) box('bay', f, bay.u0 - 0.05, bay.u1 + 0.05, dk, top + 0.1, -Math.min(4, Math.max(1.2, (bay.u1 - bay.u0) * 0.6)) - 0.05, Math.max(o, 0) + 0.06);
    }
    for (const ft of spec?.features ?? []) {
      switch (ft.type) {
        case 'pylon': {
          const o = Math.max(ft.out ?? 0, 0.02);
          const y0 = ft.y0 ?? ((ft.out ?? 0) > 0.01 ? 0 : dk);
          const back = -(ft.depth ?? 0.9);
          // To the edge of its coping (0.06 m round it), and each tier of a stepped top to its own (0.04 m).
          box('pylon', f, ft.u0 - 0.06, ft.u1 + 0.06, foot(y0), ft.y1 + 0.12, back - 0.06, o + 0.06);
          let [ya, inset] = [ft.y1 + 0.12, 0];
          for (const st of ft.steps ?? []) {
            inset += st.inset;
            const [a, z] = [ft.u0 + inset, ft.u1 - inset];
            if (z - a < 0.1 || st.h <= 0) break;
            box('pylon', f, a - 0.04, z + 0.04, ya - 0.02, ya + st.h + 0.08, back + inset * 0.5 - 0.04, o - Math.min(inset * 0.5, o * 0.5) + 0.04);
            ya += st.h + 0.08;
          }
          break;
        }
        case 'fin': {
          const [u0, u1] = [ft.u - ft.w / 2, ft.u + ft.w / 2];
          const H = ft.y1 - ft.y0;
          if (ft.shape === 'stepped') {
            box('fin', f, u0, u1, foot(ft.y0), ft.y0 + H * 0.62, -0.05, ft.out);
            box('fin', f, u0, u1, ft.y0 + H * 0.62, ft.y0 + H * 0.84, -0.05, ft.out * 0.78);
            box('fin', f, u0, u1, ft.y0 + H * 0.84, ft.y1, -0.05, ft.out * 0.56);
          } else box('fin', f, u0, u1, foot(ft.y0), ft.y1, -0.05, ft.out);
          break;
        }
        case 'crown': {
          let [y, inset] = [rf, 0];
          for (const st of ft.steps) {
            inset += st.inset;
            if (ft.u1 - ft.u0 - 2 * inset < 0.1) break;
            box('crown', f, ft.u0 + inset, ft.u1 - inset, y - 0.02, y + st.h, -0.8, 0.02);
            y += st.h;
          }
          break;
        }
        case 'canopy':
          box('canopy', f, ft.u0, ft.u1, ft.y, ft.y + (ft.thick ?? 0.3), 0, ft.out);
          break;
        case 'porch':
          porch(e, ft);
          break;
        case 'rail':
          box('rail', f, ft.u0, ft.u1, ft.y, ft.y + RAIL_H, (ft.out ?? 0.15) - RAIL_T / 2, (ft.out ?? 0.15) + RAIL_T / 2);
          break;
        default:
          break;
      }
    }
  }

  // A rail along u0..u1 at o, broken at gaps (the kit's rail: runs shorter than 0.1 m left out).
  function rail(f: FaceFrame, u0: number, u1: number, y: number, o: number, gaps: [number, number][]) {
    let u = u0;
    const runs: [number, number][] = [];
    for (const [g0, g1] of [...gaps].sort((a, z) => a[0] - z[0])) {
      if (g0 > u) runs.push([u, g0]);
      u = Math.max(u, g1);
    }
    if (u1 > u) runs.push([u, u1]);
    for (const [a, z] of runs) if (z - a >= 0.1) box('rail', f, a, z, y, y + RAIL_H, o - RAIL_T / 2, o + RAIL_T / 2);
  }

  // A porch along edge e (the kit's porch: slab, steps down at its middle, columns, rails, wraps round its corners).
  function porch(e: number, ft: Extract<Feature, { type: 'porch' }>, open: { L?: boolean; R?: boolean } = {}) {
    const f = L.frames[e]!;
    const [ua, ub] = L.runs[e]!;
    const wrapL = !!ft.wrap && (ft.u0 ?? ua) <= ua + 0.05;
    const wrapR = !!ft.wrap && (ft.u1 ?? ub) >= ub - 0.05;
    const u0 = ft.u0 ?? ua;
    const u1 = ft.u1 ?? ub;
    const openL = open.L || wrapL;
    const openR = open.R || wrapR;
    const h = ft.h ?? 0.5;
    box('porch', f, u0, u1, HERO_FOOT, h, 0, ft.out);
    const mid = (u0 + u1) / 2;
    const stepW = ft.steps ? Math.min(3.2, (u1 - u0) * 0.3) : 0;
    if (ft.steps) {
      const n = Math.max(1, Math.ceil(h / 0.17));
      for (let k = 1; k < n; k++) box('step', f, mid - stepW / 2, mid + stepW / 2, HERO_FOOT, h - (k * h) / n, ft.out + (k - 1) * 0.3, ft.out + k * 0.3);
    }
    const cols = ft.columns ?? 0;
    for (let k = 0; k < cols; k++) {
      const u = cols === 1 ? mid : u0 + 0.4 + (k * (u1 - u0 - 0.8)) / (cols - 1);
      if (stepW && Math.abs(u - mid) < stepW / 2 + 0.2) continue;
      box('column', f, u - 0.17, u + 0.17, h, r.groundM, ft.out - 0.47, ft.out - 0.13);
    }
    if (ft.rail ?? true) {
      rail(f, u0 + (openL ? 0 : 0.05), u1 - (openR ? 0 : 0.05), h, ft.out - 0.08, stepW ? [[mid - stepW / 2, mid + stepW / 2]] : []);
      for (const [u, isOpen] of [[u0 + 0.05, openL], [u1 - 0.05, openR]] as const) if (!isOpen) box('rail', f, u - RAIL_T / 2, u + RAIL_T / 2, h, h + RAIL_H, 0.05, ft.out - 0.08);
    }
    if (ft.wrap && !open.L && !open.R) {
      if (wrapL) porchWrap(e, 'L', ft);
      if (wrapR) porchWrap(e, 'R', ft);
    }
  }

  // A wrapping porch round edge e's end: a sector round a rounded corner, then a leg on the next face.
  function porchWrap(e: number, end: 'L' | 'R', ft: Extract<Feature, { type: 'porch' }>) {
    const h = ft.h ?? 0.5;
    const arc = layoutArcAt(L, e, end);
    let left = ft.wrap ?? 0;
    if (arc) {
      const sector = (ri: number, ro: number): Pt[] => {
        const segs = 12;
        const at = (t: number, rad: number): Pt => [arc.cx + Math.cos(t) * rad, arc.cz + Math.sin(t) * rad];
        const pts: Pt[] = [];
        for (let k = 0; k <= segs; k++) pts.push(at(arc.a0 + ((arc.a1 - arc.a0) * k) / segs, ro));
        for (let k = segs; k >= 0; k--) pts.push(at(arc.a0 + ((arc.a1 - arc.a0) * k) / segs, ri));
        return pts;
      };
      const ro = arc.r + ft.out;
      solid('porch', [sector(Math.max(0, arc.r - 0.02), ro)], HERO_FOOT, h);
      if (ft.rail ?? true) solid('rail', [sector(ro - 0.08 - RAIL_T / 2, ro - 0.08 + RAIL_T / 2)], h, h + RAIL_H);
      left -= Math.abs(arc.a1 - arc.a0) * arc.r;
    }
    if (left <= 0.3) return;
    const vertex = (L.uStart[e] === 0) === (end === 'L') ? e : (e + 1) % L.n;
    const other = vertex === e ? (e - 1 + L.n) % L.n : (e + 1) % L.n;
    const [oa, ob] = L.runs[other]!;
    const fromLeft = layoutUAtVertex(L, other, vertex) === 0;
    const past = arc ? 0 : ft.out;
    const leg: Extract<Feature, { type: 'porch' }> = {
      ...ft,
      u0: fromLeft ? oa - past : Math.max(oa, ob - left),
      u1: fromLeft ? Math.min(ob, oa + left) : ob + past,
      steps: false,
      columns: 0,
      wrap: 0,
    };
    porch(other, leg, fromLeft ? { L: true } : { R: true });
  }

  // --- Site: decks (pools let in), pools, steps, bars, walls, palms and shade canopies.
  const site = r.site ?? [];
  const decks = site.filter((d): d is Extract<SiteItem, { type: 'deck' }> => d.type === 'deck');
  const deckAt = (x: number, z: number) => decks.find((d) => insideRing(d.outline, x, z));
  const baseAt = (x: number, z: number) => {
    const d = deckAt(x, z);
    return d ? (d.h ?? 0.3) : 0;
  };
  for (const it of site) {
    switch (it.type) {
      case 'deck': {
        const pools = site.filter((p): p is Extract<SiteItem, { type: 'pool' }> => p.type === 'pool' && insideRing(it.outline, ...ringCentroid(p.outline)));
        solid('deck', [it.outline.map(([x, z]): Pt => [x, z]), ...pools.map((p) => p.outline.map(([x, z]): Pt => [x, z]))], HERO_FOOT, it.h ?? 0.3);
        break;
      }
      case 'pool': {
        const deck = deckAt(...ringCentroid(it.outline));
        const rim = deck ? (deck.h ?? 0.3) : 0.5;
        const floor = Math.max(Math.max(0.04, rim - 1.3), rim - HERO_POOL_STEP);
        const ring = it.outline.map(([x, z]): Pt => [x, z]);
        solid('pool', [ring], HERO_FOOT, floor);
        // A pool standing on the ground: its kerb, 0.35 m wide, to the coping.
        if (!deck) {
          const s = outlineArea(ring) > 0 ? 1 : -1;
          solid('pool', [insetLayoutRing(ring, -0.35, s), ring], HERO_FOOT, rim + 0.05);
        }
        break;
      }
      case 'steps':
        siteSteps(it);
        break;
      case 'bar':
        wbox('bar', it.x, it.z, it.w / 2 + 0.15, it.d / 2 + 0.15, it.yaw, HERO_FOOT, 1.16);
        break;
      case 'wall':
        for (let i = 0; i + 1 < it.points.length; i++) {
          const [ax, az] = it.points[i]!;
          const [cx, cz] = it.points[i + 1]!;
          const len = Math.hypot(cx - ax, cz - az);
          if (len < 0.05) continue;
          const yaw = Math.atan2(-(cz - az), cx - ax);
          wbox('wall', (ax + cx) / 2, (az + cz) / 2, len / 2 + 0.12, 0.12, yaw, HERO_FOOT, it.h);
          wbox('wall', (ax + cx) / 2, (az + cz) / 2, len / 2 + 0.16, 0.17, yaw, it.h, it.h + 0.08);
        }
        break;
      case 'palm': {
        const base = baseAt(it.x, it.z);
        wbox('palm', it.x, it.z, 0.55, 0.55, 0, foot(base - 0.05), base + 0.25);
        // The trunk (the city's palm model), solid to well over head height.
        wbox('palm', it.x, it.z, 0.18, 0.18, 0, base, base + 4);
        break;
      }
      case 'canopy': {
        const [cx, cz] = ringCentroid(it.outline);
        const base = baseAt(cx, cz);
        solid('canopy', [it.outline.map(([x, z]): Pt => [x, z])], base + it.h, base + it.h + (it.thick ?? 0.22));
        for (const [px, pz] of postRing(it.outline, 0.2)) wbox('post', px, pz, 0.05, 0.05, 0, base, base + it.h);
        break;
      }
      default:
        break;
    }
  }

  function siteSteps(it: Extract<SiteItem, { type: 'steps' }>) {
    const flight = deckStepFlight(r, it);
    for (const t of flight.treads) box('step', flight.frame, 0, flight.frame.length, HERO_FOOT, t.top, t.o0, t.o1);
  }
  return out;
}

/** Mean of a ring's points (the Deco kit's `centroid`). */
export function ringCentroid(ring: readonly (readonly [number, number])[]): [number, number] {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p[0];
    z += p[1];
  }
  return [x / ring.length, z / ring.length];
}

/** A ring's points moved toward its centroid by d (a shade canopy's posts, set in from its edge). */
export function postRing(ring: readonly (readonly [number, number])[], d: number): [number, number][] {
  if (ring.length < 3) return ring.map(([x, z]) => [x, z]);
  const [cx, cz] = ringCentroid(ring);
  return ring.map(([x, z]) => {
    const l = Math.hypot(x - cx, z - cz) || 1;
    const k = Math.max(0, l - d) / l;
    return [cx + (x - cx) * k, cz + (z - cz) * k];
  });
}

/** The bays of face e laid along it (their u ranges clipped to the face's run), for a face spec with bays; else none. */
export function layoutBays(L: FacadeLayout, e: number, spec: Omit<FaceSpec, 'edge'> | undefined): (Bay & { u0: number; u1: number })[] {
  if (!spec?.bays?.length) return [];
  const len = L.frames[e]!.length;
  const [ua, ub] = L.runs[e]!;
  const bays = spec.bays;
  const fixed = bays.reduce((s, x) => s + x.w, 0);
  const shares = bays.filter((x) => x.w === 0).length;
  const share = shares ? Math.max(0, (len - fixed) / shares) : 0;
  const scale = shares ? 1 : len / Math.max(fixed, 1e-6);
  const out: (Bay & { u0: number; u1: number })[] = [];
  let u = 0;
  for (const bay of bays) {
    const w = (bay.w === 0 ? share : bay.w) * scale;
    const u0 = Math.max(u, ua);
    const u1 = Math.min(u + w, ub);
    if (u1 - u0 > 0.02) out.push({ ...bay, u0, u1 });
    u += w;
  }
  return out;
}

/**
 * A deck's flight of steps (SiteItem 'steps') as the Deco kit draws it and the collider has it: a frame along the
 * edge (u from points[0] to points[1], `o` out away from the deck), the height it climbs, and each tread below the
 * deck's own level (its depth range out from the edge and its top).
 */
export function deckStepFlight(r: FacadeShape, it: Extract<SiteItem, { type: 'steps' }>): { frame: FaceFrame; h: number; treads: { o0: number; o1: number; top: number }[] } {
  const [[ax, az], [bx, bz]] = it.points;
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
  // Out is the side of the edge off the deck: (uz, -ux) or its opposite.
  const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
  const decks = (r.site ?? []).filter((d): d is Extract<SiteItem, { type: 'deck' }> => d.type === 'deck');
  const deckAt = (x: number, z: number) => decks.find((d) => insideRing(d.outline, x, z));
  const flip = !!deckAt(mx + uz * 0.2, mz - ux * 0.2);
  const [nx, nz] = flip ? [-uz, ux] : [uz, -ux];
  const h = it.h ?? deckAt(mx - nx * 0.2, mz - nz * 0.2)?.h ?? 0;
  // Frame as faceFrames makes one (someone outside facing the steps has u to their right): origin at the left end.
  const forward = (bx - ax) * nz + (bz - az) * -nx > 0;
  const frame: FaceFrame = { edge: -1, x: forward ? ax : bx, z: forward ? az : bz, ux: nz, uz: -nx, nx, nz, length, facing: ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360 };
  const n = Math.max(1, Math.ceil(h / 0.17));
  const treads: { o0: number; o1: number; top: number }[] = [];
  for (let k = 1; k < n; k++) treads.push({ o0: (k - 1) * 0.3, o1: k * 0.3, top: h - (k * h) / n });
  return { frame, h, treads };
}
