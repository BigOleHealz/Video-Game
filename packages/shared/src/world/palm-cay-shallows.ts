import { createRng } from '../rng';
import { REEF_SITES } from '../reefs';
import { isleField, isleFieldAt } from '../viaduct-physics';
import { WATER_LEVEL } from '../water';
import { cayBankY } from './cay-bank';
import { CAY_ISLES, cayBeachWeight, cayInland, cayOutline, PALM_CAY, type CayDef } from './cays';
import { reefSpurStones, STONE_SIZE, StoneKind, type Stone } from './turtle-rocks';

/**
 * Palm Cay's shallows, drawn under water with Turtle Rocks' scanned stones (client/cays-stones.ts): the Palm Cay reef's
 * spurs (reefs.ts) as lines of broken blocks on its flat, and the rubble fallen from the ironshore along the north
 * horn's outer shore, lying out on the sand past its foot, where the shore's shelf falls to wading depth and more, as the undercut bench of a real cay sheds it.
 * All of it stays under the water (a swimmer passes over it; nothing here stands up to walk on), so none has colliders.
 */
export function palmShallowStones(c: CayDef = PALM_CAY): readonly Stone[] {
  let s = STONES.get(c);
  if (!s) STONES.set(c, (s = planShallows(c)));
  return s;
}
/** Worked out once per process: a pure function of the key. */
const STONES = new WeakMap<CayDef, readonly Stone[]>();

/** The ironshore's foot only along the outer shore between these x, north of this z (the reef's stretch, west of the caves' notch). */
const RUBBLE_SHORE = { west: 945, east: 1235, north: -425 } as const;
/** Metres along the coast between fallen blocks, and how far out on the sand they lie. */
const RUBBLE_STEP = 5.5;
const RUBBLE_OUT: readonly [number, number] = [9, 22];
/** Highest a submerged stone's top may stand: a hand's breadth under the surface, so none breaks it. */
const TOP_UNDER = WATER_LEVEL - 0.4;

function planShallows(c: CayDef): Stone[] {
  const out: Stone[] = reefSpurStones(REEF_SITES.find((r) => r.name === 'Palm Cay reef')!, c.seed ^ 0x5eef);
  const land = CAY_ISLES.find((l) => l.name === c.name)!;
  const field = isleField(land);
  const floorAt = (x: number, z: number) => Math.max(isleFieldAt(field, x, z) ?? -Infinity, cayBankY(x, z));
  const rng = createRng(c.seed ^ 0x2ab1);
  const coast = cayOutline(c);
  let next = 0;
  let walked = 0;
  for (let i = 0; i < coast.length; i++) {
    const [ax, az] = coast[i]!;
    const [bx, bz] = coast[(i + 1) % coast.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    for (; next < walked + len; next += RUBBLE_STEP * (0.7 + rng.next() * 0.6)) {
      const t = (next - walked) / len;
      const [px, pz] = [ax + (bx - ax) * t, az + (bz - az) * t];
      // Draw every roll whether or not the stone is kept, so one placement doesn't shift the next.
      const [rOut, rKind, rScale, rYaw, rSink] = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next()];
      if (px < RUBBLE_SHORE.west || px > RUBBLE_SHORE.east || pz > RUBBLE_SHORE.north) continue;
      if (cayBeachWeight(c, px, pz) > 0.1) continue;
      const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
      let [nx, nz] = [tz, -tx];
      if (cayInland(c, px + nx, pz + nz) > cayInland(c, px - nx, pz - nz)) [nx, nz] = [-nx, -nz];
      const off = RUBBLE_OUT[0] + rOut * (RUBBLE_OUT[1] - RUBBLE_OUT[0]);
      const [x, z] = [px + nx * off, pz + nz * off];
      const kind = rKind < 0.5 ? StoneKind.Blocks : rKind < 0.8 ? StoneKind.Boulder : StoneKind.Pitted;
      const floor = floorAt(x, z);
      const h = STONE_SIZE[kind]!.h;
      // Bigger the further out (the big blocks roll furthest), but never breaking the surface.
      let scale = (kind === StoneKind.Blocks ? 0.9 : kind === StoneKind.Boulder ? 1.1 : 1.2) + rScale * (0.6 + off / RUBBLE_OUT[1]);
      const sink = 0.15 + rSink * 0.12;
      scale = Math.min(scale, (TOP_UNDER - floor) / (h * (1 - sink)));
      if (scale < 0.6) continue;
      out.push({ kind, x, z, y: floor - h * scale * sink, yaw: Math.atan2(-tx, -tz) + (rYaw - 0.5) * 1.6, scale, shore: false });
    }
    walked += len;
  }
  return out;
}
