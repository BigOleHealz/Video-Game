import { createRng, type Rng } from './rng';
import { REEF_SITES, CoralKind, reefPieces, type ReefPiece, WRECKS } from './reefs';
import { treasureSpots } from './reef';
import { BRIDGE_TOP, HOUSE, MAIN_DECK, sectionToWorld, TANK_TOP, WRECK_SECTIONS, WRECK_REACH, wreckFloorY, wreckTouches, hullHalfBeam, insideWreck, type WreckSection } from './shipwreck';
import { deepSeabedY, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import type { FishSpecies } from './spearfish';

/**
 * Life on the seabed that isn't fish: crabs scuttling over the wreck's decks and the sand round it, spiny lobsters
 * tucked in its holds and at the foot of its hull and the reef's coral heads, hermit crabs, sea stars, long-spined
 * urchins, sea cucumbers, and loggerhead turtles gliding over the wreck and the reefs.
 *
 * None of it is simulated or sent. Like the spearfishing schools, where each one stands is a pure function of the
 * lands (`seabedCritters`) and the world's seconds (`critterPose`), so every client draws the same ones in the same
 * places and a later fishing or spearing pass can ask the server's own copy of the same functions where one is.
 *
 * Species are described in the fishing format (`FishSpecies`: body sizes in metres, `value` per centimetre of
 * length) so they can join the catch tables, plus whether they may be speared. Turtles may not: they're protected,
 * and a spear that finds one passes through (reversible: flip `spearable`).
 */

export const CritterKind = { BlueCrab: 0, SpinyLobster: 1, HermitCrab: 2, CushionStar: 3, SeaUrchin: 4, SeaCucumber: 5, Loggerhead: 6 } as const;
export type CritterKind = (typeof CritterKind)[keyof typeof CritterKind];

export interface CritterSpecies extends Pick<FishSpecies, 'name' | 'length' | 'height' | 'width' | 'value'> {
  /** Whether a speargun may take it. */
  spearable: boolean;
  /** Where it lives, for the field guide and the placement tables. */
  habitat: string;
}

/** Real body sizes (m): a large male blue crab is 20 cm across the shell, a spiny lobster 35 cm without its antennae. */
export const CRITTERS: readonly CritterSpecies[] = [
  { name: 'Blue crab', length: 0.3, height: 0.1, width: 0.21, value: 2, spearable: true, habitat: 'Sand round the wreck and the reefs; decks' },
  { name: 'Caribbean spiny lobster', length: 0.62, height: 0.18, width: 0.3, value: 4, spearable: true, habitat: 'Crevices: the wreck holds, hull foot, coral heads' },
  { name: 'Hermit crab', length: 0.12, height: 0.07, width: 0.07, value: 0.5, spearable: false, habitat: 'Sand and decks' },
  { name: 'Cushion sea star', length: 0.2, height: 0.04, width: 0.2, value: 0.5, spearable: false, habitat: 'Sand, decks and rock' },
  { name: 'Long-spined urchin', length: 0.35, height: 0.2, width: 0.35, value: 0.5, spearable: false, habitat: 'Coral heads, decks and the hull' },
  { name: 'Sea cucumber', length: 0.3, height: 0.08, width: 0.1, value: 0.5, spearable: false, habitat: 'Sand' },
  { name: 'Loggerhead turtle', length: 1, height: 0.35, width: 1.25, value: 0, spearable: false, habitat: 'Open water over the wreck and the reefs' },
];

/** What a critter does between its two ends: scuttle sideways (crabs), crawl forward and back, hold still, or loop. */
export const CritterMove = { Still: 0, Sideways: 1, Crawl: 2, Loop: 3 } as const;
export type CritterMove = (typeof CritterMove)[keyof typeof CritterMove];
const MOVES: readonly CritterMove[] = [CritterMove.Sideways, CritterMove.Crawl, CritterMove.Crawl, CritterMove.Still, CritterMove.Still, CritterMove.Crawl, CritterMove.Loop];

/** Where a critter lives: the big wreck, a reef, or the old wooden wreck. */
export type CritterSite = 'wreck' | 'reef' | 'wooden-wreck';

export interface Critter {
  kind: CritterKind;
  site: CritterSite;
  /** Home position (the surface under it). For a turtle, the centre of its loop and its mean height. */
  x: number;
  y: number;
  z: number;
  /** Body heading (0 faces -Z) and size over the species' own. */
  yaw: number;
  scale: number;
  /** How far it moves each way from home (m), or a loop's half-widths for a turtle. */
  reach: number;
  reach2: number;
  /** A number per animal, for pace and phase. */
  seed: number;
}

const rand = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);
const TAU = Math.PI * 2;

