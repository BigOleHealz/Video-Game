import { createRng, type Rng } from './rng';
import { REEF_SITES, reefPieces } from './reefs';
import { treasureSpots } from './reef';
import { MAIN_DECK, TANK_TOP, WRECK_REACH, WRECK_SECTIONS, wreckFloorY, wreckTouches, insideWreck, hullHalfBeam, sectionToWorld, type WreckSection } from './shipwreck';
import { deepSeabedY, seabedY } from './water';
import type { Land } from './world/block';

/**
 * Moray eels in their dens: green morays in lengths of old pipe on the shipwreck's decks and holds and in the debris
 * on the sand round it, spotted morays in holes in the rocks on the reefs. Each den has one eel that lives in it; it
 * never leaves, only shows its head and neck, breathes with its mouth working, and lunges out at a diver who comes too
 * close.
 *
 * Like the seabed critters nothing here is simulated or sent: the dens are a seeded, pure function of the lands, and
 * what an eel does (it watches and lunges at whoever comes near) is cosmetic, worked out by each client.
 *
 * A den's frame: its mouth at (x, y, z), the way out along `yaw` (0 faces -Z, like everything else) tipped up by
 * `pitch`. The structure (pipe or rock) is drawn in the same frame: the mouth at its origin, its body behind along +Z.
 */

export const MorayKind = { Green: 0, Spotted: 1 } as const;
export type MorayKind = (typeof MorayKind)[keyof typeof MorayKind];

export const MORAY_SPECIES: readonly { name: string; length: [number, number] }[] = [
  // Gymnothorax funebris, the big one of Florida's reefs and wrecks: up to about 1.8 m.
  { name: 'Green moray', length: [1.25, 1.75] },
  // Gymnothorax moringa: smaller, pale with dark freckles.
  { name: 'Spotted moray', length: [0.8, 1.15] },
];

/** What the eel lives in: a length of pipe (on the wreck) or a hole in a rock (reefs, the wreck's sand). */
export const DenKind = { Pipe: 0, Rock: 1 } as const;
export type DenKind = (typeof DenKind)[keyof typeof DenKind];

/** A pipe den: its length (m) and outside radius. The eel's body lies inside it. */
export const PIPE_LENGTH = 1.9;
export const PIPE_RADIUS = 0.115;
/** A rock den: the hole's mouth over the ground (m), how far the hole runs back into the rock, and the rock's half-sizes. */
export const ROCK_MOUTH_HEIGHT = 0.3;
export const ROCK_HOLE_DEPTH = 0.95;
export const ROCK_SIZE = { x: 0.78, y: 0.62, z: 0.68 } as const;

export type DenSite = 'wreck' | 'reef';

export interface MorayDen {
  kind: DenKind;
  site: DenSite;
  /** The mouth of the den. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** The structure's size over its standard one (rocks vary). */
  size: number;
  /** How far back into the den the eel's body can run (m) before it is out of sight. */
  depth: number;
  /** The eel. */
  species: MorayKind;
  length: number;
  /** A number per eel, for pace and phase. */
  seed: number;
}

const TAU = Math.PI * 2;
const rand = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);

/** The way out of a den as a unit vector. */
export function denOut(den: Pick<MorayDen, 'yaw' | 'pitch'>): { x: number; y: number; z: number } {
  const c = Math.cos(den.pitch);
  return { x: -Math.sin(den.yaw) * c, y: Math.sin(den.pitch), z: -Math.cos(den.yaw) * c };
}

