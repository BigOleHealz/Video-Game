import type { HouseFurniture, HousePart, HouseSurface } from './houses';

/**
 * Casa Luma's upper level and its roof terrace, furnished (casa-luma.ts calls `casaUpstairs`; casa-luma-view.ts draws
 * the `decor` and the view-only furniture).
 *
 * The roof terrace (the ground floor's roof, west of the upper level): a teak deck between travertine planters, a
 * bar under the north rail with an onyx back wall, a slatted pergola with a dining table for six off the upper
 * level's wall, a fire-table lounge on a rug, two daybeds under a parasol, lanterns, and lush planting.
 *
 * The upper level, north to south: the lounge (rug, sofa and chairs, sideboard and art), the study (a walnut library
 * wall, a desk, a reading nook), then through the partition door the master suite: a dressing room (walnut
 * wardrobes, a bench), the bedroom, a sitting area facing the bay and the bath (tub at the glass, double vanity,
 * glass shower).
 *
 * Only `import type` from houses.ts here (houses.ts imports casa-luma.ts, which imports this).
 */

/** What the client draws beyond parts and models: coloured boxes, mirrors, glowing lamps. */
export interface CasaDecor {
  /** A coloured box (rugs, cushions, books, art), x/z centre and its yaw about +Y. */
  boxes: { x: number; z: number; y: number; w: number; d: number; h: number; color: number; yaw?: number }[];
  /** A mirror panel. */
  mirrors: { x: number; z: number; y: number; w: number; d: number; h: number }[];
  /** A lamp: a glowing shade on a stem. `stem` is the bronze pole's height under the shade; `lantern` is a candle lantern. */
  lamps: { x: number; z: number; y: number; stem: number; radius: number; height: number; kind: 'lamp' | 'lantern' }[];
  /** A run of books or bottles standing on a shelf at height y: the box it fills, along its longer side. */
  books: { x0: number; x1: number; z0: number; z1: number; y: number; h: number }[];
}

export interface CasaUpstairs {
  parts: HousePart[];
  furniture: HouseFurniture[];
  decor: CasaDecor;
}