/** The flat deck or floor at (x, z): its top if the surface is level over a small patch, otherwise -Infinity. */
function levelTop(x: number, z: number, reach: number): number {
  const top = wreckFloorY(x, z, reach, 0);
  if (!Number.isFinite(top)) return -Infinity;
  for (const [dx, dz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) if (wreckFloorY(x + dx, z + dz, reach, 0) !== top) return -Infinity;
  return top;
}

/** How far a crawler at (x, z) heading `yaw` can go (up to `max`) before the wreck's surface changes under it. */
function runway(x: number, y: number, z: number, yaw: number, max: number, reach: number): number {
  const dx = -Math.sin(yaw);
  const dz = -Math.cos(yaw);
  let free = 0;
  for (let d = 0.1; d <= max + 0.1; d += 0.1) {
    if (Math.abs(wreckFloorY(x + dx * d, z + dz * d, reach, 0) - y) > 0.02) break;
    free = d;
  }
  return Math.max(0, free - 0.15);
}

/** How far it can shuttle either way along `yaw`'s line. */
const bothWays = (x: number, y: number, z: number, yaw: number, max: number, reach: number): number => Math.min(runway(x, y, z, yaw, max, reach), runway(x, y, z, yaw + Math.PI, max, reach));

/** The critters of a world, in a stable order: placement is seeded, so every client and the server agree. */
export function seabedCritters(lands: readonly Land[]): Critter[] {
  const out: Critter[] = [];
  const rng = createRng(0xc4ab5);
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const site: { x: number; z: number } = WRECK_REACH;

  const add = (kind: CritterKind, s: CritterSite, x: number, y: number, z: number, scale: number, reach = 0.5, yaw = rng.next() * TAU, reach2 = 0): void => {
    out.push({ kind, site: s, x, y, z, yaw, scale, reach, reach2, seed: rng.next() });
  };

  // --- On the big wreck: decks, holds and the sand round the hull. ---
  // Sampled over the footprint: a spot counts when it is a level surface, so nothing perches on an edge.
  const onSteel = (kind: CritterKind, count: number, below: number, tries: number, scaleRange: [number, number], band?: [number, number]): void => {
    let placed = 0;
    for (let i = 0; i < tries && placed < count; i++) {
      const a = rng.next() * TAU;
      const r = Math.sqrt(rng.next()) * WRECK_REACH.radius * 0.8;
      const x = WRECK_REACH.x + Math.cos(a) * r;
      const z = WRECK_REACH.z + Math.sin(a) * r;
      const top = levelTop(x, z, below);
      if (!Number.isFinite(top)) continue;
      // `band` keeps a kind to a height range over the keel (holds, decks, the bridge).
      const over = top - Math.min(bow.y, stern.y);
      if (band && (over < band[0] || over > band[1])) continue;
      const yaw = rng.next() * TAU;
      const move = MOVES[kind]!;
      const reach = move === CritterMove.Sideways ? bothWays(x, top, z, yaw + Math.PI / 2, 0.9, below) : move === CritterMove.Crawl ? bothWays(x, top, z, yaw, 0.5, below) : 0;
      add(kind, 'wreck', x, top, z, rand(rng, ...scaleRange), reach, yaw);
      placed++;
    }
  };
  const lowest = Math.min(bow.y, stern.y);
  const holdFloor = TANK_TOP + 0.3;
  const deckBand: [number, number] = [MAIN_DECK - 0.2, 9];
  // Lobsters in the holds and engine room (on the tank top, under the open hatches and in the dark between), crabs and
  // urchins and stars on the decks and the roofs of the houses, hermit crabs everywhere on the steel.
  onSteel(CritterKind.SpinyLobster, 7, lowest + holdFloor + 8, 4000, [0.85, 1.15], [TANK_TOP - 0.2, holdFloor + 0.5]);
  onSteel(CritterKind.BlueCrab, 5, 99, 4000, [0.85, 1.1], deckBand);
  onSteel(CritterKind.BlueCrab, 3, lowest + holdFloor + 8, 4000, [0.8, 1], [TANK_TOP - 0.2, holdFloor + 0.5]);
  onSteel(CritterKind.HermitCrab, 7, 99, 4000, [0.8, 1.3], [TANK_TOP - 0.2, BRIDGE_TOP + 4]);
  onSteel(CritterKind.CushionStar, 8, 99, 4000, [0.8, 1.3], [TANK_TOP - 0.2, BRIDGE_TOP + 4]);
  onSteel(CritterKind.SeaUrchin, 9, 99, 4000, [0.8, 1.2], [TANK_TOP - 0.2, BRIDGE_TOP + 4]);

  // On the sand: scattered round the footprint, out beyond the hull's skirt of banked sand.
  const onSand = (kind: CritterKind, count: number, inner: number, outer: number, scaleRange: [number, number], s: CritterSite = 'wreck', cx = site.x, cz = site.z, bed?: (x: number, z: number) => number): void => {
    let placed = 0;
    for (let i = 0; i < 400 && placed < count; i++) {
      const a = rng.next() * TAU;
      const r = rand(rng, inner, outer);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const y = bed ? bed(x, z) : deepSeabedY(x, z);
      if (s === 'wreck' && wreckTouches(x, y + 0.4, z, 3.6)) continue;
      const move = MOVES[kind]!;
      add(kind, s, x, y, z, rand(rng, ...scaleRange), move === CritterMove.Sideways ? 0.9 : move === CritterMove.Crawl ? 0.5 : 0);
      placed++;
    }
  };
  onSand(CritterKind.BlueCrab, 9, 4, 26, [0.85, 1.15]);
  onSand(CritterKind.HermitCrab, 12, 4, 24, [0.8, 1.3]);
  onSand(CritterKind.CushionStar, 10, 4, 26, [0.8, 1.4]);
  onSand(CritterKind.SeaUrchin, 8, 4, 24, [0.8, 1.2]);
  onSand(CritterKind.SeaCucumber, 8, 4, 26, [0.8, 1.3]);
  // Lobsters at the foot of the hull, in the shadow where the berm meets the steel, and in the debris by the break.
  for (const s of WRECK_SECTIONS) {
    const lo = s.name === 'bow' ? 2 : s.from + 4;
    const hi = s.name === 'bow' ? 21 : s.to - 3;
    const n = s.name === 'bow' ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const u = lo + ((i + rng.next() * 0.7) / n) * (hi - lo);
      const side = i % 2 ? 1 : -1;
      const p = sectionToWorld(s, u, side * (hullHalfBeam(u) + 0.55), 0);
      // Sat on the berm: its top is a little over the sand and the hull leans in over it.
      const yaw = s.yaw + (side > 0 ? 0 : Math.PI) + rand(rng, -0.35, 0.35);
      // It walks only as far as stays clear of the hull on both sides.
      let reach = 0.6;
      for (const sign of [1, -1]) {
        for (let d = 0.1; d <= reach; d += 0.1) {
          if (insideWreck(p.x - Math.sin(yaw) * d * sign, deepSeabedY(p.x, p.z) + 0.4, p.z - Math.cos(yaw) * d * sign)) {
            reach = Math.max(0, d - 0.3);
            break;
          }
        }
      }
      add(CritterKind.SpinyLobster, 'wreck', p.x, deepSeabedY(p.x, p.z) + 0.3, p.z, rand(rng, 0.9, 1.2), reach, yaw);
    }
  }

  // --- Turtles: loops over the wreck's decks and the high water over it. ---
  const bridge = sectionToWorld(stern, HOUSE.u0 + 5, 0, BRIDGE_TOP);
  const loop = (cx: number, cz: number, y: number, rx: number, rz: number, scale: number, s: CritterSite): void => {
    out.push({ kind: CritterKind.Loggerhead, site: s, x: cx, y, z: cz, yaw: 0, scale, reach: rx, reach2: rz, seed: rng.next() });
  };
  loop(site.x, site.z, bridge.y + 4.5, 17, 11, 1, 'wreck');
  loop(site.x + 4, site.z + 2, bridge.y + 9, 24, 15, 1.12, 'wreck');

  // --- On the reefs and round the old wooden wreck. ---
  const pieces = reefPieces(lands, treasureSpots(lands));
  REEF_SITES.forEach((reef, index) => {
    // Not the keys' shallow snorkel reef: leaving it out keeps every other site's seeded draws where they were.
    if (reef.style !== 'reef' || reef.snorkel) return;
    const here = pieces.filter((p) => p.site === index);
    const rocks = here.filter((p) => p.kind === CoralKind.BrainCoral || p.kind === CoralKind.BoulderStar || p.kind === CoralKind.LobedStar || p.kind === CoralKind.Elkhorn || p.kind === CoralKind.BarrelSponge);
    const bed = (x: number, z: number) => seabedY(lands, x, z);
    const near = (kind: CritterKind, count: number, scaleRange: [number, number], gap: number): void => {
      for (let i = 0; i < count && rocks.length; i++) {
        const p: ReefPiece = rocks[Math.floor(rng.next() * rocks.length)]!;
        const a = rng.next() * TAU;
        const r = p.scale * gap * (0.7 + rng.next() * 0.6);
        const x = p.x + Math.cos(a) * r;
        const z = p.z + Math.sin(a) * r;
        const move = MOVES[kind]!;
        // A lobster looks out from the coral's foot, its back to the rock.
        const yaw = kind === CritterKind.SpinyLobster ? Math.atan2(-(x - p.x), -(z - p.z)) : rng.next() * TAU;
        add(kind, 'reef', x, bed(x, z), z, rand(rng, ...scaleRange), move === CritterMove.Sideways ? 0.8 : move === CritterMove.Crawl ? 0.4 : 0, yaw);
      }
    };
    const n = Math.max(1, Math.round(reef.radius / 14));
    near(CritterKind.SpinyLobster, n + 1, [0.85, 1.15], 1.4);
    near(CritterKind.BlueCrab, n + 2, [0.8, 1.1], 1.8);
    near(CritterKind.HermitCrab, n + 3, [0.8, 1.3], 1.9);
    near(CritterKind.CushionStar, n + 3, [0.8, 1.4], 1.8);
    near(CritterKind.SeaUrchin, n + 3, [0.8, 1.2], 1.4);
    onSand(CritterKind.SeaCucumber, n, 2, reef.radius * 0.9, [0.8, 1.3], 'reef', reef.x, reef.z, bed);
  });
  // The big reef off the marina is shallow; a turtle grazes over it in the daylight.
  const east = REEF_SITES[0]!;
  loop(east.x, east.z, WATER_LEVEL - 1.6, 14, 9, 0.95, 'reef');
  const north = REEF_SITES[1]!;
  loop(north.x, north.z, WATER_LEVEL - 2.4, 12, 8, 1.05, 'reef');

  // The timbers of the old wooden wreck: lobsters and crabs under its ribs.
  const old = WRECKS[0]!;
  const woodBed = (x: number, z: number) => seabedY(lands, x, z);
  onSand(CritterKind.SpinyLobster, 2, 3, 8, [0.9, 1.1], 'wooden-wreck', old.x, old.z, woodBed);
  onSand(CritterKind.BlueCrab, 3, 3, 12, [0.85, 1.1], 'wooden-wreck', old.x, old.z, woodBed);
  onSand(CritterKind.HermitCrab, 3, 3, 12, [0.8, 1.3], 'wooden-wreck', old.x, old.z, woodBed);
  onSand(CritterKind.CushionStar, 3, 3, 12, [0.8, 1.3], 'wooden-wreck', old.x, old.z, woodBed);
  return out;
}

