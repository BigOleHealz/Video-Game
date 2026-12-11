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
 * `faceFrames()` computes them. `site` items are in world metres (x east, z south).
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
 * - A **block** (`outline`, world metres, inside the footprint): stands on the roof under it (the main roof or a wing's)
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
 * Things outside the building on its lot, in world metres: the Brooklyner's pool deck, a forecourt. Each stands on the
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
  | { type: 'canopy'; outline: [number, number][]; h: number; thick?: number; colour?: ColourRef };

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
  /** Reference photo links (Wikimedia Commons) and notes. Links only. */
  refs: { photos: string[]; notes?: string };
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
export function recordRoofM(r: FacadeRecord): number {
  return r.groundM + (r.floors - 1) * r.floorToFloorM + r.parapetM;
}

/** Height of a volume's roof (top of its parapet), metres above ground. */
export function volumeRoofM(r: FacadeRecord, v: Volume): number {
  return r.groundM + (v.floors - 1) * r.floorToFloorM + (v.parapetM ?? r.parapetM);
}

/** The tallest roof a record builds, main or volume (towers aside): what the footprint's measured roof is checked against. */
export function tallestRoofM(r: FacadeRecord): number {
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
export function storeyBase(r: FacadeRecord, s: number): number {
  return s === 0 ? 0 : r.groundM + (s - 1) * r.floorToFloorM;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Resolve a colour reference to a hex, or undefined if it names a colour the record doesn't set. */
export function colourOf(r: FacadeRecord, c: ColourRef | undefined, fallback: keyof FacadeColours = 'wall'): Hex {
  const ref = c ?? fallback;
  if (HEX.test(ref)) return ref;
  return r.colours[ref as keyof FacadeColours] ?? r.colours[fallback] ?? r.colours.wall;
}

/** Problems with a record against its footprint (empty when it is sound). Roof checked to `tolerance` metres. */
export function checkFacade(r: FacadeRecord, outline: readonly (readonly [number, number])[], roofM: number, tolerance = 0.5): string[] {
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
  }
  if (!(r.floors >= 1) || !Number.isInteger(r.floors)) errs.push(`${r.key}: floors ${r.floors} is not a whole number of storeys`);
  if (r.litShare !== undefined && !(r.litShare >= 0 && r.litShare <= 1)) errs.push(`${r.key}: litShare ${r.litShare} is not 0..1`);
  for (const ref of colourRefs(r)) if (!HEX.test(ref) && r.colours[ref as keyof FacadeColours] === undefined) errs.push(`${r.key}: colour '${ref}' is neither #rrggbb nor one of the record's colours`);
  if (!r.refs.photos.length) errs.push(`${r.key}: no reference photo links`);
  return errs;
}

function checkVolumes(r: FacadeRecord, outline: readonly (readonly [number, number])[]): string[] {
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
export function colourRefs(r: FacadeRecord): ColourRef[] {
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
