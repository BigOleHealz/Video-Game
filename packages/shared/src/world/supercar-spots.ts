import type { BlockLayout, Pose } from './block';
import { miamiToWorld as mi } from './miami/frame';
import { placeStart, PLACES } from './places';
import { isSupercarSpot } from '../vehicle';

/**
 * Supercars parked beside `?at=` spawn points, so a tester can jump to a place, get in and drive round to inspect it.
 * Each entry names a place (places.ts); its Cheetah stands on the nearest road, in the lane on the player's side, a few
 * metres ahead of where they start and facing along the road. A place with no road within SNAP_RANGE of it, or one
 * the layout lacks, gets no car (a key with no road, a dive site). An entry with `at` is placed exactly there instead
 * (Miami's streets aren't in `layout.roads`; its poses are worked out from the street data by hand). Each entry has its own vehicle id (it is the car's wire id
 * and its spawn), from the pools isSupercarSpot allows; never reuse or change one.
 */
export const SUPERCAR_SPOT_PLACES: readonly { place: string; id: number; at?: Pose }[] = [
  // The main map and Isla Larga: ids 12 to 24.
  { place: 'strip-avenue', id: 12 },
  { place: 'airport-terminal', id: 13 },
  { place: 'jet-center', id: 14 },
  { place: 'cayo-pilar', id: 15 },
  { place: 'pilar-diamond', id: 16 },
  { place: 'pilar-camp', id: 17 },
  { place: 'mudshark', id: 18 },
  { place: 'mudshark-airport', id: 19 },
  { place: 'apron-underpass', id: 20 },
  { place: 'palazzo', id: 21 },
  { place: 'military', id: 24 },
  // (ids 22 and 23 were Casa Luma and the bank: a parked car in their busy x=0 avenue changes city traffic and broke road-rubble.test; left unused, don't park cars on a traffic avenue)
  // The Miami area (MI3 blockout, MI4 crossings, the Deco hotels): their poses (a lane on the nearest street from the
  // blockout's street data, or 8 m ahead of the place's start on a causeway), skipped while the place isn't in the layout,
  // so each appears when its branch merges. A rebuilt street moves its car: redo the pose. Written in packet-local
  // metres (mi), so a move of MIAMI_ORIGIN carries them (they were left in the first frame, out in the sea, until #1570).
  { place: 'ocean-drive', id: 25, at: { ...mi(69.4, -343.2), yaw: -0.19 } },
  { place: 'lummus-park', id: 26, at: { ...mi(107.2, -541.1), yaw: 2.95 } },
  { place: 'south-beach', id: 27, at: { ...mi(-227.7, -8.8), yaw: -0.19 } },
  { place: 'miami-river', id: 28 },
  { place: 'brickell-ave', id: 29, at: { ...mi(-5900.9, 984.7), yaw: -0.2 } },
  { place: 'macarthur', id: 42, at: { ...mi(-4577.0, -1319.8), yaw: 1.47 } },
  { place: 'venetian', id: 43, at: { ...mi(-5069.0, -1643.5), yaw: -1.51 } },
  { place: 'brickell-bridge', id: 44, at: { ...mi(-5819.8, 693.0), yaw: -0.02 } },
  { place: 'rickenbacker', id: 45, at: { ...mi(-5861.0, 3177.8), yaw: -1.55 } },
  { place: 'brooklyner', id: 46, at: { ...mi(132.0, -671.6), yaw: -0.19 } },
  { place: 'coloni', id: 47, at: { ...mi(63.3, -311.3), yaw: -0.19 } },
  { place: 'breakwaiter', id: 48, at: { ...mi(114.0, -576.8), yaw: 2.95 } },
  { place: 'cardoza', id: 49, at: { ...mi(195.7, -1053.8), yaw: -0.13 } },
];

export { isSupercarSpot };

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
  for (const { place, id, at } of SUPERCAR_SPOT_PLACES) {
    if (!isSupercarSpot(id) || !PLACES.some((p) => p.id === place)) continue;
    const s = placeStart(layout, place);
    if (!s) continue;
    if (at) {
      spots.push({ id, place, ...at });
      continue;
    }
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
  }
  return spots;
}