/** A critter's pose: position, heading (0 faces -Z), pitch and roll (rad), size, and how busy its limbs are (0 still, 1 flat out) with a gait phase. */
export interface CritterPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  moving: number;
  phase: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * A shuttle between -1 and 1 with a rest at each end: `rest` seconds still, then `go` seconds across. Also returns
 * its speed share (0 at rest, up to about 1.5 mid-way) and the direction of travel (+1 or -1).
 */
function shuttle(t: number, go: number, rest: number): { at: number; speed: number; dir: number; since: number } {
  const half = go + rest;
  const cycle = 2 * half;
  const m = ((t % cycle) + cycle) % cycle;
  const leg = m < half ? 0 : 1;
  const s = (m - leg * half - rest) / go;
  const k = smooth(0, 1, s);
  const at = leg === 0 ? -1 + 2 * k : 1 - 2 * k;
  const moving = s > 0 && s < 1;
  return { at, speed: moving ? Math.sin(Math.PI * s) * 1.5 : 0, dir: leg === 0 ? 1 : -1, since: m - leg * half };
}

/** A turtle's rhythm: a stroke takes this many seconds, a swim-and-glide cycle this many, and `moving` while gliding. */
const TURTLE_STROKE = 2.6;
const TURTLE_CYCLE = 15;
const TURTLE_GLIDE = 0.12;

