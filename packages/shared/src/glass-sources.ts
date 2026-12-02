import { cafeGlass } from './world/lantern-cafe';
import { LUCERO } from './world/club-lucero';
import type { Footprint } from './world/block';
import { HOUSES, houseAt, type House, type HouseDoor } from './estates/houses';
import { houseChunks } from './estates/house-chunks';
import type { PaneRect } from './glass';
import { baseGlass } from './world/base-glass';
import { OVERLOOK } from './world/lantern-park';

/**
 * Where the breakable glass is on buildings the kit doesn't draw (the mansions, Club Lucero, the café): hand-placed
 * panes, like the bank's. Each source is a list of thin glass boxes in the world; `boxPanes` turns a box into a pane
 * (a rect on the glass's own plane facing out of the building). Client views draw the same boxes, cut at the same
 * places, so a pane's triangles are its own.
 */

/** A thin box of glass, world coordinates (m). */
export interface GlassBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  /** Which way is out across the glass (+1 or -1), when known; otherwise away from the building's centre. */
  side?: 1 | -1;
}

/** Glass this thin (m) is a pane; thicker is a wall, a counter or a block. */
const THIN = 0.5;
/** A pane shorter than this (m) is a rail's glazing bead, not a window. */
const MIN_HEIGHT = 0.3;

/** A glass box as a pane facing out of a building centred at `centre`, or null when it isn't a thin wall of glass. */
export function boxPanes(g: GlassBox, centre: { x: number; z: number }): PaneRect | null {
  const tx = g.x1 - g.x0;
  const tz = g.z1 - g.z0;
  const height = g.y1 - g.y0;
  if (height < MIN_HEIGHT || Math.min(tx, tz) > THIN || Math.max(tx, tz) < MIN_HEIGHT) return null;
  const alongX = tz <= tx;
  const mx = (g.x0 + g.x1) / 2;
  const mz = (g.z0 + g.z1) / 2;
  const side = g.side ?? ((alongX ? mz - centre.z : mx - centre.x) >= 0 ? 1 : -1);
  // The outward normal, and the run direction that keeps it on the left of up (as the kit's facades do).
  const nx = alongX ? 0 : side;
  const nz = alongX ? side : 0;
  const dx = nz;
  const dz = -nx;
  const width = alongX ? tx : tz;
  return { x: alongX ? mx - dx * (width / 2) : mx, y: g.y0, z: alongX ? mz : mz - dz * (width / 2), dx, dz, nx, nz, width, height };
}

/** A house's glass, one box per chunk (chunks are the panels its view draws and its walls come down in). */
function houseGlass(house: House): GlassBox[] {
  const { chunks, parts } = houseChunks(house, 0);
  const out: GlassBox[] = [];
  house.parts.forEach((p, i) => {
    // Palazzo Mare's parts are all 'stone': its glass is the ones with a face; Casa Luma's are 'pane'.
    const glass = p.solid && p.face && (p.surface === 'pane' || p.surface === 'window' || house.id === 'palazzo');
    if (!glass) return;
    const side = p.face!.side;
    const own = (parts[i] ?? []).map((id) => chunks[id]!);
    if (own.length) {
      for (const c of own) out.push({ x0: c.x - c.hx, x1: c.x + c.hx, y0: c.y - c.hy, y1: c.y + c.hy, z0: c.z - c.hz, z1: c.z + c.hz, side });
    } else out.push({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.bottom, y1: p.top, z0: p.z - p.d / 2, z1: p.z + p.d / 2, side });
  });
  return out;
}

/** Whether a door joins two rooms of its house (Palazzo Mare's are walnut, with no glass), rather than opening outside. */
export function interiorDoor(d: HouseDoor): boolean {
  const y = (d.bottom ?? 0) + 0.1;
  const [ax, az, bx, bz] = d.alongX ? [d.x, d.z - 0.6, d.x, d.z + 0.6] : [d.x - 0.6, d.z, d.x + 0.6, d.z];
  return !!houseAt(ax, az, y) && !!houseAt(bx, bz, y);
}