/** Every den in the world, in a stable order (seeded, so every client agrees). */
export function morayDens(lands: readonly Land[]): MorayDen[] {
  const out: MorayDen[] = [];
  const rng = createRng(0x3012a7);
  const eel = (species: MorayKind): { species: MorayKind; length: number; seed: number } => ({ species, length: rand(rng, ...MORAY_SPECIES[species]!.length), seed: rng.next() });

  // --- Pipes on the wreck: lengths of old pipe lying on its decks and the tank tops of its holds. ---
  // A spot counts when the surface is level and clear all along the pipe, and nothing solid crowds it.
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const lowest = Math.min(bow.y, stern.y);
  const pipeOn = (count: number, band: [number, number]): void => {
    let placed = 0;
    for (let i = 0; i < 6000 && placed < count; i++) {
      const a = rng.next() * TAU;
      const r = Math.sqrt(rng.next()) * WRECK_REACH.radius * 0.8;
      const x = WRECK_REACH.x + Math.cos(a) * r;
      const z = WRECK_REACH.z + Math.sin(a) * r;
      const top = wreckFloorY(x, z, 99, 0);
      if (!Number.isFinite(top)) continue;
      const over = top - lowest;
      if (over < band[0] || over > band[1]) continue;
      const yaw = rng.next() * TAU;
      if (!pipeFits(x, top, z, yaw, (x2, z2) => wreckFloorY(x2, z2, top + 0.05, 0))) continue;
      if (out.some((d) => Math.hypot(d.x - x, d.z - z) < 4)) continue;
      out.push({ kind: DenKind.Pipe, site: 'wreck', x, y: top + PIPE_RADIUS, z, yaw, pitch: 0, size: 1, depth: PIPE_LENGTH - 0.12, ...eel(MorayKind.Green) });
      placed++;
    }
  };
  pipeOn(2, [TANK_TOP - 0.2, TANK_TOP + 0.6]);
  pipeOn(3, [MAIN_DECK - 0.2, 12]);

  // --- Pipes and rocks on the sand round the hull: debris from the sinking. ---
  const onSand = (kind: DenKind, count: number, inner: number, outer: number): void => {
    let placed = 0;
    for (let i = 0; i < 600 && placed < count; i++) {
      const a = rng.next() * TAU;
      const r = rand(rng, inner, outer);
      const x = WRECK_REACH.x + Math.cos(a) * r;
      const z = WRECK_REACH.z + Math.sin(a) * r;
      const bed = deepSeabedY(x, z);
      if (wreckTouches(x, bed + 0.5, z, 2.4)) continue;
      if (out.some((d) => Math.hypot(d.x - x, d.z - z) < 5)) continue;
      // Facing out from the wreck more or less, so a diver swimming round it meets the eel.
      const yaw = Math.atan2(-(x - WRECK_REACH.x), -(z - WRECK_REACH.z)) + Math.PI + rand(rng, -1.2, 1.2);
      if (kind === DenKind.Pipe) {
        // Half sunk in the sand, tipped along the slope of the bed.
        const o = denOut({ yaw, pitch: 0 });
        const back = deepSeabedY(x - o.x * PIPE_LENGTH, z - o.z * PIPE_LENGTH);
        const pitch = Math.atan2(back - bed, PIPE_LENGTH) * -1;
        out.push({ kind, site: 'wreck', x, y: bed + PIPE_RADIUS * 0.55, z, yaw, pitch, size: 1, depth: PIPE_LENGTH - 0.12, ...eel(MorayKind.Green) });
      } else {
        const size = rand(rng, 0.9, 1.25);
        out.push({ kind, site: 'wreck', x, y: bed + ROCK_MOUTH_HEIGHT * size, z, yaw, pitch: 0, size, depth: ROCK_HOLE_DEPTH * size - 0.1, ...eel(rng.next() < 0.5 ? MorayKind.Green : MorayKind.Spotted) });
      }
      placed++;
    }
  };
  onSand(DenKind.Pipe, 2, WRECK_REACH.radius * 0.25, WRECK_REACH.radius * 0.75);
  onSand(DenKind.Rock, 2, WRECK_REACH.radius * 0.3, WRECK_REACH.radius * 0.8);
  // A pipe at the foot of each section's hull, where the berm meets the steel, pointing away from the ship.
  for (const s of WRECK_SECTIONS) {
    const u = s.name === 'bow' ? 6 : -14;
    const side = s.name === 'bow' ? -1 : 1;
    const p = sectionToWorld(s, u, side * (hullHalfBeam(u) + 0.6), 0);
    const bed = deepSeabedY(p.x, p.z);
    // Lying along the hull, its mouth toward the bow or stern.
    // (Out along the section's +u is its yaw less a quarter turn.)
    const yaw = s.yaw + (s.name === 'bow' ? -Math.PI / 2 : Math.PI / 2) + rand(rng, -0.12, 0.12);
    const o = denOut({ yaw, pitch: 0 });
    let clear = true;
    for (let d = 0; d <= PIPE_LENGTH; d += 0.3) if (wreckTouches(p.x - o.x * d, deepSeabedY(p.x - o.x * d, p.z - o.z * d) + PIPE_RADIUS, p.z - o.z * d, 0.2)) clear = false;
    if (clear) out.push({ kind: DenKind.Pipe, site: 'wreck', x: p.x, y: bed + PIPE_RADIUS * 0.6, z: p.z, yaw, pitch: 0, size: 1, depth: PIPE_LENGTH - 0.12, ...eel(MorayKind.Green) });
  }

  // --- Rocks on the reefs: a den or two at each living reef, between the coral heads. ---
  const pieces = reefPieces(lands, treasureSpots(lands));
  REEF_SITES.forEach((reef, index) => {
    // Not the keys' shallow snorkel reef: leaving it out keeps every other site's seeded draws where they were.
    if (reef.style !== 'reef' || reef.snorkel) return;
    const here = pieces.filter((p) => p.site === index);
    const n = reef.radius >= 20 ? 2 : 1;
    let placed = 0;
    for (let i = 0; i < 400 && placed < n; i++) {
      const a = rng.next() * TAU;
      const r = rand(rng, 0.3, 0.85) * reef.radius;
      const x = reef.x + Math.cos(a) * r;
      const z = reef.z + Math.sin(a) * r;
      const size = rand(rng, 0.9, 1.3);
      // Clear of every coral head (they'd poke through the rock), with room in front of the hole.
      if (here.some((p) => Math.hypot(p.x - x, p.z - z) < 1.0 * size + p.scale * 0.7)) continue;
      if (out.some((d) => Math.hypot(d.x - x, d.z - z) < 8)) continue;
      const bed = seabedY(lands, x, z);
      const yaw = rng.next() * TAU;
      out.push({ kind: DenKind.Rock, site: 'reef', x, y: bed + ROCK_MOUTH_HEIGHT * size, z, yaw, pitch: 0, size, depth: ROCK_HOLE_DEPTH * size - 0.1, ...eel(rng.next() < 0.7 ? MorayKind.Spotted : MorayKind.Green) });
      placed++;
    }
  });
  return out;
}

