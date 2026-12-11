import type { BlockLayout, Pose } from './block';
import { placeStart, PLACES } from './places';

/**
 * Supercars parked beside `?at=` spawn points, so a tester can jump to a place, get in and drive round to inspect it.
 * Each entry names a place (places.ts); its Cheetah stands on the nearest road, in the lane on the player's side, a few
 * metres ahead of where they start and facing along the road. A place with no road within SNAP_RANGE of it, or one
 * the layout lacks, gets no car (a key with no road, a dive site). Vehicle id = SUPERCAR_SPOT_ID_BASE + the entry's
 * index here, so **append new entries, never reorder** (an id is the car's wire id and its spawn).
 */
export const SUPERCAR_SPOT_PLACES: readonly string[] = [
  'strip-avenue',
  'airport-terminal',
  'jet-center',
  'cayo-pilar',
  'pilar-diamond',
  'pilar-camp',
  'mudshark',
  'mudshark-airport',
  'apron-underpass',
  'palazzo',
  'casa-luma',
  'bank',
  'military',
];

/** The room for them: vehicle ids 12 to 29 are free (the layout and the base's are 1 to 11, the airport's start at 30). */
export const SUPERCAR_SPOT_ID_BASE = 12;
export const SUPERCAR_SPOT_ID_END = 30;
export const isSupercarSpot = (id: number): boolean => id >= SUPERCAR_SPOT_ID_BASE && id < SUPERCAR_SPOT_ID_END;

/** A road must pass within this of the spawn (m, from its edge) for the place to get a car. */
const SNAP_RANGE = 40;
/** How far ahead of the player's feet the car stands along the road (m). */
const AHEAD = 6;
const DEFAULT_LANE = 2.5;

export interface SupercarSpot extends Pose {
  id: number;
  place: string;
}

/** The supercar spots this layout has: one per listed place that exists here and has a road beside it. */
export function supercarSpots(layout: BlockLayout): SupercarSpot[] {
  const spots: SupercarSpot[] = [];
  SUPERCAR_SPOT_PLACES.forEach((place, i) => {
    const id = SUPERCAR_SPOT_ID_BASE + i;
    if (id >= SUPERCAR_SPOT_ID_END || !PLACES.some((p) => p.id === place)) return;
    const s = placeStart(layout, place);
    if (!s) return;
    let best: { gap: number; pose: Pose } | null = null;
    for (const r of layout.roads) {
      const along = r.axis === 'ns' ? s.z : s.x;
      const off = (r.axis === 'ns' ? s.x : s.z) - r.at;
      if (along < r.from + AHEAD + 6 || along > r.to - AHEAD - 6) continue;
      const gap = Math.abs(off) - r.width / 2;
      if (gap > SNAP_RANGE || (best && gap >= best.gap)) continue;
      // Drive the way the player is facing (their forward is (-sin yaw, -cos yaw)).
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const dir = (r.axis === 'ns' ? fz : fx) >= 0 ? 1 : -1;
      const lane = Math.sign(off || 1) * (r.laneOffset ?? DEFAULT_LANE);
      const a = along + dir * AHEAD;
      const x = r.axis === 'ns' ? r.at + lane : a;
      const z = r.axis === 'ns' ? a : r.at + lane;
      const dx = r.axis === 'ns' ? 0 : dir;
      const dz = r.axis === 'ns' ? dir : 0;
      best = { gap, pose: { x, z, yaw: Math.atan2(-dx, -dz) } };
    }
    if (best) spots.push({ id, place, ...best.pose });
  });
  return spots;
}