interface Bounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** Deterministic noise for the books and the planting: no Math.random in shared code. */
function hash(i: number): number {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const QUARTER = Math.PI / 2;

export function casaUpstairs(g: Bounds, u: Bounds, floor: number, ceiling: number): CasaUpstairs {
  const parts: HousePart[] = [];
  const furniture: HouseFurniture[] = [];
  const decor: CasaDecor = { boxes: [], mirrors: [], lamps: [], books: [] };

  const box = (surface: HouseSurface, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, solid = true, face?: HousePart['face']) => {
    const p: HousePart = { surface, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom: y0, top: y1, solid };
    if (face) p.face = face;
    parts.push(p);
  };
  /** An invisible collider (drawn by something else). */
  const block = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => box('basin', x0, x1, z0, z1, y0, y1, true);
  const piece = (kind: string, x: number, z: number, yaw: number, w: number, d: number, h: number, y: number, opts: { solid?: boolean; outdoor?: boolean; view?: boolean } = {}) => {
    const f: HouseFurniture = { kind, x, z, yaw, w, d, h, y, solid: opts.solid ?? true };
    if (opts.outdoor) f.outdoor = true;
    if (opts.view ?? true) f.view = true;
    furniture.push(f);
  };
  const rect = (color: number, x0: number, x1: number, z0: number, z1: number, y: number, h = 0.012) =>
    decor.boxes.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, y, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), h, color });
  const lamp = (x: number, z: number, y: number, stem: number, radius: number, height: number, kind: 'lamp' | 'lantern' = 'lamp') =>
    decor.lamps.push({ x, z, y, stem, radius, height, kind });

  // =================================================================================================================
  // The roof terrace
  // =================================================================================================================
  const D = floor + 0.05; // the deck's top
  const PH = 0.6; // planter height
  const deckW = g.west + 0.7;
  const deckE = u.west - 0.3;
  const deckN = g.north + 0.7;
  const deckS = g.south - 0.7;
  const SOIL = D + PH;
  const tx = (x0: number, x1: number, z0: number, z1: number) => box('travertine', x0, x1, z0, z1, D, SOIL);
  // Planters round the three rails: west, north (broken for the bar) and south.
  tx(deckW, deckW + 0.6, deckN, deckS);
  tx(deckW + 0.6, -49.5, deckN, deckN + 0.55);
  tx(-42, deckE, deckN, deckN + 0.55);
  tx(deckW + 0.6, deckE, deckS - 0.55, deckS);

  // Tall planting and a mass of flowering shrubs in the planters. The footprints are the planter's; they don't collide.
  const planted: { kind: string; h: number; at: [number, number][] }[] = [
    { kind: 'park/sago', h: 1.6, at: [[-58, deckS - 0.28], [-53.4, deckS - 0.28], [-48.8, deckS - 0.28], [-44.2, deckS - 0.28], [-40, deckS - 0.28], [deckW + 0.3, -408], [-52, deckN + 0.28], [-41, deckN + 0.28]] },
    { kind: 'park/elephant-ear', h: 1.5, at: [[-55.7, deckS - 0.28], [-51.1, deckS - 0.28], [-46.5, deckS - 0.28], [-42, deckS - 0.28], [deckW + 0.3, -404], [-58.6, deckN + 0.28], [-55.5, deckN + 0.28]] },
    { kind: 'park/hibiscus', h: 1.15, at: [[-59.8, deckS - 0.28], [deckW + 0.3, -400.6], [deckW + 0.3, -410.8], [-50.4, deckN + 0.28]] },
  ];
  for (const p of planted) for (const [x, z] of p.at) piece(p.kind, x, z, hash(x * 3 + z) * 6.28, 0.5, 0.5, p.h, SOIL - 0.05, { solid: false, outdoor: true });
  // Low flowering ixora between them.
  const filler: [number, number][] = [];
  for (let x = deckW + 1.1; x < deckE - 0.4; x += 1.35) {
    if (x < -49.5 || x > -42) filler.push([x, deckN + 0.28]);
    filler.push([x + 0.55, deckS - 0.28]);
  }
  for (let z = deckN + 1.2; z < deckS - 0.8; z += 1.3) filler.push([deckW + 0.3, z]);
  for (const [x, z] of filler) piece('park/ixora', x, z, hash(x + z * 7) * 6.28, 0.5, 0.5, 0.55, SOIL - 0.05, { solid: false, outdoor: true });
  // Big potted palms-in-pots at the east corners by the door.
  piece('estate/plant-potted', deckE - 0.45, deckS - 1.1, 0, 0.6, 0.6, 1.5, D, { outdoor: true });
  piece('estate/plant-potted', deckE - 0.45, deckN + 1.15, 0, 0.6, 0.6, 1.5, D, { outdoor: true });

  // ---- The bar: a travertine counter with a teak top, back bar and onyx wall, four stools ---------------------------
  box('travertine', -48.8, -42.6, -411.2, -410.45, D, D + 1.02);
  box('teak', -48.95, -42.45, -411.3, -410.2, D + 1.02, D + 1.08, false);
  box('teak', -48.6, -42.8, -412.3, -411.8, D, D + 0.9);
  box('marble', -48.7, -42.7, -412.35, -411.75, D + 0.9, D + 0.95, false);
  box('onyx', -48.4, -43.0, -412.62, -412.3, D + 0.95, D + 2.7, false);
  for (const y of [D + 1.45, D + 1.95]) box('walnut', -48.2, -43.2, -412.55, -412.28, y, y + 0.04, false);
  for (const x of [-47.8, -46.2, -44.6, -43]) piece('estate/stool-metal', x, -409.62, 0, 0.45, 0.47, 0.78, D, { outdoor: true });
  // Bottles and glasses on the shelves.
  for (const y of [D + 1.49, D + 1.99]) decor.books.push({ x0: -48.1, x1: -43.3, z0: -412.5, z1: -412.34, y, h: 0.3 });
  lamp(-47.4, -410.8, D + 1.08, 0, 0.08, 0.2, 'lantern');
  lamp(-43.9, -410.8, D + 1.08, 0, 0.08, 0.2, 'lantern');

  // ---- The pergola over the dining table: two posts, the house wall holding its other end ---------------------------
  const PT = D + 2.45;
  for (const z of [-405.7, -399.7]) box('bronze', -47.12, -46.94, z - 0.09, z + 0.09, D, PT + 0.1);
  for (const z of [-405.8, -399.6]) box('bronze', -47.25, deckE + 0.1, z - 0.09, z + 0.09, PT, PT + 0.22, false);
  box('bronze', -47.25, -47.0, -405.9, -399.5, PT, PT + 0.22, false);
  for (let x = -46.7; x < deckE; x += 0.55) box('teak', x - 0.05, x + 0.05, -405.95, -399.45, PT + 0.22, PT + 0.33, false);
  // The dining table: a marble top on bronze trestles, six chairs.
  box('marble', -44.3, -41.1, -403.2, -402.1, D + 0.74, D + 0.8, false);
  for (const x of [-44.05, -41.35]) box('bronze', x - 0.05, x + 0.05, -403.0, -402.3, D, D + 0.74, false);
  block(-44.3, -41.1, -403.2, -402.1, D, D + 0.8);
  for (const x of [-43.65, -41.75]) {
    piece('casa/dining-chair', x, -404.05, 0, 0.58, 0.6, 1.03, D, { outdoor: true });
    piece('casa/dining-chair', x, -401.25, Math.PI, 0.58, 0.6, 1.03, D, { outdoor: true });
  }
  piece('casa/dining-chair', -45.05, -402.65, QUARTER, 0.58, 0.6, 1.03, D, { outdoor: true });
  piece('casa/dining-chair', -40.35, -402.65, -QUARTER, 0.58, 0.6, 1.03, D, { outdoor: true });
  lamp(-43.4, -402.65, D + 0.8, 0, 0.09, 0.24, 'lantern');
  lamp(-41.9, -402.65, D + 0.8, 0, 0.09, 0.24, 'lantern');

  // ---- The fire lounge on a rug: a travertine fire table, two sofas, two lounge chairs, side tables ------------------
  rect(0xb8a584, -57, -48.3, -409.6, -402.4, D);
  rect(0x3f5456, -56.7, -48.6, -409.3, -402.7, D + 0.003);
  rect(0xb8a584, -56.55, -48.75, -409.15, -402.85, D + 0.006);
  box('travertine', -53.5, -51.5, -407, -405, D, D + 0.55);
  // The burner: a polished steel trough sunk in the table's top (the view lays the glass bed and the flames in it).
  box('steel', -53.24, -51.76, -406.34, -406.26, D + 0.55, D + 0.6, false);
  box('steel', -53.24, -51.76, -405.74, -405.66, D + 0.55, D + 0.6, false);
  box('steel', -53.24, -53.16, -406.26, -405.74, D + 0.55, D + 0.6, false);
  box('steel', -51.84, -51.76, -406.26, -405.74, D + 0.55, D + 0.6, false);
  piece('casa/sofa', -52.5, -408.5, 0, 2.44, 0.83, 1.0, D, { outdoor: true });
  piece('casa/sofa', -52.5, -403.5, Math.PI, 2.44, 0.83, 1.0, D, { outdoor: true });
  piece('estate/lounge-chair-mid-century', -56, -406, QUARTER, 0.86, 1.02, 1.0, D, { outdoor: true });
  piece('estate/lounge-chair-mid-century', -48.9, -406, -QUARTER, 0.86, 1.02, 1.0, D, { outdoor: true });
  for (const [x, z] of [[-54.7, -408.5], [-54.7, -403.5], [-50.3, -408.5], [-50.3, -403.5]] as const) {
    piece('casa/side-table', x, z, 0, 0.38, 0.38, 0.55, D, { outdoor: true });
    lamp(x, z, D + 0.55, 0, 0.08, 0.2, 'lantern');
  }
  // Scatter cushions on the sofas.
  for (const [x, z, c] of [[-53.5, -408.6, 0x2f5d62], [-51.5, -408.6, 0xc59a52], [-53.5, -403.4, 0xc59a52], [-51.5, -403.4, 0x2f5d62]] as const) {
    decor.boxes.push({ x, z, y: D + 0.42, w: 0.42, d: 0.14, h: 0.4, color: c, yaw: z < -406 ? 0.2 : -0.2 });
  }

  // ---- Two daybeds under a parasol -----------------------------------------------------------------------------------
  for (const z0 of [-409.9, -405.9]) {
    const z1 = z0 + 2.4;
    box('teak', -60.5, -58.3, z0, z1, D, D + 0.3);
    box('linen', -60.45, -58.35, z0 + 0.05, z1 - 0.05, D + 0.3, D + 0.55);
    box('teak', -60.5, -60.3, z0, z1, D + 0.3, D + 1.0);
    box('linen', -60.3, -59.9, z0 + 0.08, z1 - 0.08, D + 0.55, D + 0.92, false);
    for (const dz of [0.65, 1.75]) decor.boxes.push({ x: -59.5, z: z0 + dz, y: D + 0.55, w: 0.38, d: 0.55, h: 0.18, color: dz < 1 ? 0xc2a56b : 0x4e7d82 });
  }
  box('travertine', -59.62, -59.28, -406.88, -406.54, D, D + 0.4);
  // The parasol's pole (the canopy is the view's).
  box('bronze', -59.5, -59.4, -406.8, -406.6, D + 0.4, D + 2.6, false);
  // A marble bust on a plinth in the south-west corner.
  box('marble', -59.7, -58.9, -402.2, -401.4, D, D + 0.9);
  piece('estate/bust-marble', -59.3, -401.8, 0.6, 0.27, 0.3, 0.6, D + 0.9, { solid: false, outdoor: true });

  // Floor lanterns on the planters' ends and corners.
  for (const [x, z] of [[-58, deckN + 0.28], [-46, deckS - 0.28], [-60.1, deckN + 0.28], [-60.1, deckS - 0.28], [-38.9, deckN + 0.28]] as const) lamp(x, z, SOIL, 0, 0.1, 0.55, 'lantern');

  // =================================================================================================================
  // The upper level
  // =================================================================================================================
  const Y = floor + 0.02; // the walnut floor's top
  const IE = u.east - 0.15;
  const IS = u.south - 0.15;
  const wallZ = (z: number, x0: number, x1: number, surface: HouseSurface = 'walnut') => box(surface, x0, x1, z - 0.08, z + 0.08, floor, ceiling, true, { alongX: true, side: 1 });
  const wallX = (x: number, z0: number, z1: number, surface: HouseSurface = 'walnut') => box(surface, x - 0.08, x + 0.08, z0, z1, floor, ceiling, true, { alongX: false, side: 1 });

  // ---- The lounge, north of the stairwell: rug, sofa group, sideboard and art ---------------------------------------
  rect(0xbfae8e, -36.9, -27.2, -419.6, -413.4, Y);
  rect(0x3f5456, -36.6, -27.5, -419.3, -413.7, Y + 0.004);
  rect(0xbfae8e, -36.45, -27.65, -419.15, -413.85, Y + 0.008);
  piece('casa/sofa', -32, -418.9, 0, 2.44, 0.83, 1.0, Y, { view: false });
  piece('casa/coffee-table', -32, -416.4, 0, 1.2, 1.2, 0.37, Y, { view: false });
  piece('estate/armchair-modern', -35.4, -416.3, QUARTER, 0.82, 0.99, 1.02, Y, { view: false });
  piece('estate/armchair-modern', -28.6, -416.3, -QUARTER, 0.82, 0.99, 1.02, Y, { view: false });
  piece('estate/ottoman-leather', -32, -414.4, 0, 0.88, 0.62, 0.45, Y, { view: false });
  piece('estate/pendant-globe', -33.1, -416.4, 0, 0.43, 0.43, 0.95, ceiling - 0.95, { solid: false, view: false });
  piece('estate/pendant-globe', -30.9, -416.4, 0, 0.43, 0.43, 0.95, ceiling - 1.25, { solid: false, view: false });
  piece('estate/sideboard-modern', -26.6, -416.5, -QUARTER, 2.44, 0.52, 0.68, Y, { view: false });
  piece('casa/vase', -26.7, -417.4, 0, 0.11, 0.11, 0.41, Y + 0.68, { solid: false, view: false });
  piece('estate/bust-marble', -26.7, -415.6, -QUARTER, 0.27, 0.3, 0.51, Y + 0.68, { solid: false, view: false });
  piece('estate/plant-potted', -37.2, -419.2, 0, 0.6, 0.6, 1.4, Y, { view: false });
  piece('estate/plant-potted', -27.1, -419.3, 0, 0.6, 0.6, 1.4, Y, { view: false });
  // Art over the sideboard: a big abstract in a bronze frame, two small ones either side.
  decor.boxes.push({ x: -26.2, z: -416.5, y: Y + 1.45, w: 0.05, d: 1.9, h: 1.3, color: 0x4a3a2c });
  decor.boxes.push({ x: -26.24, z: -416.5, y: Y + 1.5, w: 0.04, d: 1.8, h: 1.2, color: 0x2f5d62 });
  decor.boxes.push({ x: -26.27, z: -416.9, y: Y + 1.75, w: 0.04, d: 0.9, h: 0.55, color: 0xd6a54a });
  decor.boxes.push({ x: -26.27, z: -416.0, y: Y + 1.55, w: 0.04, d: 0.5, h: 0.8, color: 0xc4573a });
  for (const z of [-419.2, -413.8]) decor.boxes.push({ x: -26.24, z, y: Y + 1.7, w: 0.04, d: 0.6, h: 0.75, color: 0x1f2b2e });
  lamp(-35.9, -418.9, Y, 1.35, 0.26, 0.34);
  lamp(-28.9, -418.9, Y, 1.35, 0.26, 0.34);

  // ---- The study, south of the stairwell: a walnut library wall, a desk, a reading nook ------------------------------
  // The library: cabinets below, five shelf rows of books and objects above, a collider behind.
  const LX0 = -26.95;
  const LX1 = -26.2;
  block(LX0, LX1, -411, -400.6, Y, Y + 2.6);
  box('walnut', LX0, LX1, -411, -400.6, Y, Y + 0.62, false);
  box('walnut', LX1 - 0.04, LX1, -411, -400.6, Y + 0.62, Y + 2.6, false);
  for (const z of [-411, -407.5, -404, -400.7]) box('walnut', LX0, LX1, z - 0.03, z + 0.03, Y + 0.62, Y + 2.6, false);
  const rows = [Y + 0.62, Y + 1.16, Y + 1.7, Y + 2.24];
  for (const y of [...rows, Y + 2.6]) box('walnut', LX0, LX1, -411, -400.6, y, y + 0.04, false);
  // Cabinet doors: panels with a hand's width between them.
  for (let z = -410.9; z < -401; z += 1.2) box('teak', LX0 - 0.02, LX0, z, z + 1.12, Y + 0.06, Y + 0.58, false);
  rows.forEach((y, r) => {
    for (const [a, b] of [[-410.97, -407.53], [-407.47, -404.03], [-403.97, -400.63]] as const) decor.books.push({ x0: LX0 + 0.05, x1: LX1 - 0.08, z0: a, z1: b, y: y + 0.04, h: 0.36 + 0.03 * (r % 2) });
  });
  // The desk: walnut top on bronze trestles, a leather chair, a lamp and a laptop.
  box('walnut', -30.15, -29.1, -407.1, -404.5, Y + 0.72, Y + 0.77, false);
  for (const z of [-406.95, -404.65]) box('bronze', -30.05, -29.2, z - 0.04, z + 0.04, Y, Y + 0.72, false);
  block(-30.15, -29.1, -407.1, -404.5, Y, Y + 0.77);
  piece('estate/armchair-modern', -31.2, -405.8, QUARTER, 0.82, 0.99, 1.02, Y, { view: false });
  lamp(-29.6, -406.6, Y + 0.77, 0.3, 0.13, 0.17);
  decor.boxes.push({ x: -29.75, z: -405.3, y: Y + 0.77, w: 0.3, d: 0.22, h: 0.015, color: 0x232323 });
  decor.boxes.push({ x: -29.9, z: -405.3, y: Y + 0.785, w: 0.012, d: 0.22, h: 0.18, color: 0x232323, yaw: 0 });
  decor.boxes.push({ x: -29.4, z: -404.9, y: Y + 0.77, w: 0.2, d: 0.28, h: 0.04, color: 0x6b3a2a });
  rect(0xb8a584, -32.6, -27.5, -408.2, -403.4, Y);
  // The reading nook by the west wall: a deep chair, a side table, a floor lamp, a sculpture.
  piece('estate/armchair-classic', -37.15, -404.5, QUARTER, 0.85, 0.77, 1.06, Y, { view: false });
  piece('casa/side-table', -37.4, -402.6, 0, 0.38, 0.38, 0.55, Y, { view: false });
  piece('casa/vase', -37.4, -402.6, 0, 0.11, 0.11, 0.41, Y + 0.55, { solid: false, view: false });
  lamp(-37.4, -405.9, Y, 1.4, 0.24, 0.32);
  decor.boxes.push({ x: -37.84, z: -403.6, y: Y + 1.35, w: 0.04, d: 1.1, h: 1.4, color: 0x1f2b2e });
  decor.boxes.push({ x: -37.81, z: -403.6, y: Y + 1.5, w: 0.04, d: 0.9, h: 1.1, color: 0xbf8f4a });

  // ---- The master suite -----------------------------------------------------------------------------------------------
  // The dressing room: a walnut wall on its east side, wardrobes lining it, a bench under the glass.
  wallX(-34.6, -399.92, -392.5);
  for (let z = -398.4; z < -393.4; z += 0.98) box('walnut', -35.45, -34.68, z, z + 0.94, Y, Y + 2.7);
  for (let z = -398.4 + 0.94; z < -393.6; z += 0.98) box('bronze', -35.47, -35.45, z + 0.02, z + 0.04, Y + 0.1, Y + 2.6, false);
  box('leather', -37.7, -37.1, -397, -395, Y, Y + 0.45);
  decor.boxes.push({ x: -37.4, z: -396, y: Y + 0.45, w: 0.55, d: 1.9, h: 0.06, color: 0xe9e1d2 });
  rect(0xb8a584, -37.5, -35.5, -399.4, -392.9, Y);
  lamp(-36.5, -392.9, Y, 1.3, 0.22, 0.3);
  piece('estate/plant-potted', -37.3, -399.2, 0, 0.6, 0.6, 1.3, Y, { view: false });

  // The bedroom: a king bed on its rug under a tall upholstered headboard, nightstands with lamps, a bench, a dresser.
  rect(0xbfae8e, -34.2, -26.6, -399.7, -393.8, Y);
  rect(0x3f5456, -33.9, -26.9, -399.4, -394.1, Y + 0.004);
  rect(0xbfae8e, -33.75, -27.05, -399.25, -394.25, Y + 0.008);
  box('walnut', -31.8, -29.2, -399.8, -397, Y, Y + 0.3);
  box('linen', -31.75, -29.25, -399.75, -397.05, Y + 0.3, Y + 0.58);
  box('leather', -32.6, -28.4, -399.92, -399.72, Y, Y + 1.5);
  for (const [x, dz, c] of [[-31.1, 0, 0xf4efe6], [-29.9, 0, 0xf4efe6], [-31.1, 0.4, 0xd7c9ae], [-29.9, 0.4, 0xd7c9ae]] as const) decor.boxes.push({ x, z: -399.2 + dz * 0.6, y: Y + 0.58, w: 0.6, d: 0.3, h: 0.17, color: c, yaw: dz ? 0 : 0.05 });
  decor.boxes.push({ x: -30.5, z: -397.5, y: Y + 0.58, w: 2.4, d: 0.75, h: 0.04, color: 0x8b6f4a }); // the throw
  box('leather', -31.5, -29.5, -396.45, -395.95, Y, Y + 0.45);
  for (const x of [-33.1, -27.9]) {
    piece('casa/side-table', x, -399.5, 0, 0.38, 0.38, 0.55, Y, { view: false });
    lamp(x, -399.5, Y + 0.55, 0.12, 0.13, 0.22);
  }
  piece('estate/sideboard-modern', -26.6, -396.2, -QUARTER, 2.44, 0.52, 0.68, Y, { view: false });
  piece('estate/vase-blue-white', -26.7, -396.2, 0, 0.25, 0.26, 0.44, Y + 0.68, { solid: false, view: false });
  decor.boxes.push({ x: -30.5, z: -399.9, y: Y + 1.75, w: 2.6, d: 0.04, h: 1.15, color: 0x3d4a4c });
  decor.boxes.push({ x: -30.5, z: -399.87, y: Y + 1.82, w: 2.4, d: 0.04, h: 1.0, color: 0xe0d6c2 });
  decor.boxes.push({ x: -30.5, z: -399.84, y: Y + 2.0, w: 1.6, d: 0.03, h: 0.55, color: 0xb9794a });
  piece('estate/plant-potted', -33.9, -394.6, 0, 0.6, 0.6, 1.4, Y, { view: false });
  piece('estate/pendant-globe', -33.1, -399.3, 0, 0.43, 0.43, 0.95, ceiling - 1.9, { solid: false, view: false });
  piece('estate/pendant-globe', -27.9, -399.3, 0, 0.43, 0.43, 0.95, ceiling - 1.9, { solid: false, view: false });

  // The sitting area at the glass end, facing the bay.
  rect(0xbfae8e, -37.4, -31.4, -392.0, -386.0, Y);
  rect(0x3f5456, -37.1, -31.7, -391.7, -386.3, Y + 0.004);
  rect(0xbfae8e, -36.95, -31.85, -391.55, -386.45, Y + 0.008);
  piece('casa/sofa', -34.4, -390.9, 0, 2.44, 0.83, 1.0, Y, { view: false });
  piece('casa/coffee-table', -34.4, -388.9, 0, 1.2, 1.2, 0.37, Y, { view: false });
  piece('estate/lounge-chair-mid-century', -37.0, -388.9, QUARTER, 0.86, 1.02, 1.0, Y, { view: false });
  piece('estate/lounge-chair-mid-century', -31.8, -388.9, -QUARTER, 0.86, 1.02, 1.0, Y, { view: false });
  piece('estate/plant-potted', -37.3, -385.0, 0, 0.6, 0.6, 1.6, Y, { view: false });
  piece('estate/plant-potted', -31.4, -385.0, 0, 0.6, 0.6, 1.6, Y, { view: false });
  lamp(-34.4, -388.9, Y + 0.37, 0, 0.09, 0.2, 'lantern');

  // ---- The bath: a travertine room at the south-east corner, tub at the glass ---------------------------------------
  wallZ(-392.5, -30.8, IE);
  wallX(-30.8, -392.5, -391.8);
  wallX(-30.8, -390.6, IS);
  box('travertine', -30.72, IE, -392.42, IS, Y, Y + 0.02, false);
  // The tub: a marble shell on a plinth, facing the south glass.
  box('marble', -29.5, -27.4, -386.4, -385.2, Y, Y + 0.56);
  box('water', -29.3, -27.6, -386.2, -385.4, Y + 0.56, Y + 0.585, false);
  box('bronze', -27.65, -27.55, -386.1, -386.0, Y + 0.56, Y + 1.0, false);
  // The double vanity under the bath's mirrors: walnut with a marble top, two vessel basins.
  box('walnut', -29.9, -26.4, -392.38, -391.7, Y, Y + 0.84);
  box('marble', -30.0, -26.3, -392.4, -391.65, Y + 0.84, Y + 0.9, false);
  for (const x of [-29.0, -27.3]) {
    decor.boxes.push({ x, z: -392.0, y: Y + 0.9, w: 0.42, d: 0.34, h: 0.14, color: 0xf2eee6 });
    box('bronze', x - 0.02, x + 0.02, -392.3, -392.26, Y + 0.9, Y + 1.15, false);
  }
  decor.mirrors.push({ x: -29.0, z: -392.38, y: Y + 1.2, w: 0.9, d: 0.03, h: 1.2 }, { x: -27.3, z: -392.38, y: Y + 1.2, w: 0.9, d: 0.03, h: 1.2 });
  // The shower: a glass stall in the east corner, open to the north.
  box('pane', -27.52, -27.48, -390.4, -387.8, Y, Y + 2.5, true, { alongX: false, side: 1 });
  box('pane', -27.5, IE, -387.82, -387.78, Y, Y + 2.5, true, { alongX: true, side: 1 });
  box('travertine', -27.48, IE, -390.4, -387.8, Y, Y + 0.05, false);
  box('bronze', -26.62, -26.58, -389.2, -389.16, Y + 1.0, Y + 2.5, false);
  box('bronze', -26.9, -26.3, -389.3, -389.0, Y + 2.46, Y + 2.5, false);
  box('travertine', -26.7, IE, -388.9, -387.9, Y, Y + 0.45); // a bench in the stall
  rect(0xb8a584, -30.2, -28.6, -391.3, -388.4, Y + 0.025);
  piece('estate/plant-potted', -30.2, -384.7, 0, 0.6, 0.6, 1.4, Y, { view: false });
  lamp(-30.3, -386.0, Y, 0, 0.1, 0.5, 'lantern');

  return { parts, furniture, decor };
}