/** Whether a pipe with its mouth at (x, top, z) along `yaw` lies flat on the surface `floor` reads and clear of the steel. */
function pipeFits(x: number, top: number, z: number, yaw: number, floor: (x: number, z: number) => number): boolean {
  const o = denOut({ yaw, pitch: 0 });
  for (let d = -0.1; d <= PIPE_LENGTH + 0.1; d += 0.15) {
    const px = x - o.x * d;
    const pz = z - o.z * d;
    if (Math.abs(floor(px, pz) - top) > 0.01) return false;
    // The pipe's girth, and room for the eel's head out in front.
    if (wreckTouches(px, top + 0.32, pz, 0.2)) return false;
  }
  for (let d = 0.2; d <= 1.2; d += 0.2) if (wreckTouches(x + o.x * d, top + 0.35, z + o.z * d, 0.25)) return false;
  return !insideWreck(x, top + PIPE_RADIUS, z);
}

/**
 * The middle of a den's structure (for culling and tests): a pipe's runs back from the mouth, a rock sits behind its hole.
 */
export function denCentre(den: MorayDen): { x: number; y: number; z: number } {
  const o = denOut(den);
  const back = den.kind === DenKind.Pipe ? PIPE_LENGTH / 2 : ROCK_SIZE.z * den.size * 0.75;
  return { x: den.x - o.x * back, y: den.y - o.y * back, z: den.z - o.z * back };
}
