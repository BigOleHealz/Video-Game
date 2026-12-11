import type { StaticBox } from '../casino/geometry';
import { CASEMATE, CASEMATE_SIDES, FORT_APOTHEM, FORT_PARAPET, FORT_SIDES, FORT_WALKWAY, FORT_WALL, fortPoint, fortSide } from './fort-boomer';
import { FORT_GUNS, curtainGunsAlong } from './fort-guns';

/**
 * Fort Boomer's furniture, solid where it stands (the client draws each piece inside its box, fort-view.ts):
 * - `gun`: a gun on a low carriage in each ground-floor room's back, run out to the port in the outer wall (bays 0 and
 *   3.7, clear of the stair's lower flight);
 * - `bunk`: a two-tier bunk against the second floor's breastwork, under the side arches, on the barracks curtains;
 * - `kegs` and `crates`: the powder magazine's casks and the stores' crates in the same places on the other curtains;
 * - `shot`: a pyramid of round shot beside each casemate gun and each gun on the walkway.
 * Every piece keeps the rooms' walks, the stair, its landing and each gunner's spot clear (fort-furniture.test.ts).
 */
export type FortPropKind = 'gun' | 'bunk' | 'kegs' | 'crates' | 'shot';

export interface FortProp {
  kind: FortPropKind;
  box: StaticBox;
}

/** The ground floor's guns' bays along a casemate curtain (the -3.7 bay is the stair's). */
export const CASEMATE_GUN_BAYS: readonly number[] = [CASEMATE.bays[1], CASEMATE.bays[2]];

/** The casemate curtains whose second floor is barracks; the rest keep the magazine and stores. */
export const BARRACKS_SIDES: readonly number[] = CASEMATE_SIDES.filter((_, i) => i % 2 === 0);

/** A shot pyramid's footprint (m square) and height. */
export const SHOT_SIZE = 0.7;
export const SHOT_HEIGHT = 0.45;

/** A box in side k's frame: from `from` to `to` along, y0 to y1, `inner` to `outer` out from the fort's middle. */
function sideBox(k: number, from: number, to: number, y0: number, y1: number, inner: number, outer: number): StaticBox {
  const c = fortPoint(k, (from + to) / 2, (inner + outer) / 2);
  return { x: c.x, y: (y0 + y1) / 2, z: c.z, hx: (to - from) / 2, hy: (y1 - y0) / 2, hz: (outer - inner) / 2, ry: -fortSide(k) };
}

/** Every piece of furniture, curtain by curtain, then the walkway's shot curtain by curtain and bastion by bastion. */
export function fortProps(): FortProp[] {
  const out: FortProp[] = [];
  const C = CASEMATE;
  const inside = FORT_APOTHEM - FORT_WALL;
  // The second floor's pieces stand against the breastwork, inside..this far out: short of the room's walk.
  const shelf = inside + 0.4 + 0.75;
  for (const k of CASEMATE_SIDES) {
    for (const along of CASEMATE_GUN_BAYS) out.push({ kind: 'gun', box: sideBox(k, along - 0.45, along + 0.45, 0, 0.9, C.back - 1.1, C.back - 0.05) });
    // Between the two guns, the shot for them.
    const mid = (CASEMATE_GUN_BAYS[0]! + CASEMATE_GUN_BAYS[1]!) / 2;
    out.push({ kind: 'shot', box: sideBox(k, mid - SHOT_SIZE / 2, mid + SHOT_SIZE / 2, 0, SHOT_HEIGHT, C.back - 0.05 - SHOT_SIZE, C.back - 0.05) });
    const barracks = BARRACKS_SIDES.includes(k);
    for (const s of [-1, 1]) {
      const [from, to] = s < 0 ? [-4.6, -2.6] : [2.6, 4.6];
      const kind: FortPropKind = barracks ? 'bunk' : s < 0 ? 'kegs' : 'crates';
      const tall = kind === 'bunk' ? 1.5 : kind === 'kegs' ? 0.95 : 1.1;
      out.push({ kind, box: sideBox(k, from, to, C.floor, C.floor + tall, inside + 0.4, shelf) });
    }
  }
  // Beside every gun on the walkway (FORT_GUNS: the curtains' first, then the bastions'), at the parapet: on the curtains to the -along side (the stair's roof well is on
  // the +along side), on the bastions to the face's flank side.
  const parapet = FORT_APOTHEM - FORT_PARAPET;
  let g = 0;
  for (let k = 0; k < FORT_SIDES; k++) {
    for (const along of curtainGunsAlong(k)) {
      g++;
      const a = along - 1.4;
      out.push({ kind: 'shot', box: sideBox(k, a - SHOT_SIZE / 2, a + SHOT_SIZE / 2, FORT_WALKWAY, FORT_WALKWAY + SHOT_HEIGHT, parapet - 0.1 - SHOT_SIZE, parapet - 0.1) });
    }
  }
  for (const gun of FORT_GUNS.slice(g)) {
    const [nx, nz] = [Math.sin(gun.heading), -Math.cos(gun.heading)];
    const [tx, tz] = [Math.cos(gun.heading), Math.sin(gun.heading)];
    const [inward, across] = [FORT_PARAPET + 0.1 + SHOT_SIZE / 2, -1.4];
    out.push({ kind: 'shot', box: { x: gun.x - nx * inward + tx * across, y: FORT_WALKWAY + SHOT_HEIGHT / 2, z: gun.z - nz * inward + tz * across, hx: SHOT_SIZE / 2, hy: SHOT_HEIGHT / 2, hz: SHOT_SIZE / 2, ry: -gun.heading } });
  }
  return out;
}
