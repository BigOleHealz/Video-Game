import { walkInPlan, type Furniture } from '../walk-in';
import type { BlockLayout } from './block';
import { VENUES } from './venues';

/**
 * The walk-in shops' clerks (docs/PLAN.md M6c): one behind each venue's counter, a real pedestrian the server posts
 * (server/shop-clerks.ts), so they can be shot, scared and held up. Pure: the same layout gives the same clerks.
 */

export interface ClerkSpot {
  /** The venue's building id, and the name it trades under (for the robbery notice). */
  building: string;
  name: string;
  /** Where they stand, and which way they face (pedestrian yaw: 0 faces -Z). */
  x: number;
  z: number;
  yaw: number;
  look: number;
}

/** What a clerk stands behind, best first. */
const COUNTERS: readonly Furniture['kind'][] = ['counter-cage', 'counter', 'bar-counter', 'kiosk', 'display-case', 'hot-counter', 'ice-table'];
/** Civilian looks the clerks wear, picked by building. */
const LOOKS = [2, 4, 6, 9, 11, 13, 15, 17, 19, 21];
/** How far behind the counter's back face the clerk stands (m), and the room they need round them. */
const BEHIND = 0.45;
const ROOM = 0.3;

export function shopClerks(layout: BlockLayout): ClerkSpot[] {
  const out: ClerkSpot[] = [];
  let n = 0;
  for (const b of layout.buildings) {
    const venue = VENUES[b.id];
    if (!venue || !b.destructible) continue;
    const plan = walkInPlan(b, layout);
    const ground = plan.furniture.filter((f) => f.storey === 0);
    const solid = ground.filter((f) => f.solid);
    // A split front's halves (the barber and the pawn shop) each get theirs: a counter per room.
    for (const room of plan.rooms.filter((r) => r.storey === 0)) {
      const inRoom = (x: number, z: number, m = 0) => x > room.x0 + m && x < room.x1 - m && z > room.z0 + m && z < room.z1 - m;
      const counter = COUNTERS.map((k) => ground.find((f) => f.kind === k && inRoom(f.x, f.z))).find((f) => !!f);
      if (!counter) continue;
      // Behind it is its back (local -z): the clerk faces the way the counter faces, at the customers.
      const s = Math.sin(counter.yaw);
      const c = Math.cos(counter.yaw);
      const depth = counter.d;
      const x = counter.x - s * (depth / 2 + BEHIND);
      const z = counter.z - c * (depth / 2 + BEHIND);
      if (!inRoom(x, z, ROOM)) continue;
      const blocked = solid.some((f) => {
        const t = Math.abs(Math.sin(f.yaw)) > 0.5;
        const hw = (t ? f.d : f.w) / 2 + ROOM;
        const hd = (t ? f.w : f.d) / 2 + ROOM;
        return f !== counter && Math.abs(x - f.x) < hw && Math.abs(z - f.z) < hd;
      });
      if (blocked) continue;
      out.push({ building: b.id, name: venue.name, x, z, yaw: counter.yaw + Math.PI, look: LOOKS[n++ % LOOKS.length]! });
    }
  }
  return out;
}