/** Where `c` is at `seconds` of world time. */
export function critterPose(c: Critter, seconds: number, out: CritterPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 }): CritterPose {
  const move = MOVES[c.kind]!;
  out.scale = c.scale;
  out.x = c.x;
  out.y = c.y;
  out.z = c.z;
  out.yaw = c.yaw;
  out.pitch = 0;
  out.roll = 0;
  out.moving = 0;
  out.phase = c.seed * TAU;
  if (move === CritterMove.Loop) {
    // A slow ellipse, a couple of turns a minute at cruising speed. It swims in bursts of flipper strokes (about 2.6 s
    // each) between longer glides; each stroke lifts and pitches the body, and the bank follows the turn.
    const pace = 0.55 / ((c.reach + c.reach2) / 2);
    const t = seconds * pace + c.seed * TAU;
    const tilt = c.seed * 9;
    const yawAt = (tt: number): number => Math.atan2(c.reach * Math.sin(tt), -c.reach2 * Math.cos(tt));
    out.x = c.x + c.reach * Math.cos(t);
    out.z = c.z + c.reach2 * Math.sin(t);
    out.yaw = yawAt(t);
    // Turn rate in rad/s, from a short step along the path (wrapped, since yaw jumps at +-pi).
    let dyaw = yawAt(t + 0.02) - out.yaw;
    dyaw -= TAU * Math.round(dyaw / TAU);
    const yawRate = (dyaw / 0.02) * pace;
    const u = (((seconds / TURTLE_CYCLE + c.seed * 7) % 1) + 1) % 1;
    const burst = smooth(0, 0.08, u) * (1 - smooth(0.5, 0.58, u));
    out.moving = TURTLE_GLIDE + (1 - TURTLE_GLIDE) * burst;
    out.phase = seconds * (TAU / TURTLE_STROKE) + c.seed * TAU;
    const heave = Math.sin(out.phase - 0.8) * burst;
    out.y = c.y + 0.45 * Math.sin(t * 0.7 + tilt) + 0.05 * heave;
    out.pitch = 0.07 * Math.cos(t * 0.7 + tilt) + 0.07 * Math.cos(out.phase) * burst;
    out.roll = Math.max(-0.3, Math.min(0.3, 2.5 * yawRate));
    return out;
  }
  if (move === CritterMove.Still || c.reach <= 0) return out;
  // Short rests and unhurried walks, so something is nearly always on the move.
  const s = shuttle(seconds + c.seed * 97, move === CritterMove.Sideways ? 3 : 5, 1.5 + c.seed * 3.5);
  if (move === CritterMove.Sideways) {
    // Along its own right (a crab walks sideways), the body keeping its heading.
    const along = s.at * c.reach;
    out.x = c.x + Math.cos(c.yaw) * along;
    out.z = c.z - Math.sin(c.yaw) * along;
    out.moving = Math.min(1, s.speed);
    out.phase = seconds * 11 + c.seed * TAU;
  } else {
    // Forward and back along its heading, turning round at each end.
    const along = s.at * c.reach;
    out.x = c.x - Math.sin(c.yaw) * along;
    out.z = c.z - Math.cos(c.yaw) * along;
    // It turns on the spot over the first 1.5 s of each rest.
    const turn = smooth(0, 1.5, s.since);
    out.yaw = c.yaw + Math.PI * (s.dir > 0 ? 1 - turn : turn);
    out.moving = Math.min(1, s.speed);
    out.phase = seconds * 9 + c.seed * TAU;
  }
  return out;
}