/** The glass of a door's leaves, as one box in the doorway (both leaves go together). */
export function doorGlassBox(d: HouseDoor): GlassBox {
  const [hx, hz] = d.alongX ? [d.width / 2, 0.04] : [0.04, d.width / 2];
  const y0 = (d.bottom ?? 0) + 0.2;
  return { x0: d.x - hx, x1: d.x + hx, y0, y1: y0 + d.height - 0.35, z0: d.z - hz, z1: d.z + hz, side: d.side };
}

/** A house's doors that have glass: Casa Luma's all do, Palazzo Mare's outside ones (its inside doors are solid walnut). */
export function glazedDoors(house: House): HouseDoor[] {
  return house.doors.filter((d) => house.id === 'casa' || !interiorDoor(d));
}

/** Club Lucero's blacked-out glass either side of the door, on its north and south faces. */
const CLUB_SKIN = 0.25;
const CLUB_GLASS = { inner: 1.5, outer: 6.6, bottom: 0.3, top: 3.95, thick: 0.06 } as const;
export function clubGlass(): GlassBox[] {
  const out: GlassBox[] = [];
  for (const north of [true, false]) {
    for (const s of [-1, 1]) {
      const [a, c] = [s * CLUB_GLASS.inner, s * CLUB_GLASS.outer];
      const mid = (a + c) / 2;
      const half = Math.abs(c - a) / 2;
      // The north face's reader's right is -x, the south's +x (club-lucero.ts FACES).
      const x = LUCERO.x + (north ? -mid : mid);
      const z = north ? LUCERO.z - LUCERO.d / 2 - CLUB_SKIN - 0.04 : LUCERO.z + LUCERO.d / 2 + CLUB_SKIN + 0.04;
      out.push({ x0: x - half, x1: x + half, y0: CLUB_GLASS.bottom, y1: CLUB_GLASS.top, z0: z - CLUB_GLASS.thick / 2, z1: z + CLUB_GLASS.thick / 2, side: north ? -1 : 1 });
    }
  }
  return out;
}

/** The glass of one bespoke building by its layout id, or null when the kit draws it (or it keeps its glass whole). */
export function bespokeGlass(b: Footprint): GlassBox[] | null {
  if (b.unbreakableGlass) return null;
  const house = HOUSES.find((h) => h.buildings[0] === b.id);
  if (house) return houseGlass(house);
  if (b.kind === 'base') return baseGlass(b);
  if (b.id === 'club') return clubGlass();
  if (b.id === 'lantern-cafe') return cafeGlass().map((g) => ({ ...g }));
  return null;
}

/** The overlook's glass balustrade: panes about this wide (m), on the seawall's parapet. */
export const OVERLOOK_PANE = 3;
/** Its geometry (client/lantern-park.ts draws it from the same numbers): the parapet's top, the rail's height and the wall's offset. */
export const OVERLOOK_RAIL = { top: 0.55, railH: 0.62, out: 0.25 } as const;
/** The balustrade's glass in panes: the west face, and the north and south faces back to the shore. */
export function overlookGlass(): GlassBox[] {
  const o = OVERLOOK;
  const r = OVERLOOK_RAIL;
  const runs: [number, number, number, number][] = [
    [o.west - r.out, o.north - r.out, o.west - r.out, o.south + r.out],
    [o.west - r.out, o.north - r.out, o.east, o.north - r.out],
    [o.west - r.out, o.south + r.out, o.east, o.south + r.out],
  ];
  const out: GlassBox[] = [];
  const y0 = r.top;
  const y1 = r.top + r.railH - 0.08;
  for (const [x0, z0, x1, z1] of runs) {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / OVERLOOK_PANE));
    for (let k = 0; k < n; k++) {
      const [a, b] = [k / n, (k + 1) / n];
      const [ax, az, bx, bz] = [x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, x0 + (x1 - x0) * b, z0 + (z1 - z0) * b];
      out.push(alongX ? { x0: ax, x1: bx, y0, y1, z0: az - 0.01, z1: az + 0.01 } : { x0: ax - 0.01, x1: ax + 0.01, y0, y1, z0: Math.min(az, bz), z1: Math.max(az, bz) });
    }
  }
  return out;
}
